import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, createPortal, events, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { buildLeaders, drawCallouts } from './part-callouts';
import { orbitDamping } from '../../lib/motion-tokens';
import { glideView } from '../../lib/glide-view';
import { StudioBackground, EnvironmentLight } from './StudioBackground';
import { readStudioLight } from '../../lib/studio-environment';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import StudioLighting from './StudioLighting';
import { exteriorDirection, finishT70, motionFrames, partsFootprint, studioGround, studioQuality } from './studio-rendering';
import { bindPartFocusInterrupt, createPartGesture, lightStudio } from './parts-interaction';
import { detailPass } from './adaptive-parts';
import { assemblyFrame } from './assembly-frame';
import IntegratedEngine from './IntegratedEngine';
import { catalogByName, hoverLabel, partTitle, type PartsModelId } from './parts-catalog';
import { loadPartsTractor, partOwner, visiblePartHit, type PartRecord, type PreparedTractor } from './load-parts-tractor';
import { partVisual, smoothstep, studioTransition, visualSets, type StudioPresentation } from './parts-motion';
import { PARTS_SHOWCASE } from './parts-models';
import { applySimulationHighlight } from './parts-simulation';
import { STUDIO_LIGHT_LOOK, type StudioLight } from '@/components/studio-schematic';

const GL = { antialias: true, alpha: true, preserveDrawingBuffer: true } as const;
const GREY = new THREE.Color('#8d9aaa');
const CYAN = new THREE.Color('#7ad7ff');
const HOT = new THREE.Color('#ff5a2a');

const screenOrigin = (): [number, number] => [0, 0];

