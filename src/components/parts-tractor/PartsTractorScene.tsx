import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, createPortal, events, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import StudioLighting from './StudioLighting';
import { motionFrames, studioGround, studioPoseBounds, studioQuality } from './studio-rendering';
import { bindPartFocusInterrupt, createPartGesture, lightStudio, partFocusDistance } from './parts-interaction';
import IntegratedEngine from './IntegratedEngine';
import { bindContextLoss } from '@/lib/webgl';
import { catalogByName, hoverLabel, type PartsModelId } from './parts-catalog';
import { loadPartsTractor, partOwner, visiblePartHit, type PartRecord, type PreparedTractor } from './load-parts-tractor';
import { partVisual, smoothstep, studioTransition, visualSets, type StudioPresentation } from './parts-motion';
import { PARTS_SHOWCASE } from './parts-models';
import { applySimulationHighlight } from './parts-simulation';
import { STUDIO_LIGHT_LOOK, type StudioLight } from '@/components/studio-schematic';

const GL = { antialias: true, alpha: true, preserveDrawingBuffer: true } as const;
const GREY = new THREE.Color('#8d9aaa');
const CYAN = new THREE.Color('#7ad7ff');
const HOT = new THREE.Color('#ff5a2a');

type Leader = { record: PartRecord; start: [number, number, number]; end: [number, number, number] };

function studioEvents(store: Parameters<typeof events>[0]) {
  const manager = events(store);
  manager.filter = hits => hits.filter(hit => visiblePartHit(hit.object));
  return manager;
}

function ContextGuard({ onLost }: { onLost: () => void }) {
  const { gl } = useThree();
  useEffect(() => bindContextLoss(gl.domElement, onLost), [gl, onLost]);
  return null;
}

function EnvironmentLight({ lighting, size }: { lighting: PreparedTractor['lighting']; size: number }) {
  const { scene, gl, invalidate } = useThree();
  useLayoutEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    room.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        object.material.onBeforeCompile = lighting.bind;
      }
    });
    try {
      const environment = pmrem.fromScene(room, 0.04, 0.1, 100, { size });
      scene.environment = environment.texture;
      invalidate();
      return () => {
        scene.environment = null;
        environment.dispose();
      };
    } finally {
      room.dispose();
      pmrem.dispose();
    }
  }, [scene, gl, invalidate, lighting, size]);
  return null;
}

function applyVisual(record: PartRecord, visual: ReturnType<typeof partVisual>, simulated: boolean, replacement: boolean) {
  record.object.visible = visual.opacity > 0;
  for (const slot of record.slots) {
    slot.material.opacity = slot.opacity * visual.opacity;
    slot.material.transparent = visual.opacity < 0.98 || slot.transparent;
    slot.material.depthWrite = visual.depthWrite && slot.depthWrite && visual.opacity > 0.2;
    const paint = slot.paint;
    if (!paint || !slot.color || !slot.emissive) continue;
    if (visual.pulse) {
      paint.emissive.copy(HOT);
      paint.emissiveIntensity = 0.75;
    } else if (simulated) {
      applySimulationHighlight(paint);
    } else if (visual.accent) {
      paint.emissive.copy(CYAN);
      paint.emissiveIntensity = visual.outline ? 0.28 : 0.2;
    } else {
      paint.emissive.copy(slot.emissive);
      paint.emissiveIntensity = slot.emissiveIntensity;
    }
    paint.color.copy(slot.color);
    if (visual.desaturate > 0) paint.color.lerp(GREY, visual.desaturate);
  }
  // Ghosted or isolated-away shells must not leave an opaque shadow over internals.
  record.object.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    object.castShadow = visual.opacity >= .98 && materials.some(material => material.visible && material.opacity >= .98);
  });
  // The diesel replacement copies the highlight but hides the original mesh.
  record.setOutline(!replacement && visual.outline && !visual.pulse);
}

function selectedRecord(record: PartRecord, selection: string | null) {
  if (!selection) return false;
  if (selection.startsWith('group:')) return record.partId === selection.slice(6);
  return record.name === selection;
}

