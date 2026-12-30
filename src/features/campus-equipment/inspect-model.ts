import * as T from 'three';
import { bonnetHinge } from '../inspection/bonnet';
import { inspectionAssemblies, inspectionPath } from '../inspection/detail';
import { attachInspectionOrbit } from './inspection-resources';
import { readStudioLight, reflectionCards } from '../../lib/studio-environment';
import { frameEase, orbitDamping } from '../../lib/motion-tokens';
import { readPackagedModel } from '../../lib/packaged-model';
import { motionFrames } from '../../lib/motion-frames';
import { inspectionRatios, motionBudget, motionDetail } from './motion-detail';
import { studioShadow } from '../../lib/studio-shadow';
import { finishSurface } from '../../lib/studio-finish';
import { viewerLighting } from '../../lib/viewer-lighting';
import { decodeStudioModel } from '../../lib/studio-model';
import { publicAsset } from '@/lib/public-asset';
import { assemblies, exhibitPath, hallAssets, type CameraView, type DeviceId } from './inspection';
import type { Dimension } from './exhibit-dimensions';
import { cameraDirection, detailVertices, fitPerspective, glideView, resizeOrbit, verticalLimit, type CameraPose } from './camera-fit';

export interface ViewState {
  selected: string | null;
  separated: boolean;
  isolated: boolean;
  spinning: boolean;
  view: CameraView;
  reduced: boolean;
  revision: number;
  dimension?: Dimension;
  openHood?: boolean;
}
interface Callbacks {
  pick: (name: string | null) => void;
  interrupt: () => void;
  lost: () => void;
  firstFrame: () => void;
  bearing: (angle: number) => void;
  guide: (x1: number, y1: number, x2: number, y2: number, width: number, height: number) => void;
}
export interface Viewer {
  show: (next: ViewState) => void;
  zoom: (step: number) => void;
  rotate: (dx: number, dy: number) => void;
}
interface Group {
  key: string;
  node: T.Object3D;
  origin: T.Vector3;
  delta: T.Vector3;
  xyz: Float32Array;
  paints: T.MeshStandardMaterial[];
  focus: { value: number };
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
function machineGroups(model: T.Group, id: DeviceId, fine: boolean) {
  model.updateMatrixWorld(true);
  const meshes: T.Mesh[] = [];
  const keys = new Map<T.Object3D, string>();
  const groups: Group[] = [];
  const original = new Set<T.Material>();
  for (const key of fine ? inspectionAssemblies : hallAssets[id].assemblies) {
    const node = model.children.find(child => child.userData.assembly === key);
    if (!node || !assemblies[key]) throw new Error('Assembly unavailable');
    const colors = new Map<T.Material, T.MeshStandardMaterial>();
    const start = meshes.length;
    let count = 0;
    node.traverse(child => {
      if (!(child instanceof T.Mesh)) return;
      meshes.push(child);
      keys.set(child, key);
      count += child.geometry.getAttribute('position').count;
      if (!(child.material instanceof T.MeshStandardMaterial)) throw new Error('Unknown material');
      const source = child.material;
      original.add(source);
      if (!colors.has(source)) {
        const coat = source.clone();
        if (coat.name === 'paint') {
          // Keep enamel dark between the two broad panel reflections.
          coat.roughness = .19;
          coat.metalness = .23;
          coat.color.multiplyScalar(.88);
        }
        if (fine) {
          if (coat.name === 'paint') {
            coat.roughness = .274;
            coat.color.multiply(new T.Color(.82, .85, .91));
            if (coat instanceof T.MeshPhysicalMaterial) {
              coat.clearcoat = .52;
              coat.clearcoatRoughness = .174;
            }
          } else if (coat.name === 'rim') {
            coat.metalness = .36;
            coat.roughness = .315;
          } else if (['steel', 'satin', 'alloy'].includes(coat.name)) {
            coat.roughness *= .88;
          }
        }
        if (coat.name === 'glass') coat.opacity = fine ? .269 : .204;
        colors.set(source, coat);
      }
      child.material = colors.get(source)!;
      child.castShadow = !child.material.transparent;
      child.receiveShadow = child.castShadow;
    });
    // A single packed array per assembly. Avoid growing and copying
    // a second, boxed array for all of the detailed tread vertices.
    const xyz = new Float32Array(count * 3);
    const point = new T.Vector3();
    let offset = 0;
    for (let index = start; index < meshes.length; index++) {
      const mesh = meshes[index];
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++, offset += 3) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(xyz, offset);
      }
    }
    const paints = Array.from(colors.values());
    groups.push({ key, node, origin: node.position.clone(), delta: new T.Vector3(...assemblies[key].offset),
      xyz, paints, focus: { value: 0 } });
  }
  for (const material of original) material.dispose();
  return { meshes, keys, groups };
}

