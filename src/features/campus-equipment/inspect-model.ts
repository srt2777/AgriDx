import * as T from 'three';
import { attachInspectionOrbit } from './inspection-resources';
import { viewerLighting } from '../../lib/viewer-lighting';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { publicAsset } from '@/lib/public-asset';
import { assemblies, exhibitPath, hallAssets, type CameraView, type DeviceId } from './inspection';
import type { Dimension } from './exhibit-dimensions';
import { cameraDirection, fitPerspective, glideView, type CameraPose } from './camera-fit';

export interface ViewState {
  selected: string | null;
  separated: boolean;
  isolated: boolean;
  spinning: boolean;
  view: CameraView;
  reduced: boolean;
  revision: number;
  dimension?: Dimension;
}
interface Callbacks {
  pick: (name: string | null) => void;
  interrupt: () => void;
  lost: () => void;
  bearing: (angle: number) => void;
  guide: (x1: number, y1: number, x2: number, y2: number, width: number, height: number) => void;
}
export interface Viewer {
  show: (next: ViewState) => void;
  zoom: (step: number) => void;
  rotate: (dx: number, dy: number) => void;
}
interface Finish {
  material: T.MeshStandardMaterial;
  color: T.Color;
  emission: T.Color;
}
interface Group {
  key: string;
  node: T.Object3D;
  origin: T.Vector3;
  delta: T.Vector3;
  xyz: Float32Array;
  paints: Finish[];
  emphasis: number;
}