function TractorBody({
  prepared,
  floorColor,
  engineRunning,
  engineSpeed,
  selection,
  focusRequest,
  outline,
  explode,
  presentation,
  faultPartId,
  simulationPartId,
  reduced,
  lang,
  modelId,
  onSelect,
  onReady,
}: {
  prepared: PreparedTractor;
  floorColor: string;
  engineRunning: boolean;
  engineSpeed: number;
  selection: string | null;
  focusRequest: number;
  outline: boolean;
  explode: number;
  presentation: StudioPresentation;
  faultPartId: string | null;
  simulationPartId: string | null;
  reduced: boolean;
  lang: 'zh' | 'en';
  modelId: PartsModelId;
  onSelect: (name: string) => void;
  onReady: () => void;
}) {
  const { camera, invalidate, controls, gl, size } = useThree();
  const frames = useMemo(() => motionFrames(gl.getContext() as WebGL2RenderingContext), [gl]);
  const floor = useRef<THREE.Mesh>(null);
  const ground = useMemo(() => studioGround(prepared.records), [prepared.records]);
  const announced = useRef(false);
  useLayoutEffect(() => frames.release, [frames]);
  const orbit = controls as OrbitControlsImpl | null;
  const current = useRef(0);
  const target = useRef(0);
  const split = useRef({ from: 0, start: 0, duration: 0 });
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const recordsRef = useRef(prepared.records);
  useEffect(() => {
    recordsRef.current = prepared.records;
  }, [prepared.records]);
  const [hovered, setHovered] = useState<string | null>(null);
  const gesture = useMemo(() => createPartGesture(), []);
  const fitted = useRef(false);
  const cam = useRef({
    active: false,
    start: 0,
    duration: 625,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
  });
  const sphere = useMemo(() => new THREE.Sphere(), []);
  const outward = useMemo(() => new THREE.Vector3(), []);
  const hoveredRecord = prepared.records.find(record => record.name === hovered) ?? null;
  const showcase = PARTS_SHOWCASE[modelId];
  const engineRecord = modelId === 'diesel' ? prepared.records.find(record => record.partId === 'engine') : undefined;
  const sets = useMemo(() => visualSets(modelId), [modelId]);

  useEffect(() => orbit ? bindPartFocusInterrupt(orbit, cam.current) : undefined, [orbit]);

  useLayoutEffect(() => {
    announced.current = false;
    invalidate();
  }, [invalidate, onReady]);

  useLayoutEffect(() => {
    split.current = { from: current.current, start: performance.now(), duration: Math.max(100, 740 * Math.abs(explode - current.current)) };
    target.current = explode;
    if (reduced || current.current === explode) {
      current.current = explode;
      writePositions(recordsRef.current, explode);
      setLeaders(explode >= 0.98 ? buildLeaders(recordsRef.current, showcase.leaderLength) : []);
    } else setLeaders([]);
    invalidate();
  }, [explode, invalidate, reduced, showcase.leaderLength]);

  useFrame(() => {
    const records = recordsRef.current;
    const now = performance.now();
    let busy = false;
    if (!reduced && current.current !== target.current) {
      const { from, start, duration } = split.current;
      const progress = studioTransition(start, now, duration);
      current.current = progress === 1 ? target.current : from + (target.current - from) * progress;
      writePositions(records, current.current);
      busy = current.current !== target.current;
      if (!busy) setLeaders(current.current >= 0.98 ? buildLeaders(records, showcase.leaderLength) : []);
    }
    if (floor.current) floor.current.position.y = ground(smoothstep(current.current));
    if (cam.current.active && orbit && !reduced) {
      const progress = studioTransition(cam.current.start, now, cam.current.duration);
      const eased = smoothstep(progress);
      camera.position.lerpVectors(cam.current.fromPos, cam.current.toPos, eased);
      orbit.target.lerpVectors(cam.current.fromTarget, cam.current.toTarget, eased);
      orbit.update();
      if (progress < 1) busy = true;
      else cam.current.active = false;
    }
    if (faultPartId && !reduced) {
      const intensity = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(performance.now() * 0.004));
      for (const record of records) {
        if (record.partId !== faultPartId) continue;
        for (const slot of record.slots) {
          if (slot.paint) slot.paint.emissiveIntensity = intensity;
        }
      }
      busy = true;
    }
    if (busy) invalidate();
  });

  // Run after controls and animation. Keep the latest pose if the GPU is busy.
  // A demand loop must still draw the last pose before enabling the export.
  useFrame(({ scene }) => {
    if (!frames.draw(() => gl.render(scene, camera))) {
      invalidate();
    } else if (!announced.current && current.current === explode && !cam.current.active) {
      announced.current = true;
      onReady();
    }
  }, 1);

  useLayoutEffect(() => {
    const hasSelection = selection !== null;
    for (const record of prepared.records) {
      applyVisual(record, partVisual({
        partId: record.partId,
        selected: selectedRecord(record, selection),
        hovered: record.name === hovered,
        hasSelection,
        presentation,
        faultPartId,
        outlineEnabled: outline,
        occluding: sets.occluding,
        internal: sets.internal,
      }), record.partId === simulationPartId, modelId === 'diesel' && record.partId === 'engine');
    }
    invalidate();
  }, [faultPartId, simulationPartId, hovered, invalidate, prepared.records, presentation, reduced, selection, sets, modelId, outline]);

  useLayoutEffect(() => {
    if (!orbit) return;
    const matched = selection ? prepared.records.filter(record => selectedRecord(record, selection)) : prepared.records;
    const box = studioPoseBounds(matched, smoothstep(explode));
    if (box.isEmpty()) return;
    box.getCenter(cam.current.toTarget);
    box.getBoundingSphere(sphere);
    const distance = partFocusDistance(sphere.radius, camera instanceof THREE.PerspectiveCamera ? camera.fov : 38,
      size.width / size.height, showcase.frameMin);
    if (!fitted.current) outward.set(1, 0.72, 1);
    else outward.copy(camera.position).sub(orbit.target);
    if (outward.lengthSq() < 1e-4) outward.set(1, 0.72, 1);
    outward.normalize().multiplyScalar(distance);
    cam.current.toPos.copy(cam.current.toTarget).add(outward);
    if (!fitted.current) {
      camera.position.copy(cam.current.toPos);
      orbit.target.copy(cam.current.toTarget);
      orbit.update();
      fitted.current = true;
      invalidate();
      return;
    }
    if (reduced) {
      camera.position.copy(cam.current.toPos);
      orbit.target.copy(cam.current.toTarget);
      orbit.update();
      cam.current.active = false;
      invalidate();
      return;
    }
    cam.current.fromPos.copy(camera.position);
    cam.current.fromTarget.copy(orbit.target);
    const moving = current.current !== explode;
    cam.current.start = moving ? split.current.start : performance.now();
    cam.current.duration = moving ? split.current.duration : 625;
    cam.current.active = true;
    invalidate();
  }, [camera, explode, invalidate, orbit, outward, prepared.records, reduced, selection, focusRequest, showcase.frameMin, size.width, size.height, sphere]);

  const pick = (event: ThreeEvent<PointerEvent>) => {
    const owner = partOwner(event.object);
    return owner ? prepared.records.find(record => record.object === owner) ?? null : null;
  };

  return (
    <>
      <mesh ref={floor} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2000, 2000]} />
        <meshStandardMaterial onBeforeCompile={prepared.lighting.bind} color={floorColor} roughness={0.88} metalness={0.02} />
      </mesh>
      <primitive
        object={prepared.root}
        onPointerDown={(event: ThreeEvent<PointerEvent>) => gesture.start(event.nativeEvent.pointerType !== 'touch' || event.nativeEvent.isPrimary !== false)}
        onPointerCancel={() => gesture.cancel()}
        onPointerOver={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation();
          const record = pick(event);
          if (!record) return;
          setHovered(record.name);
          gl.domElement.style.cursor = 'pointer';
        }}
        onPointerOut={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation();
          setHovered(null);
          gl.domElement.style.cursor = '';
        }}
        onClick={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation();
          if (!gesture.accepts(event.delta, event.nativeEvent.button)) return;
          const record = pick(event);
          if (record) onSelect(record.name);
        }}
      />
      {engineRecord && <IntegratedEngine lighting={prepared.lighting} record={engineRecord} running={engineRunning && !reduced} speed={engineSpeed} explode={explode} presentation={presentation} visible={presentation !== 'isolate' || !selection || selectedRecord(engineRecord, selection)} />}
      {hoveredRecord && createPortal(
        <Html center zIndexRange={[30, 0]} wrapperClass="part-tip-wrap" style={{ pointerEvents: 'none' }}>
          <div className="part-tip" role="tooltip">{hoverLabel(hoveredRecord.labelZh, lang, hoveredRecord.name, modelId)}</div>
        </Html>,
        hoveredRecord.object,
      )}
      {leaders.filter(item => !selection || selectedRecord(item.record, selection)).map(leader => (
        <group key={leader.record.name}>
          <Line points={[leader.start, leader.end]} color="#7ad7ff" lineWidth={1} raycast={() => undefined} />
          <Html position={leader.end} center wrapperClass="tractor-leader" zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
            <span className="tractor-leader-label">{hoverLabel(leader.record.labelZh, lang, leader.record.name, modelId)}</span>
          </Html>
        </group>
      ))}
    </>
  );
}