function studioEvents(store: Parameters<typeof events>[0]) {
  const manager = events(store);
  manager.filter = hits => hits.filter(hit => visiblePartHit(hit.object));
  return manager;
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
      // A selection should reveal the finish, not coat the entire part in cyan.
      paint.emissiveIntensity = visual.outline ? .006 : .012;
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
  engineCutaway,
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
  engineCutaway: boolean;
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
  const pass = useMemo(() => prepared.motion && detailPass(prepared.motion), [prepared.motion]);
  useLayoutEffect(() => {
    if (!pass) return;
    const previous = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.autoUpdate = previous; };
  }, [gl, pass]);
  const floor = useRef<THREE.Mesh>(null);
  const footprint = useMemo(() => partsFootprint(prepared.root), [prepared.root]);
  useEffect(() => footprint.dispose, [footprint]);
  const ground = useMemo(() => studioGround(prepared.records), [prepared.records]);
  const announced = useRef(false);
  useLayoutEffect(() => frames.release, [frames]);
  const orbit = controls as OrbitControlsImpl | null;
  const current = useRef(0);
  const target = useRef(0);
  const split = useRef({ from: 0, start: 0, duration: 0 });
  const [leaders, setLeaders] = useState<ReturnType<typeof buildLeaders>>([]);
  const labels = useRef<SVGSVGElement | null>(null);
  const setLabels = useCallback((node: SVGSVGElement | null) => {
    labels.current = node;
    if (node) invalidate();
  }, [invalidate]);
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
    from: { target: new THREE.Vector3(), orbit: new THREE.Spherical() },
    to: { target: new THREE.Vector3(), orbit: new THREE.Spherical() },
  });
  const lastCutaway = useRef(false);
  const outward = useMemo(() => new THREE.Vector3(), []);
  const hoveredRecord = prepared.records.find(record => record.name === hovered) ?? null;
  const showcase = PARTS_SHOWCASE[modelId];
  const engineRecord = modelId === 'diesel' && engineCutaway ? prepared.records.find(record => record.partId === 'engine') : undefined;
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
      setLeaders(explode >= 0.98 ? buildLeaders(recordsRef.current) : []);
    } else setLeaders([]);
    invalidate();
  }, [explode, invalidate, reduced]);

  // Let a focus flight override the previous gesture completely. Drei
  // updates the orbit at priority -1, before we sample the flight below.
  useFrame((_, delta) => {
    if (!orbit) return;
    orbit.enableDamping = !reduced && !cam.current.active;
    orbit.dampingFactor = orbitDamping(delta);
  }, -2);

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
      if (!busy) setLeaders(current.current >= 0.98 ? buildLeaders(records) : []);
    }
    if (floor.current) floor.current.position.y = ground(smoothstep(current.current));
    prepared.lighting.exposed.value = presentation !== 'solid' && selection ? 1 : smoothstep(current.current);
    footprint.floor.visible = presentation === 'solid' && current.current < .05 && !faultPartId;
    footprint.floor.material.opacity = .92 * Math.max(0, 1 - current.current * 20);
    if (cam.current.active && orbit && !reduced) {
      const progress = studioTransition(cam.current.start, now, cam.current.duration);
      const pose = glideView(cam.current.from, cam.current.to, progress);
      camera.position.setFromSpherical(pose.orbit).add(pose.target);
      orbit.target.copy(pose.target);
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
    const now = performance.now();
    const moving = !!pass && (cam.current.active || current.current !== target.current ||
      pass.moved(camera, current.current));
    if (!frames.draw(() => {
      pass?.paint(gl, camera, size.width, size.height, current.current, now, moving);
      gl.render(scene, camera);
    })) {
      pass?.missed(now, moving);
      invalidate();
      return;
    }
    if (labels.current) drawCallouts(labels.current, leaders, camera, size.width, size.height);
    if (moving) invalidate(); // One more draw at full detail when motion settles.
    else if (!announced.current && current.current === explode && !cam.current.active) {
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
      }), record.partId === simulationPartId, record === engineRecord);
    }
    invalidate();
  }, [faultPartId, simulationPartId, hovered, invalidate, prepared.records, presentation, reduced, selection, sets, engineRecord, outline]);

  useLayoutEffect(() => {
    if (pass) gl.shadowMap.needsUpdate = true;
  }, [gl, pass, selection, presentation, faultPartId]);

  useLayoutEffect(() => {
    if (!orbit) return;
    const matched = selection ? prepared.records.filter(record => selectedRecord(record, selection)) : prepared.records;
    const exterior = selection && matched.length > 0 && exteriorDirection(matched[0], matched.length > 1);
    const eased = smoothstep(explode);
    if (engineRecord) outward.set(.38, .29, 1);
    else if (exterior) outward.copy(exterior);
    else if (!selection && modelId === 't70' && explode) {
      // The low front view keeps all four split wheels visible.
      outward.set(1, .46 - .106 * eased, 1.1 - .869 * eased);
    } else if (!fitted.current || lastCutaway.current || !selection) outward.set(1, .46, 1.1);
    else outward.copy(camera.position).sub(orbit.target);
    lastCutaway.current = !!engineRecord;
    if (outward.lengthSq() < 1e-4) outward.set(1, .46, 1.1);
    const pose = assemblyFrame(matched, eased, outward, size.width / size.height,
      camera instanceof THREE.PerspectiveCamera ? camera.fov : 27, !!engineRecord);
    if (!pose) return;
    const distance = Math.max(selection ? showcase.orbitMin : showcase.frameMin, pose.orbit.radius);
    cam.current.to.target.copy(pose.target);
    cam.current.to.orbit.setFromVector3(outward.setLength(distance));
    if (!fitted.current || reduced) {
      orbit.target.copy(cam.current.to.target);
      camera.position.copy(orbit.target).add(outward);
      orbit.update();
      cam.current.active = false;
      fitted.current = true;
      invalidate();
      return;
    }
    cam.current.from.orbit.setFromVector3(outward.copy(camera.position).sub(orbit.target));
    cam.current.from.target.copy(orbit.target);
    const moving = current.current !== explode;
    cam.current.start = moving ? split.current.start : performance.now();
    cam.current.duration = moving ? split.current.duration : 625;
    cam.current.active = true;
    invalidate();
  }, [camera, engineRecord, explode, invalidate, modelId, orbit, outward, prepared.records, reduced, selection, focusRequest, showcase.frameMin, showcase.orbitMin, size.width, size.height]);

  const pick = (event: ThreeEvent<PointerEvent>) => {
    const owner = partOwner(event.object);
    return owner ? prepared.records.find(record => record.object === owner) ?? null : null;
  };

  return (
    <>
      <mesh ref={floor} visible={presentation !== 'isolate' || !selection} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2000, 2000]} />
        <shadowMaterial opacity={.28} depthWrite={false} />
      </mesh>
      <primitive object={footprint.floor} />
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
      {engineRecord && <IntegratedEngine lighting={prepared.lighting} record={engineRecord} running={engineRunning && !reduced} speed={engineSpeed} spread={current} />}
      {hoveredRecord && createPortal(
        <Html center zIndexRange={[30, 0]} wrapperClass="part-tip-wrap" style={{ pointerEvents: 'none' }}>
          <div className="part-tip" role="tooltip">{hoverLabel(hoveredRecord.labelZh, lang, hoveredRecord.name, modelId)}</div>
        </Html>,
        hoveredRecord.object,
      )}
      {leaders.length > 0 && (!selection || presentation !== 'isolate') && <Html calculatePosition={screenOrigin} zIndexRange={[2, 1]}
        wrapperClass="parts-callout-layer" style={{ pointerEvents: 'none' }}>
        <svg ref={setLabels} aria-hidden="true"
          width={size.width} height={size.height} className="parts-callouts">
          {leaders.map(({ record }, index) => {
            if (selection && !selectedRecord(record, selection)) return null;
            const part = catalogByName(record.name, modelId);
            const label = part ? partTitle(part.node, lang, modelId) : record.labelZh;
            return <g key={record.name + label} data-index={index} visibility="hidden">
              <path /><circle r="3" /><text dominantBaseline="central">{label}</text>
            </g>;
          })}
        </svg>
      </Html>}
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