function studio(scene: T.Scene, renderer: T.WebGLRenderer, groups: Group[], lookup: Uint16Array | null, fine: boolean) {
  const { floor, map } = studioShadow(groups);
  const main = new T.DirectionalLight(0xfff5ea, 1.28);
  main.position.set(-2.42, 7.1, 4.2);
  main.castShadow = true;
  const resolution = fine ? 2048 : 1024;
  main.shadow.mapSize.set(resolution, resolution);
  Object.assign(main.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 3, far: 16 });
  main.shadow.camera.updateProjectionMatrix();
  main.shadow.normalBias = fine ? .00165 : .0031;
  main.shadow.bias = fine ? -.000129 : -.00023;
  main.shadow.radius = 2.5;
  const rim = new T.DirectionalLight(0xd8edff, 1.53);
  rim.position.set(-2.1, 3.8, -5);
  scene.add(floor, main, rim);
  const cards = reflectionCards(renderer, lookup);
  if (cards) {
    scene.environment = cards.texture;
    scene.environmentIntensity = fine ? .54 : .675;
    if (fine) {
      scene.environmentRotation.y = -.31;
      main.intensity = 1.51;
      rim.intensity = 2.23;
    }
  } else scene.add(new T.HemisphereLight(0xfffffc, 0xe0e1e3, 2.63));
  return {
    floor,
    dispose() {
      main.shadow.dispose();
      map.dispose();
      scene.environment = null;
      cards?.dispose();
    },
  };
}