function writePositions(records: PartRecord[], t: number) {
  const eased = smoothstep(t);
  for (const record of records) {
    record.object.position.set(
      record.base.x + record.dir.x * eased,
      record.base.y + record.dir.y * eased,
      record.base.z + record.dir.z * eased,
    );
  }
}

function buildLeaders(records: PartRecord[], length: number): Leader[] {
  const world = new THREE.Vector3();
  const outward = new THREE.Vector3();
  const bounds = new THREE.Box3();
  return records.map(record => {
    record.object.updateWorldMatrix(true, false);
    bounds.setFromObject(record.object).getCenter(world);
    outward.copy(record.dir);
    if (record.object.parent) outward.transformDirection(record.object.parent.matrixWorld);
    if (outward.lengthSq() < 1e-4) outward.set(0, 1, 0);
    outward.normalize().multiplyScalar(length);
    return {
      record,
      start: [world.x, world.y, world.z],
      end: [world.x + outward.x, world.y + outward.y, world.z + outward.z],
    };
  });
}

export default function PartsTractorScene({
  url,
  engineRunning = false,
  engineSpeed = 2,
  selection,
  focusRequest = 0,
  outline = true,
  explode,
  presentation,
  light,
  faultPartId,
  simulationPartId = null,
  reduced,
  lang,
  modelId,
  onSelect,
  onClear,
  onReady,
  onLost,
  onError,
}: {
  url: string;
  engineRunning?: boolean;
  engineSpeed?: number;
  selection: string | null;
  focusRequest?: number;
  outline?: boolean;
  explode: number;
  presentation: StudioPresentation;
  light: StudioLight;
  faultPartId: string | null;
  simulationPartId?: string | null;
  reduced: boolean;
  lang: 'zh' | 'en';
  modelId: PartsModelId;
  onSelect: (name: string) => void;
  onClear?: () => void;
  onReady: () => void;
  onLost: () => void;
  onError: (message: string) => void;
}) {
  const look = STUDIO_LIGHT_LOOK[light];
  const [constrained] = useState(lightStudio);
  const quality = useMemo(() => studioQuality(constrained), [constrained]);
  const continuous = !reduced && (Boolean(faultPartId) || (engineRunning && modelId === 'diesel'));
  const showcase = PARTS_SHOWCASE[modelId];
  const [prepared, setPrepared] = useState<PreparedTractor | null>(null);
  const fail = useRef(onError);
  useEffect(() => {
    fail.current = onError;
  }, [onError]);

  useLayoutEffect(() => {
    let alive = true;
    let current: PreparedTractor | null = null;
    setPrepared(null);
    loadPartsTractor(url, name => catalogByName(name, modelId)).then(next => {
      if (!alive) { next.dispose(); return; }
      current = next;
      setPrepared(next);
    }).catch((error: unknown) => {
      if (alive) fail.current(error instanceof Error ? error.message : String(error));
    });
    return () => {
      alive = false;
      current?.dispose();
    };
  }, [modelId, url]);

  if (!prepared) return null;

  return (
    <Canvas
      className="tractor-canvas"
      events={studioEvents}
      frameloop={engineRunning && modelId === 'diesel' && !reduced ? 'always' : 'demand'}
      shadows
      camera={{ position: [showcase.camera[0], showcase.camera[1], showcase.camera[2]], fov: 38 }}
      gl={GL}
      dpr={continuous && constrained ? 0.85 : quality.dpr}
      onPointerMissed={event => { if (event.button === 0) onClear?.(); }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1;
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
      }}
    >
      <color attach="background" args={[look.background]} />
      <fog attach="fog" args={[look.fog, 24, 70]} />
      <StudioLighting prepared={prepared} light={light} constrained={constrained} />
      <ContextGuard onLost={onLost} />
      <EnvironmentLight lighting={prepared.lighting} size={quality.reflectionSize} />
      <TractorBody
        floorColor={look.background}
        prepared={prepared}
        engineRunning={engineRunning}
        engineSpeed={engineSpeed}
        selection={selection}
        focusRequest={focusRequest}
        outline={outline}
        explode={explode}
        presentation={presentation}
        faultPartId={faultPartId}
        simulationPartId={simulationPartId}
        reduced={reduced}
        lang={lang}
        modelId={modelId}
        onSelect={onSelect}
        onReady={onReady}
      />
      <OrbitControls makeDefault enableDamping={false} minDistance={showcase.orbitMin} maxDistance={80} maxPolarAngle={Math.PI / 2.05} />
    </Canvas>
  );
}