const origin = new T.Vector3();
function disposeTree(scene: T.Object3D) {
  const materials = new Set<T.Material>();
  const geometries = new Set<T.BufferGeometry>();
  scene.traverse(obj => {
    if (!(obj instanceof T.Mesh || obj instanceof T.Line)) return;
    geometries.add(obj.geometry);
    const slots = Array.isArray(obj.material) ? obj.material : [obj.material];
    slots.forEach(slot => materials.add(slot));
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/** Keep shared paint within each assembly, but not between assemblies.
 * The source models are untextured. Vertices are converted only once. */
function machineGroups(model: T.Group, id: DeviceId) {
  model.updateMatrixWorld(true);
  const meshes: T.Mesh[] = [];
  const keys = new Map<T.Object3D, string>();
  const groups: Group[] = [];
  const original = new Set<T.Material>();
  for (const key of hallAssets[id].assemblies) {
    const node = model.children.find(child => child.userData.assembly === key);
    if (!node || !assemblies[key]) throw new Error('Assembly unavailable');
    const colors = new Map<T.Material, T.MeshStandardMaterial>();
    const points: number[] = [];
    node.traverse(child => {
      if (!(child instanceof T.Mesh)) return;
      meshes.push(child);
      keys.set(child, key);
      const p = child.geometry.getAttribute('position');
      const v = new T.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(child.matrixWorld);
        points.push(v.x, v.y, v.z);
      }
      if (!(child.material instanceof T.MeshStandardMaterial)) throw new Error('Unknown material');
      const source = child.material;
      original.add(source);
      if (!colors.has(source)) colors.set(source, source.clone());
      child.material = colors.get(source)!;
      child.castShadow = !child.material.transparent;
      child.receiveShadow = child.castShadow;
    });
    const paints = Array.from(colors.values(), material => ({ material, color: material.color.clone(), emission: material.emissive.clone() }));
    groups.push({ key, node, origin: node.position.clone(), delta: new T.Vector3(...assemblies[key].offset),
      xyz: new Float32Array(points), paints, emphasis: 0 });
  }
  for (const material of original) material.dispose();
  return { meshes, keys, groups };
}

function studio(scene: T.Scene, shadows: boolean) {
  const key = new T.DirectionalLight(0xfff4df, 2.38);
  key.position.set(3.8, 7, 4.2);
  if (shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 3, far: 16 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = .006;
    key.shadow.bias = -.00018;
  }
  const rim = new T.DirectionalLight(0xdff4ff, 2.1);
  rim.position.set(.2, 3, -5);
  const fill = new T.DirectionalLight(0xf3fcff, .86);
  fill.position.set(-4, 1, -1);
  scene.add(new T.HemisphereLight(0xfffffa, 0xcbdad6, 1.82), key, rim, fill);
  const floor = new T.Mesh(new T.PlaneGeometry(14, 14), new T.ShadowMaterial({ opacity: .2, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.01;
  floor.receiveShadow = true;
  const marks = new T.Group();
  const mint = new T.LineBasicMaterial({ color: 0x518572, transparent: true, opacity: .45, depthWrite: false });
  const ticks: number[] = [];
  for (let i = 0; i < 96; i++) {
    const t = Math.PI * 2 * i / 96;
    for (const r of [1.82, i % 8 ? 1.854 : 1.904]) ticks.push(r * Math.sin(t), -.012, r * Math.cos(t));
  }
  marks.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(ticks, 3)), mint));
  const ring = new T.Mesh(new T.RingGeometry(1.763, 1.77, 144),
    new T.MeshBasicMaterial({ color: 0x699783, transparent: true, opacity: .45, side: T.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -.008;
  marks.add(ring);
  scene.add(floor, marks);
  return { key, floor, marks };
}

export async function createViewer(canvas: HTMLCanvasElement, id: DeviceId, signal: AbortSignal, events: Callbacks): Promise<Viewer> {
  signal.throwIfAborted();
  const response = await fetch(publicAsset(exhibitPath(id, 'glb')), { signal });
  if (!response.ok) throw new Error('Model unavailable');
  const data = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene: model } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '');
  if (signal.aborted) { disposeTree(model); signal.throwIfAborted(); }
  const scene = new T.Scene();
  scene.add(model);
  const cleanup: Array<() => void> = [() => disposeTree(scene)];
  const dispose = () => {
    signal.removeEventListener('abort', dispose);
    for (const release of cleanup.splice(0).reverse()) release();
  };
  signal.addEventListener('abort', dispose, { once: true });
  try {
    const { meshes, keys, groups } = machineGroups(model, id);
    const size = new T.Box3().setFromObject(model, true).getSize(new T.Vector3());
    const scale = 3 / Math.max(size.x, size.y, size.z);
    model.scale.setScalar(scale);
    for (const group of groups) {
      group.delta.multiplyScalar(3);
      for (let i = 0; i < group.xyz.length; i++) group.xyz[i] *= scale;
    }
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    // Release scene materials, shadows and textures before their WebGL owner.
    cleanup.unshift(() => {
      renderer.dispose();
      if (!canvas.isConnected) renderer.forceContextLoss();
    });
    const lighting = viewerLighting();
    cleanup.push(lighting.dispose);
    for (const { paints } of groups) {
      for (const { material } of paints) material.onBeforeCompile = lighting.bind;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const { key, floor, marks } = studio(scene, true);
    cleanup.push(() => key.shadow.dispose());
    const camera = new T.PerspectiveCamera(34, 1, .01, 55);
    camera.position.set(4, 2, 4);
    const { controls, dispose: releaseOrbit } = attachInspectionOrbit(camera, canvas);
    cleanup.push(releaseOrbit);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = .103;
    controls.rotateSpeed = .72;
    controls.zoomSpeed = .8;
    controls.minDistance = .16;
    controls.maxDistance = 28;
    controls.minPolarAngle = .002;
    controls.maxPolarAngle = Math.PI * .87;
    controls.autoRotateSpeed = .97;
    let state: ViewState | undefined;
    let spread = 0;
    let flight: { from: CameraPose; to: CameraPose; start: number; duration: number } | null = null;
    let stopped = false, visible = true, frame = 0, lastTime = 0;
    let dirtyShadow = true, changing = false;
    const live = () => !signal.aborted && !stopped && visible && !document.hidden;
    function schedule() {
      if (!frame && live() && state) frame = requestAnimationFrame(draw);
    }
    function currentPose(): CameraPose {
      return { target: controls.target.clone(), orbit: new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target)) };
    }
    function fit(next: ViewState) {
      const selected = next.selected;
      const target = selected && (!next.spinning || next.isolated) ? groups.filter(g => g.key === selected) : groups;
      const geometry = target.map(g => ({ xyz: g.xyz, shift: next.separated ? g.delta : origin }));
      if (next.dimension) {
        const { from, to } = next.dimension;
        geometry.push({ xyz: Float32Array.from([...from, ...to], x => x * scale), shift: origin });
      }
      // Both seeders have 24 rows. For the pitch show the two central
      // contact bands at readable scale, retaining all rows for panning.
      if (next.dimension?.key === 'pitch') {
        return fitPerspective([geometry[geometry.length - 1]], cameraDirection('rear', id), camera.aspect, camera.fov, .38);
      }
      if (next.spinning) {
        const box = new T.Box3();
        const v = new T.Vector3();
        for (const { xyz, shift } of geometry) {
          for (let i = 0; i < xyz.length; i += 3) box.expandByPoint(v.fromArray(xyz, i).add(shift));
        }
        const center = box.getCenter(new T.Vector3());
        let radius = 0;
        for (const { xyz, shift } of geometry) {
          for (let i = 0; i < xyz.length; i += 3) radius = Math.max(radius, v.fromArray(xyz, i).add(shift).distanceTo(center));
        }
        const angle = Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
        return { target: center, orbit: new T.Spherical(radius / Math.sin(angle) * 1.06, 1.2, currentPose().orbit.theta) };
      }
      return fitPerspective(geometry, cameraDirection(next.view, id), camera.aspect, camera.fov, next.dimension ? .73 : next.selected && !next.isolated ? .66 : .87);
    }
    function fly(to: CameraPose, duration = 680, start = currentPose()) {
      // Flush residual manual inertia before following the prescribed path.
      controls.autoRotate = false;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = !state?.reduced;
      flight = { from: start, to, start: performance.now(), duration: state?.reduced ? 0 : duration };
      schedule();
    }
    function setPose(pose: CameraPose) {
      controls.target.copy(pose.target);
      camera.position.setFromSpherical(pose.orbit).add(controls.target);
    }
    function show(next: ViewState) {
      if (signal.aborted) return;
      const previous = state;
      state = next;
      controls.enableDamping = !next.reduced;
      const isolate = Boolean(next.selected && next.isolated);
      for (const group of groups) group.node.visible = !isolate || next.selected === group.key;
      marks.visible = !next.selected && !next.separated && !next.dimension;
      floor.visible = !isolate && !next.separated;
      dirtyShadow = true;
      if (!previous) {
        const to = fit(next);
        const from = { target: to.target.clone(), orbit: to.orbit.clone() };
        from.orbit.theta += .19;
        from.orbit.radius *= 1.095;
        fly(to, 820, from);
      } else if (next.revision !== previous.revision || next.spinning && !previous.spinning ||
          next.separated !== previous.separated || next.isolated !== previous.isolated || next.selected !== previous.selected) {
        fly(fit(next));
      } else if (!next.spinning) {
        controls.autoRotate = false;
        if (next.reduced || previous.spinning) flight = null;
      }
      schedule();
    }
    const guideA = new T.Vector3(), guideB = new T.Vector3();
    const glow = new T.Color('#bc761b');
    function draw(time: number) {
      frame = 0;
      if (!live() || !state) return;
      const dt = Math.min(.055, ((time - lastTime) || 16.67) / 1000);
      lastTime = time;
      const blend = state.reduced ? 1 : 1 - Math.exp(-dt * 9);
      const ease = (before: number, after: number) => {
        const value = T.MathUtils.lerp(before, after, blend);
        if (Math.abs(value - after) < .001) return after;
        changing = true;
        return value;
      };
      changing = false;
      const nextSpread = ease(spread, state.separated ? 1 : 0);
      for (const group of groups) {
        if (nextSpread !== spread) {
          group.node.position.copy(group.origin).addScaledVector(group.delta, nextSpread / scale);
          dirtyShadow = true;
        }
        const highlight = state.selected && !state.isolated ? state.selected === group.key ? 1 : -1 : 0;
        const emphasis = ease(group.emphasis, highlight);
        if (emphasis === group.emphasis) continue;
        group.emphasis = emphasis;
        for (const paint of group.paints) {
          paint.material.color.copy(paint.color);
          if (emphasis < 0) paint.material.color.multiplyScalar(1 + .51 * emphasis);
          paint.material.emissive.copy(paint.emission).lerp(glow, Math.max(0, emphasis) * .61);
        }
      }
      spread = nextSpread;
      controls.autoRotate = state.spinning && !state.reduced && !flight;
      // Manual orbit eases out. A paused motor tour must not keep applying
      // the control's accumulated angular delta for several more frames.
      controls.enableDamping = !state.reduced && !controls.autoRotate;
      if (flight) {
        const t = flight.duration ? Math.max(0, (time - flight.start) / flight.duration) : 1;
        setPose(glideView(flight.from, flight.to, t));
        if (t >= 1) flight = null;
      }
      const moved = controls.update(dt);
      renderer.shadowMap.needsUpdate = dirtyShadow;
      dirtyShadow = false;
      renderer.render(scene, camera);
      if (state.dimension) {
        guideA.fromArray(state.dimension.from).multiplyScalar(scale).project(camera);
        guideB.fromArray(state.dimension.to).multiplyScalar(scale).project(camera);
        if (spread || Math.abs(guideA.z) > 1 || Math.abs(guideB.z) > 1) {
          events.guide(0, 0, 0, 0, lastWidth, lastHeight);
        } else {
          events.guide((guideA.x + 1) * lastWidth / 2, (1 - guideA.y) * lastHeight / 2,
            (guideB.x + 1) * lastWidth / 2, (1 - guideB.y) * lastHeight / 2, lastWidth, lastHeight);
        }
      }
      events.bearing(controls.getAzimuthalAngle());
      if (changing || flight || (state.spinning && !state.reduced) || moved) schedule();
    }
    function interrupt() {
      flight = null;
      controls.autoRotate = false;
      events.interrupt();
      schedule();
    }
    controls.addEventListener('change', schedule);
    controls.addEventListener('start', interrupt);
    cleanup.push(() => {
      controls.removeEventListener('change', schedule);
      controls.removeEventListener('start', interrupt);
      cancelAnimationFrame(frame);
    });
    let press: { id: number; x: number; y: number } | null = null;
    const cancel = () => { press = null; };
    canvas.addEventListener('pointerdown', e => {
      press = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    }, { signal });
    canvas.addEventListener('pointermove', e => {
      if (press && (press.id !== e.pointerId || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6)) cancel();
    }, { signal });
    canvas.addEventListener('pointercancel', cancel, { signal });
    canvas.addEventListener('pointerup', e => {
      if (!press || press.id !== e.pointerId) return;
      const isTap = Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 6;
      cancel();
      if (!isTap) return;
      const r = canvas.getBoundingClientRect();
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2((e.clientX - r.left) * 2 / r.width - 1, 1 - (e.clientY - r.top) * 2 / r.height), camera);
      const hits = ray.intersectObjects(meshes, false).filter(hit =>
        !state?.isolated || keys.get(hit.object) === state.selected);
      const hit = hits[0];
      if (hit || !state?.isolated) events.pick(hit ? keys.get(hit.object) ?? null : null);
    }, { signal });
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      stopped = true;
      events.lost();
    }, { signal });
    let lastWidth = 0, lastHeight = 0;
    function resize() {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height || signal.aborted || width === lastWidth && height === lastHeight) return;
      lastWidth = width;
      lastHeight = height;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65, Math.sqrt(2200000 / (width * height))));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (state) fly(fit(state), 340);
    }
    const bounds = new ResizeObserver(resize);
    bounds.observe(canvas);
    const visibility = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) schedule();
    });
    visibility.observe(canvas);
    document.addEventListener('visibilitychange', schedule, { signal });
    cleanup.push(() => { bounds.disconnect(); visibility.disconnect(); });
    resize();
    return {
      show,
      zoom(step) {
        const pose = currentPose();
        const distance = flight?.to.orbit.radius ?? pose.orbit.radius;
        interrupt();
        pose.orbit.radius = T.MathUtils.clamp(distance * Math.pow(.79, step), controls.minDistance, controls.maxDistance);
        fly(pose, 290);
      },
      rotate(dx, dy) {
        const pose = currentPose();
        interrupt();
        pose.orbit.theta += dx * .28;
        pose.orbit.phi = T.MathUtils.clamp(pose.orbit.phi + dy * .21, controls.minPolarAngle, controls.maxPolarAngle);
        fly(pose, 290);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