export async function createViewer(canvas: HTMLCanvasElement, id: DeviceId, signal: AbortSignal, events: Callbacks, precision = false): Promise<Viewer> {
  const fine = precision && id === 'a2';
  signal.throwIfAborted();
  const [data, lookup] = await Promise.all([
    readPackagedModel(publicAsset(fine ? inspectionPath('6m') : exhibitPath(id, 'glb')), signal),
    readStudioLight(signal),
  ]);
  signal.throwIfAborted();
  const gltf = await decodeStudioModel(data, signal);
  const { scene: model } = gltf;
  const scene = new T.Scene();
  scene.add(model);
  const cleanup: Array<() => void> = [() => disposeTree(scene)];
  const dispose = () => {
    signal.removeEventListener('abort', dispose);
    for (const release of cleanup.splice(0).reverse()) release();
  };
  signal.addEventListener('abort', dispose, { once: true });
  try {
    if (signal.aborted) { dispose(); signal.throwIfAborted(); }
    const detail = await motionDetail(gltf);
    signal.throwIfAborted();
    const adapt = motionBudget();
    const { meshes, keys, groups } = machineGroups(model, id, fine);
    const envelope = new T.Box3();
    for (const group of groups) envelope.union(new T.Box3().setFromArray(group.xyz));
    const size = envelope.getSize(new T.Vector3());
    const scale = 3 / Math.max(size.x, size.y, size.z);
    model.scale.setScalar(scale);
    for (const group of groups) {
      group.delta.multiplyScalar(3);
      for (let i = 0; i < group.xyz.length; i++) group.xyz[i] *= scale;
    }
    const hood = fine && groups.find(g => g.key === 'hood');
    const hinge = hood && bonnetHinge(hood.xyz, scale, hood.node);
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: fine ? 'default' : 'low-power' });
    // Release scene materials, shadows and textures before their WebGL owner.
    cleanup.unshift(() => {
      renderer.dispose();
      if (!canvas.isConnected) renderer.forceContextLoss();
    });
    const lighting = viewerLighting();
    cleanup.push(lighting.dispose);
    for (const { paints, focus } of groups) {
      for (const material of paints) finishSurface(material, lighting, focus);
    }
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = T.AgXToneMapping;
    renderer.toneMappingExposure = fine ? 1.16 : 1.23;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const frames = motionFrames(renderer.getContext() as WebGL2RenderingContext);
    cleanup.push(frames.release);
    const { floor, dispose: releaseStudio } = studio(scene, renderer, groups, lookup, fine);
    cleanup.push(releaseStudio);
    const camera = new T.PerspectiveCamera(24, 1, .01, 80);
    camera.position.set(4, 2, 4);
    const { controls, dispose: releaseOrbit } = attachInspectionOrbit(camera, canvas);
    cleanup.push(releaseOrbit);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = orbitDamping();
    controls.rotateSpeed = .72;
    controls.zoomSpeed = .8;
    controls.minDistance = .16;
    controls.maxDistance = 40;
    controls.minPolarAngle = .002;
    controls.maxPolarAngle = Math.PI * .87;
    controls.autoRotateSpeed = .97;
    let state: ViewState | undefined;
    let spread = 0, bonnet = 0;
    let flight: { from: CameraPose; to: CameraPose; start: number; duration: number } | null = null;
    let stopped = false, visible = true, frame = 0, lastTime = 0;
    let dirtyShadow = true, coarseShadow = false, userOrbit = false;
    let changing = false, painted = false, orbitChanged = false;
    let ratios = inspectionRatios(1, 1, 1);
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
      const close = selected && !next.isolated && !next.separated && !next.spinning && !next.dimension;
      const geometry = target.map(g => ({
        xyz: next.openHood && g === hood && hinge ? hinge.raised :
          close ? detailVertices(id, g.key, next.view, g.xyz, scale) : g.xyz,
        shift: next.separated ? g.delta : origin,
      }));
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
      const margin = next.dimension ? .73 : next.selected && !next.isolated ? .66 : .892;
      const vertical = lastWidth < 610 ? verticalLimit(lastHeight, margin) : margin;
      return fitPerspective(geometry, cameraDirection(next.view, id), camera.aspect, camera.fov, margin, vertical);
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
      for (const group of groups) {
        const showPart = !isolate || next.selected === group.key;
        if (group.node.visible !== showPart) dirtyShadow = true;
        group.node.visible = showPart;
      }
      floor.visible = !isolate && !next.separated;
      if (!previous) {
        const to = fit(next);
        const from = { target: to.target.clone(), orbit: to.orbit.clone() };
        from.orbit.theta += .042;
        from.orbit.radius *= 1.028;
        fly(to, 820, from);
      } else if (next.revision !== previous.revision || next.spinning && !previous.spinning ||
          next.openHood !== previous.openHood || next.separated !== previous.separated || next.isolated !== previous.isolated || next.selected !== previous.selected) {
        userOrbit = false;
        fly(fit(next));
      } else if (!next.spinning) {
        controls.autoRotate = false;
        if (previous.spinning) userOrbit = true;
        if (next.reduced || previous.spinning) flight = null;
      }
      schedule();
    }
    const guideA = new T.Vector3(), guideB = new T.Vector3();
    function draw(time: number) {
      frame = 0;
      if (!live() || !state) return;
      const elapsed = lastTime && time > lastTime ? (time - lastTime) / 1000 : 1 / 60;
      lastTime = time;
      const blend = frameEase(9, elapsed, state.reduced);
      const ease = (before: number, after: number) => {
        const value = T.MathUtils.lerp(before, after, blend);
        if (Math.abs(value - after) < .001) return after;
        changing = true;
        return value;
      };
      changing = false;
      const nextSpread = ease(spread, state.separated ? 1 : 0);
      const lift = ease(bonnet, state.openHood ? 1 : 0);
      for (const group of groups) {
        if (group === hood && hinge && (nextSpread !== spread || lift !== bonnet)) {
          hinge.move(lift, nextSpread, group.delta);
          dirtyShadow = true;
        } else if (nextSpread !== spread) {
          group.node.position.copy(group.origin).addScaledVector(group.delta, nextSpread / scale);
          dirtyShadow = true;
        }
        const highlight = state.selected && !state.isolated ? state.selected === group.key ? 1 : -1 : 0;
        group.focus.value = ease(group.focus.value, highlight);
      }
      spread = nextSpread;
      bonnet = lift;
      lighting.exposed.value = state.isolated && state.selected ? 1 : Math.max(spread, bonnet * .49);
      controls.autoRotate = state.spinning && !state.reduced && !flight;
      // Manual orbit eases out. A paused motor tour must not keep applying
      // the control's accumulated angular delta for several more frames.
      controls.enableDamping = !state.reduced && !controls.autoRotate;
      if (flight) {
        const t = flight.duration ? Math.max(0, (time - flight.start) / flight.duration) : 1;
        setPose(glideView(flight.from, flight.to, t));
        if (t >= 1) flight = null;
      }
      // OrbitControls can also update *between* frames (wheel or pointer).
      // A stationary pointer, even one still held down, should regain detail.
      controls.dampingFactor = orbitDamping(elapsed);
      controls.update(Math.min(.055, elapsed));
      // A pointer event may arrive well before the next animation frame.
      controls.dampingFactor = orbitDamping();
      const moving = !!(changing || flight || controls.autoRotate || orbitChanged);
      orbitChanged = false;
      if (!frames.draw(() => {
        const coarse = adapt(time, moving);
        const ratio = coarse ? ratios.coarse : moving ? ratios.moving : ratios.still;
        if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
        detail(coarse);
        // Reuse a full shadow during camera motion. If parts moved while
        // drawing the lighter mesh, restore their full shadows at rest.
        renderer.shadowMap.needsUpdate = dirtyShadow || (coarseShadow && !coarse);
        if (renderer.shadowMap.needsUpdate) coarseShadow = coarse;
        dirtyShadow = false;
        renderer.render(scene, camera);
      })) {
        adapt(time, moving, true);
        // Keep the latest pose, including the last frame after a gesture.
        // Only move dimension and bearing overlays with a submitted frame.
        schedule();
        return;
      }
      if (!painted) {
        painted = true;
        events.firstFrame();
      }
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
      if (moving) schedule();
      else lastTime = 0;
    }
    function interrupt() {
      userOrbit = true;
      flight = null;
      controls.autoRotate = false;
      events.interrupt();
      schedule();
    }
    const onOrbit = () => { orbitChanged = true; schedule(); };
    controls.addEventListener('change', onOrbit);
    controls.addEventListener('start', interrupt);
    cleanup.push(() => {
      controls.removeEventListener('change', onOrbit);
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
      detail(false);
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
      ratios = inspectionRatios(width, height, devicePixelRatio, fine);
      renderer.setDrawingBufferSize(width, height, ratios.moving);
      const previousAspect = camera.aspect;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!state) return;
      if (userOrbit) {
        const pose = resizeOrbit(flight?.to ?? currentPose(), previousAspect, camera.aspect);
        pose.orbit.radius = T.MathUtils.clamp(pose.orbit.radius, controls.minDistance, controls.maxDistance);
        fly(pose, 340);
      } else fly(fit(state), 340);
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