export default function PartsTractorScene({
  url,
  fine = false,
  engineRunning = false,
  engineCutaway = engineRunning,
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
  fine?: boolean;
  engineRunning?: boolean;
  engineCutaway?: boolean;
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
  const [stage, setStage] = useState<{ prepared: PreparedTractor; pixels: Uint16Array | null } | null>(null);
  const fail = useRef(onError);
  useEffect(() => {
    fail.current = onError;
  }, [onError]);

  // Start IO only after the committed scene has survived a layout pass.
  useEffect(() => {
    const controller = new AbortController();
    let current: PreparedTractor | null = null;
    setStage(null);
    const lightTable = readStudioLight(controller.signal);
    loadPartsTractor(url, name => catalogByName(name, modelId), controller.signal).then(async next => {
      if (controller.signal.aborted) { next.dispose(); return; }
      current = next;
      // Fine meshes already contain distinct wheel, lamp, enamel and scan materials.
      if (modelId === 't70' && !fine) finishT70(next.records);
      const pixels = await lightTable;
      if (!controller.signal.aborted) setStage({ prepared: next, pixels });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) fail.current(error instanceof Error ? error.message : String(error));
    });
    return () => {
      controller.abort();
      current?.dispose();
    };
  }, [modelId, url, fine]);

  if (!stage) return null;
  const { prepared, pixels } = stage;

  return (
    <Canvas
      className="tractor-canvas"
      events={studioEvents}
      frameloop={engineRunning && modelId === 'diesel' && !reduced ? 'always' : 'demand'}
      shadows
      camera={{ position: [showcase.camera[0], showcase.camera[1], showcase.camera[2]], fov: 27 }}
      gl={GL}
      dpr={continuous && constrained ? (engineCutaway ? [1, 1.25] : 1) : quality.dpr}
      onPointerMissed={event => { if (event.button === 0) onClear?.(); }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = fine ? 1.075 : 1.15;
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.shadowMap.type = THREE.PCFShadowMap;
      }}
    >
      <StudioBackground light={light} onLost={onLost} />
      <fog attach="fog" args={[look.fog, 24, 70]} />
      <StudioLighting prepared={prepared} light={light} constrained={constrained} />
      <EnvironmentLight pixels={pixels} size={quality.reflectionSize} />
      <TractorBody
        prepared={prepared}
        engineCutaway={engineCutaway}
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
      <OrbitControls makeDefault enableDamping={!reduced} dampingFactor={orbitDamping()} minDistance={fine ? .12 : showcase.orbitMin} maxDistance={80} maxPolarAngle={Math.PI / 2.05} />
    </Canvas>
  );
}
