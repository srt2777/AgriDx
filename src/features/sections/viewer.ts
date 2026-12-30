import * as T from 'three';
import { viewerLighting } from '@/lib/viewer-lighting';
import { finishSurface } from '@/lib/studio-finish';
import { readStudioLight, reflectionCards } from '@/lib/studio-environment';
import { disposeStudioModel } from '@/lib/studio-model';
import { motionFrames } from '@/lib/motion-frames';
import { frameEase, orbitDamping } from '@/lib/motion-tokens';
import { glideView, type CameraPose } from '@/lib/glide-view';
import { attachInspectionOrbit } from '../campus-equipment/inspection-resources';
import { inspectionRatios, motionBudget } from '../campus-equipment/motion-detail';
import { recipes } from './geometry/recipes';
import { assemble, type Solid } from './geometry/solid';
import { sectionAngles, type Section } from './catalog';
import { currentPose, frameSection } from './frame';
import { surfaceAnchor, type SurfaceAnchor } from './anchor';
import type { ProjectedPoint } from './marker';

export type SceneMode = {
  piece: string | null;
  cut: boolean;
  isolate: boolean;
  spread: number;
  scrub: boolean;
  run: boolean;
  reduced: boolean;
  revision: number;
  paused: boolean;
};
type Events = {
  onPick: (id: string | null) => void;
  onPaint: () => void;
  onLost: () => void;
  onPoint: (point?: ProjectedPoint) => void;
};
export interface SectionViewer {
  show(next: SceneMode): void;
  rotate(horizontal: number, vertical: number): void;
  zoom(factor: number): void;
  front(): void;
}

export async function createSectionViewer(canvas: HTMLCanvasElement, section: Section,
  signal: AbortSignal, events: Events): Promise<SectionViewer> {
  const pixels = await readStudioLight(signal);
  signal.throwIfAborted();
  const teardown: Array<() => void> = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    for (const clean of teardown.reverse()) clean();
  }
  signal.addEventListener('abort', dispose, { once: true });

  try {
    // A disabled or exhausted WebGL context is an expected fallback.
    // Request the exact context once and reuse it for the renderer.
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
    if (!context || context.isContextLost()) throw new Error('WebGL2 unavailable');
    const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true, powerPreference: 'low-power' });
    teardown.push(() => {
      renderer.dispose();
      if (!canvas.isConnected) renderer.forceContextLoss();
    });
    renderer.setClearColor(0, 0);
    renderer.toneMapping = T.AgXToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const scene = new T.Scene();
    const lighting = viewerLighting();
    teardown.push(lighting.dispose);
    const panels = reflectionCards(renderer, pixels, 64);
    if (panels) {
      scene.environment = panels.texture;
      scene.environmentIntensity = .739;
      teardown.push(() => { scene.environment = null; panels.dispose(); });
    } else scene.add(new T.HemisphereLight(0xf8faff, 0xe2decf, 2.46));
    const key = new T.DirectionalLight(0xfff6e9, 1.51);
    key.position.set(-5.8, 9.6, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -.00018;
    key.shadow.normalBias = .004;
    key.shadow.radius = 2.3;
    const rim = new T.DirectionalLight(0xd7eaff, 1.98);
    rim.position.set(1.25, 3, -5);
    scene.add(key, key.target, rim);
    teardown.push(() => key.shadow.dispose());
    const camera = new T.PerspectiveCamera(26, 1, .005, 185);
    const home = new T.Vector3(...(sectionAngles[section] ?? [.55, .39, 1])).normalize();
    camera.position.copy(home).multiplyScalar(9);
    const { controls, dispose: releaseOrbit } = attachInspectionOrbit(camera, canvas);
    teardown.push(releaseOrbit);
    controls.zoomToCursor = true;
    controls.minPolarAngle = .008;
    controls.maxPolarAngle = Math.PI - .008;
    controls.minDistance = .11;
    controls.maxDistance = 80;
    controls.rotateSpeed = .71;
    controls.zoomSpeed = .91;
    controls.enableDamping = true;
    controls.dampingFactor = orbitDamping();
    const frames = motionFrames(renderer.getContext() as WebGL2RenderingContext);
    teardown.push(frames.release);
    const adapt = motionBudget();
    let ratios = inspectionRatios(1, 1, 1);
    let solid: Solid, mode: SceneMode;
    const focus = new Map<string, { value: number }>();
    let inView = true, painted = false, changed = false, dirtyShadow = true;
    let w = 0, h = 0, frame = 0, time = 0, spread = 0, angle = .43;
    let separation: { from: number; start: number } | null = null;
    let flight: { from: CameraPose; to: CameraPose; start: number; duration: number } | null = null;
    let pick: SurfaceAnchor | null = null;
    teardown.push(() => {
      if (solid) disposeStudioModel(solid.model);
      cancelAnimationFrame(frame);
    });

    const fit = (direction = home) => {
      const moving = mode.run && !mode.reduced && solid.motion;
      const result = frameSection(solid, direction, camera, { width: w, height: h }, moving);
      const envelope = new T.Box3();
      solid.model.traverseVisible(node => {
        if (node instanceof T.Mesh) envelope.expandByObject(node);
      });
      const center = envelope.getCenter(new T.Vector3());
      const extent = Math.max(.24, envelope.getSize(new T.Vector3()).length() * .62);
      key.target.position.copy(center);
      key.position.set(-5.8, 9.6, 7).add(center);
      const shadow = key.shadow.camera;
      Object.assign(shadow, { left: -extent, right: extent, top: extent, bottom: -extent, near: .1, far: 40 });
      shadow.updateProjectionMatrix();
      dirtyShadow = true;
      return result;
    };
    const aim = (pose: CameraPose) => {
      controls.target.copy(pose.target);
      camera.position.setFromSpherical(pose.orbit).add(pose.target);
      camera.lookAt(pose.target);
    };
    function fly(to: CameraPose, duration = 508) {
      controls.enableDamping = false;
      controls.update();
      if (!painted || !duration || mode.reduced) {
        flight = null;
        aim(to);
      } else flight = { from: currentPose(camera, controls.target), to, start: performance.now(), duration };
      wake();
    }
    function live() {
      return !disposed && mode && !mode.paused && inView && !document.hidden && !!w && !!h;
    }
    function wake() {
      if (!frame && live()) frame = requestAnimationFrame(draw);
    }
    function resize() {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (disposed || (width === w && height === h)) return;
      w = width; h = height;
      if (!w || !h) return;
      ratios = inspectionRatios(w, h, window.devicePixelRatio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (mode) fly(fit(painted ? direction() : home), 0);
    }
    function direction() {
      return camera.position.clone().sub(controls.target).normalize();
    }
    const solo = () => mode.isolate ? mode.piece : null;
    function build() {
      if (solid) {
        scene.remove(solid.model);
        disposeStudioModel(solid.model);
        renderer.renderLists.dispose();
      }
      pick = null;
      solid = assemble(recipes[section], mode.cut);
      focus.clear();
      for (const [id, part] of solid.pieces) {
        const value = { value: 0 };
        focus.set(id, value);
        for (const material of part.materials) finishSurface(material, lighting, value);
      }
      scene.add(solid.model);
    }
    function show(next: SceneMode) {
      if (disposed) return;
      try {
        const before = mode;
        mode = next;
        if (!before || before.cut !== mode.cut) build();
        if (pick && mode.piece !== pick.id) pick = null;
        const reset = !before || mode.revision !== before.revision;
        if (reset) angle = .43;
        if (!before || mode.scrub || mode.reduced) {
          spread = mode.spread;
          separation = null;
        } else if (before.spread !== mode.spread) {
          separation = { from: spread, start: performance.now() };
        }
        if (reset || before.isolate !== mode.isolate || mode.isolate && before.piece !== mode.piece ||
            before.spread !== mode.spread || mode.run && !before.run || before.cut !== mode.cut) {
          solid.pose(mode.spread, angle, solo());
          fly(fit(reset ? home : direction()), mode.scrub ? 0 : 486);
          if (separation && flight && before?.spread !== mode.spread) separation.start = flight.start;
          dirtyShadow = true;
        }
        if (mode.reduced && flight) { aim(flight.to); flight = null; }
        solid.pose(spread, angle, solo());
        lighting.exposed.value = solo() ? 1 : spread;
        wake();
      } catch { lost(); }
    }

    const point = new T.Vector3();
    function mark() {
      const part = mode.piece && solid.pieces.get(mode.piece);
      if (!part || !part.node.visible || mode.isolate) return events.onPoint();
      pick ??= surfaceAnchor(part, camera) ?? null;
      if (!pick) return events.onPoint();
      point.copy(pick.local).applyMatrix4(pick.mesh.matrixWorld).project(camera);
      if (Math.abs(point.x) > .97 || Math.abs(point.y) > .94 || Math.abs(point.z) > 1) events.onPoint();
      else events.onPoint({ x: (1 + point.x) * w / 2, y: (1 - point.y) * h / 2, width: w, height: h });
    }
    function draw(now: number) {
      frame = 0;
      if (!live()) return;
      try {
        const seconds = time ? Math.min(.088, (now - time) / 1000) : 1 / 60;
        time = now;
        const ease = frameEase(12, seconds, mode.reduced);
        const playing = mode.run && solid.motion && !mode.reduced;
        let moving = false;
        if (playing) angle += seconds * 1.63;
        if (separation) {
          // The same clock drives camera and parts. On a slow display the
          // next paint catches up even if intermediate frames were skipped.
          const step = T.MathUtils.clamp((now - separation.start) / 486, 0, 1);
          spread = T.MathUtils.lerp(separation.from, mode.spread, step);
          if (step === 1) { separation = null; spread = mode.spread; }
          dirtyShadow = true;
        }
        if (playing || dirtyShadow) solid.pose(spread, angle, solo());
        lighting.exposed.value = solo() ? 1 : spread;
        for (const [id, item] of focus) {
          const to = mode.piece && !mode.isolate ? id === mode.piece ? 1 : -1 : 0;
          if (item.value === to) continue;
          item.value = T.MathUtils.lerp(item.value, to, ease);
          if (Math.abs(item.value - to) < .003) item.value = to;
          else moving = true;
        }
        if (flight) {
          const step = Math.min(1, Math.max(0, (now - flight.start) / flight.duration));
          aim(glideView(flight.from, flight.to, step));
          if (step === 1) flight = null;
        }
        controls.enableDamping = !mode.reduced && !flight;
        controls.dampingFactor = orbitDamping(seconds);
        controls.update(seconds);
        controls.dampingFactor = orbitDamping();
        moving ||= playing || changed || !!flight || !!separation;
        changed = false;
        const submitted = frames.draw(() => {
          const coarse = adapt(now, moving);
          const ratio = coarse ? ratios.coarse : moving ? ratios.moving : ratios.still;
          if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
          renderer.shadowMap.needsUpdate = dirtyShadow || playing;
          renderer.render(scene, camera);
          dirtyShadow = false;
        });
        if (!submitted) {
          adapt(now, moving, true);
          wake();
          return;
        }
        if (!painted) { painted = true; events.onPaint(); }
        mark();
        if (moving) wake();
        else time = 0;
      } catch { lost(); }
    }
    function lost() {
      if (!disposed) {
        dispose();
        events.onLost();
      }
    }
    function orbitChanged() { changed = true; wake(); }
    function interrupt() { flight = null; }
    controls.addEventListener('change', orbitChanged);
    controls.addEventListener('start', interrupt);
    teardown.push(() => {
      controls.removeEventListener('start', interrupt);
      controls.removeEventListener('change', orbitChanged);
    });

    let tap: { x: number; y: number; id: number } | null = null;
    const ray = new T.Raycaster();
    canvas.addEventListener('pointerdown', event => {
      tap = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
    }, { signal });
    canvas.addEventListener('pointermove', event => {
      if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 6) tap = null;
    }, { signal });
    canvas.addEventListener('pointercancel', () => { tap = null; }, { signal });
    canvas.addEventListener('pointerup', event => {
      const start = tap; tap = null;
      if (!start || mode.isolate || event.pointerId !== start.id || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new T.Vector2(2 * (event.clientX - box.left) / box.width - 1, 1 - 2 * (event.clientY - box.top) / box.height), camera);
      const hits = ray.intersectObject(solid.model);
      const hit = hits.find(item => item.object instanceof T.Mesh && !item.object.material.transparent) ?? hits[0];
      pick = hit && hit.object instanceof T.Mesh ? {
        mesh: hit.object, id: hit.object.userData.piece, local: hit.object.worldToLocal(hit.point.clone()),
      } : null;
      events.onPick(pick?.id ?? null);
      wake();
    }, { signal });
    canvas.addEventListener('webglcontextlost', lost, { signal });
    document.addEventListener('visibilitychange', () => { time = 0; wake(); }, { signal });
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    teardown.push(() => resizeObserver.disconnect());
    if ('IntersectionObserver' in window) {
      const visibility = new IntersectionObserver(entries => {
        inView = entries[entries.length - 1].isIntersecting;
        time = 0;
        wake();
      });
      visibility.observe(canvas);
      teardown.push(() => visibility.disconnect());
    }
    resize();
    return {
      show,
      rotate(dx, dy) {
        const pose = currentPose(camera, controls.target);
        pose.orbit.theta += dx;
        pose.orbit.phi += dy;
        pose.orbit.makeSafe();
        fly(pose, 222);
      },
      zoom(factor) {
        const pose = currentPose(camera, controls.target);
        pose.orbit.radius = T.MathUtils.clamp(pose.orbit.radius * factor, controls.minDistance, controls.maxDistance);
        fly(pose, 204);
      },
      front() { fly(fit(new T.Vector3(0, 0, 1))); },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
