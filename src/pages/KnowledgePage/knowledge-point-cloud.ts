import {
  BufferAttribute, BufferGeometry, Matrix4, PerspectiveCamera,
  Points, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import type { PointColumns } from '../../features/knowledge/point-index';
import { createCanvasPointPainter } from './knowledge-point-cloud-canvas';
import { cloudHits, cloudSpace } from './cloud-space';
import { focusRadius, observeCloudSize, projectFocus } from './cloud-lens';
import { createCloudGlide, selectedView, viewProgress } from './cloud-motion';
import type { Focus } from './hand-focus';

const vertexShader = /* glsl */ `
  attribute vec3 tint;
  attribute vec2 phaseSteps;
  uniform float time;
  uniform float size;
  uniform float intensity;
  uniform vec2 screenSize;
  uniform vec3 lens;
  uniform float lensRadius;
  uniform vec3 selectedPosition;
  varying vec3 light;
  varying float brightness;
  varying float flare;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.);
    vec4 clip = projectionMatrix * view;
    vec2 pixel = (clip.xy / clip.w * .5 + .5) * screenSize;
    vec2 delta = pixel - lens.xy;
    float r = min(1., length(delta) / lensRadius);
    float scale = lens.z / (1. + (lens.z - 1.) * r);
    float detail = (scale - 1.) / max(1., lens.z - 1.);
    // The illuminated band follows the projected lens, never the source
    // coordinates. Opening the hand sweeps it out over the existing points.
    float edge = .39 + min(.46, .085 * (lens.z - 1.));
    float rim = max(0., 1. - abs(r * scale - edge) * 11.) * min(1., lens.z - 1.);
    clip.xy += 2. * delta * (scale - 1.) / screenSize * clip.w;
    gl_Position = clip;

    vec2 phase = phaseSteps * (3.141592653589793 / 128.);
    float wave = pow(.5 + .5 * cos(phase.x - time * 1.48), 7.);
    float glint = pow(.5 + .5 * sin(phase.y + time * 1.3), 14.);
    float selected = step(distance(position, selectedPosition), .000001);
    float depth = clamp(3.1 / max(.1, -view.z), .54, 1.56);
    float sweep = rim * rim * (.45 + .55 * wave);
    float power = .86 + .29 * wave + .28 * glint + .19 * detail + .38 * sweep;
    flare = max(selected, smoothstep(.93, 1., glint) * smoothstep(.92, 1., wave));
    brightness = min(1., (.32 + .35 * wave + .22 * glint) * depth * intensity +
      .34 * detail + selected + .52 * flare + .47 * sweep);
    light = mix(tint * power + vec3(.38, .21, .1) * sweep, vec3(1., .97, .86), selected);
    gl_PointSize = clamp(size * depth * (1. + .32 * wave + .24 * glint + .45 * detail + .38 * sweep),
      1.1, size * 3.) + flare * size * 1.65 + selected * size * 3.;
  }
`;
const fragmentShader = /* glsl */ `
  varying vec3 light;
  varying float brightness;
  varying float flare;
  void main() {
    vec2 d = 2. * gl_PointCoord - 1.;
    float r = dot(d, d);
    float core = exp(-(9. + flare * 12.) * r);
    float glow = (.7 * core + .3 * exp(-3. * r)) * (1. - smoothstep(.6, 1., r));
    // Diffraction spikes share the selected / glint sprite and draw call.
    float rays = max(0., 1. - 9. * min(abs(d.x), abs(d.y))) * max(0., 1. - r);
    glow = max(glow, rays * rays * flare * .64);
    gl_FragColor = vec4(light + .5 * flare * core, glow * brightness);
  }
`;

export interface CloudPose { x: number; y: number; zoom: number; time: number; drift: number }

export function createKnowledgePointCloud(canvas: HTMLCanvasElement, groups: readonly PointColumns[], animate: () => boolean, mode: 'gpu' | 'canvas',
  preferCanvas?: () => void, labels?: HTMLElement | null, layout = cloudSpace(groups, groups.every(g => g.collection === 'learning'))) {
  // A transparent particle field has no occluding surfaces. Allocate only
  // the colour buffer and only on this canvas. A failed context switches
  // directly to the 2D path, without constructing a partially bound renderer.
  const context = mode === 'gpu' ? canvas.getContext('webgl2', {
    alpha: true, depth: false, stencil: false, antialias: false, failIfMajorPerformanceCaveat: true,
  }) : null;
  if (mode === 'gpu' && !context) throw new Error('WebGL 2 unavailable');
  const renderer = context ? new WebGLRenderer({ canvas, context, alpha: true, depth: false }) : undefined;
  // Present at most one render ahead. On a busy GPU a second draw call
  // can stall the video callback for many frames. Poll without blocking,
  // retain the newest pose, and let slow software drivers use the CPU path.
  const gl = renderer?.getContext() as WebGL2RenderingContext | undefined;
  let fence: WebGLSync | null = null;
  let fenceAt = 0, slowFrames = 0;
  let presented = false;
  function markPresented() {
    if (presented) return;
    presented = true;
    canvas.setAttribute('data-painted', '');
  }
  function ready(now: number) {
    if (!gl || !fence) return true;
    const state = gl.clientWaitSync(fence, 0, 0);
    const latency = now - fenceAt;
    if (state === gl.TIMEOUT_EXPIRED && latency < (controlled ? 170 : 650)) return false;
    if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) markPresented();
    gl.deleteSync(fence);
    fence = null;
    // A long pause or hidden tab is not evidence that the GPU is slow.
    // A timed-out draw is still queued. Switch once without submitting
    // another full point set to a GPU that has not finished the first one.
    if (state === gl.TIMEOUT_EXPIRED || state === gl.WAIT_FAILED) slowFrames = 3;
    else if (latency < 1200) {
      if (controlled && latency >= 170) slowFrames = 3;
      else slowFrames = latency > 100 ? slowFrames + 1 : 0;
    }
    return true;
  }
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, .1, 30);
  const { position, tints, phases, count, anchors } = layout;
  const markers = Array.from(labels?.querySelectorAll('button') ?? [], button => {
    const slot = anchors.get(groups[Number(button.dataset.group)]);
    return { button, slot, x: 0, y: 0 };
  });
  const pin = labels?.querySelector<HTMLElement>('.cloud-pin');
  const painter = renderer ? undefined : createCanvasPointPainter(canvas, position, tints, count > 80_000 ? 0 : 1, phases);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('tint', new BufferAttribute(tints, 3, true));
  geometry.setAttribute('phaseSteps', new BufferAttribute(phases, 2));
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: false,
    uniforms: {
      time: { value: 0 }, size: { value: 1 }, intensity: { value: 1 },
      screenSize: { value: new Vector2(1, 1) }, lens: { value: new Vector3(0, 0, 1) },
      lensRadius: { value: 1 }, selectedPosition: { value: new Vector3(10, 10, 10) },
    },
  });
  const points = new Points(geometry, material);
  scene.add(points);
  const projection = new Matrix4();
  let frame = 0, previous = 0, elapsed = 0;
  let lastPaint = -Infinity;
  let dirty = true, inView = true, disposed = false;
  let selectedIndex = -1, zoom = 1;
  type Flight = { start: number; x: number; y: number; zoom: number; dx: number; dy: number; dz: number };
  let flight: Flight | undefined;
  let resumeAt = 0;
  let width = 1, height = 1;
  let focus: Focus | undefined;
  let controlled = false;
  let lastInput = -Infinity;
  const glide = createCloudGlide();
  let drift = 0;
  function depthPose() {
    // Use one model transform for projection, drawing, labels and picking.
    // No synthetic particles or per-frame position buffer uploads.
    points.rotation.z = .042 * Math.sin(drift * .43);
    points.scale.setScalar(1 + .022 * Math.sin(drift * .82));
  }
  function turn(dx: number, dy: number) {
    points.rotation.y += dx;
    points.rotation.x = Math.max(-1.54, Math.min(1.54, points.rotation.x + dy));
  }
  function setDistance() {
    const span = groups.length === 1 ? 4.3 : 6.75;
    camera.position.z = Math.max(1.9, Math.min(12, zoom * Math.max(4.18, span / camera.aspect)));
  }
  function locate() {
    if (selectedIndex < 0 || controlled || focus) return;
    glide.clear();
    const { x, y, radius } = selectedView(new Vector3().fromArray(position, selectedIndex * 3), points.rotation);
    const span = groups.length === 1 ? 4.3 : 6.75;
    const distance = Math.max(4.18, span / camera.aspect);
    // Do not put the selected point behind the near plane, including
    // when focusing a small satellite group at the edge of the map.
    const target = Math.max(.53, Math.min(1, Math.max(3.1, radius * points.scale.x + 1.4) / distance));
    const start = performance.now();
    flight = { start, x: points.rotation.x, y: points.rotation.y, zoom,
      dx: x - points.rotation.x, dy: y - points.rotation.y, dz: target - zoom };
    lastInput = start;
    resumeAt = start + 4200;
    wake();
  }
  function reset() {
    flight = undefined;
    resumeAt = 0;
    glide.clear();
    drift = 0;
    depthPose();
    zoom = 1;
    setDistance();
    points.rotation.set(.06, -.04, 0);
    points.position.y = 0;
    wake();
  }
  // Project a handful of group anchors with the same camera as the IDs.
  // Never measure the DOM or update React state in the animation loop.
  const projected = new Vector3();
  function labelGroups() {
    // A drag suspends automatic rotation only. The button, leader and dot
    // all belong to this paint, including while the pointer is captured.
    let pinX = -Infinity, pinY = -Infinity;
    if (pin) {
      let visible = selectedIndex >= 0;
      if (visible) {
        projected.fromArray(position, selectedIndex * 3).applyMatrix4(points.matrixWorld).project(camera);
        const screen = projectFocus({ x: (1 + projected.x) * width / 2, y: (1 - projected.y) * height / 2 },
          width, height, focus);
        visible = projected.z > -1 && projected.z < 1 && screen.x >= 0 && screen.y >= 0 &&
          screen.x <= width && screen.y <= height;
        if (visible) {
          pinX = screen.x;
          pinY = screen.y;
          pin.style.transform = 'translate(' + pinX.toFixed(2) + 'px,' + pinY.toFixed(2) + 'px) translate(-50%, -50%)';
        }
      }
      if (pin.hidden === visible) pin.hidden = !visible;
    }
    if (!markers.length) return;
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const { button, slot } = marker;
      if (!slot) { button.hidden = true; continue; }
      projected.set(slot[0], slot[1], slot[2]).applyMatrix4(points.matrixWorld).project(camera);
      const { x, y } = projectFocus({
        x: (1 + projected.x) * width / 2, y: (1 - projected.y) * height / 2,
      }, width, height, focus);
      const compact = width < 620;
      const half = compact ? 43 : 75;
      let hide = x < half || x > width - half || y < 58 || y > height - 55 ||
        projected.z > 1 || projected.z < -1 || (compact && i > 2) ||
        (Math.abs(x - pinX) < half + 16 && Math.abs(y + 18 - pinY) < 48);
      for (let j = 0; j < i && !hide; j++) {
        const other = markers[j];
        if (!other.button.hidden && Math.abs(x - other.x) < 2 * half && Math.abs(y - other.y) < 60) hide = true;
      }
      if (button.hidden !== hide) button.hidden = hide;
      if (!hide && (Math.abs(x - marker.x) > .25 || Math.abs(y - marker.y) > .25)) {
        marker.x = x;
        marker.y = y;
        button.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px) translate(-50%, 21px)';
      }
    }
  }
  function draw(now: number) {
    frame = 0;
    if (disposed || !inView || document.hidden) return;
    if (!ready(now)) {
      frame = requestAnimationFrame(draw);
      return;
    }
    if (preferCanvas && slowFrames >= (controlled ? 2 : 3)) {
      preferCanvas();
      return;
    }
    const dt = Math.max(0, Math.min((now - previous) / 1000, .06));
    previous = now;
    // A software redraw projects every point on the main thread. During
    // control, spend that budget on actual input and camera frames instead
    // of polling for glints. Lens/rotation changes still wake the renderer.
    const play = animate();
    if (!play) glide.clear();
    if (flight) {
      const t = play ? viewProgress(now - flight.start) : 1;
      points.rotation.x = flight.x + t * flight.dx;
      points.rotation.y = flight.y + t * flight.dy;
      zoom = flight.zoom + t * flight.dz;
      setDistance();
      if (t === 1) flight = undefined;
      dirty = true;
    }
    const coast = glide.advance(now);
    if (coast) {
      turn(coast.x, coast.y);
      dirty = true;
    }
    const moving = play && (!painter || !controlled);
    if (moving) {
      elapsed += dt;
      // GPU glints remain live while aiming. No particle can slide out from
      // under a stationary finger, even if the camera temporarily loses it.
      if (!controlled && !focus && !flight && now >= resumeAt && now - lastInput > 900) {
        const easeIn = Math.min(1, (now - lastInput - 900) / 800);
        // Bounded parallax gives a sense of depth without hiding whole groups.
        drift += dt * easeIn;
        depthPose();
        turn(dt * easeIn * .094 * Math.cos(drift * .34), dt * easeIn * .046 * Math.cos(drift * .49));
      }
      material.uniforms.time.value = elapsed;
    }
    if (dirty || moving && now - lastPaint >= (renderer ? 1000 / 36 : 48)) {
      if (renderer && gl) {
        renderer.render(scene, camera);
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        fenceAt = now;
        if (!fence) markPresented();
      } else {
        painter?.paint(camera, points, elapsed, selectedIndex, focus);
        markPresented();
      }
      labelGroups();
      lastPaint = now;
      dirty = false;
    }
    // Finish timing an outstanding draw even when animation is paused.
    // An idle pause between user inputs must never count as a slow frame.
    if (moving || fence || flight || glide.pending()) frame = requestAnimationFrame(draw);
  }
  function wake() {
    dirty = true;
    if (frame || disposed || !inView || document.hidden) return;
    previous = performance.now();
    frame = requestAnimationFrame(draw);
  }
  function setLens() {
    const uniforms = material.uniforms;
    uniforms.lens.value.set((focus?.x ?? .5) * width, (1 - (focus?.y ?? .5)) * height, focus?.zoom ?? 1);
    uniforms.lensRadius.value = focusRadius(width, height);
  }
  const stopResize = observeCloudSize(canvas, (nextWidth, nextHeight) => {
    width = nextWidth;
    height = nextHeight;
    // Bound the backing store on high-DPI desktop screens without
    // reducing the number of entries or changing pointer coordinates.
    const cap = Math.sqrt((renderer ? 1_800_000 : 1_200_000) / (width * height));
    const dpr = Math.min(devicePixelRatio, renderer ? 1.5 : 1.35, cap);
    renderer?.setPixelRatio(dpr);
    renderer?.setSize(width, height, false);
    painter?.resize(width, height, dpr);
    const density = Math.max(.24, Math.min(1.3, width * height / Math.max(count * 3, 1)));
    material.uniforms.size.value = Math.max(2.95, Math.min(3.75, width / 260)) * dpr * Math.pow(density, .14);
    material.uniforms.intensity.value = Math.pow(density, .14);
    material.uniforms.screenSize.value.set(width, height);
    camera.aspect = width / height;
    setDistance();
    camera.updateProjectionMatrix();
    setLens();
    wake();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) wake();
  });
  visibility.observe(canvas);
  document.addEventListener('visibilitychange', wake);
  reset();
  function hits(x: number, y: number, limit: number, tolerance: number) {
    camera.updateMatrixWorld();
    points.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(points.matrixWorld);
    return cloudHits(groups, position, projection.elements, width, height, { x, y }, focus, limit, tolerance);
  }
  return {
    wake, reset, locate,
    pose(): CloudPose {
      return { x: points.rotation.x, y: points.rotation.y, zoom, time: elapsed, drift };
    },
    restore(pose: CloudPose) {
      points.rotation.x = pose.x;
      points.rotation.y = pose.y;
      zoom = pose.zoom;
      drift = pose.drift;
      depthPose();
      elapsed = material.uniforms.time.value = pose.time;
      setDistance();
      wake();
    },
    control(active: boolean) {
      const resume = painter && controlled && !active;
      if (active) { flight = undefined; resumeAt = 0; glide.clear(); }
      controlled = active;
      lastInput = performance.now();
      if (resume && animate()) wake();
    },
    focus(value?: Focus) {
      if (value) flight = undefined;
      if (!value || value.zoom > 1) glide.clear();
      if (value?.x === focus?.x && value?.y === focus?.y && value?.zoom === focus?.zoom) return;
      const rescale = (focus?.zoom ?? 1) !== 1 || (value?.zoom ?? 1) !== 1;
      focus = value;
      if (!rescale) return; // Only the HTML reticle moves at 1×.
      setLens();
      wake();
    },
    nearby() {
      if (!focus) return [];
      const limit = focus.zoom >= 4 ? 3 : focus.zoom >= 2 ? 2 : 1;
      return hits(focus.x * width, focus.y * height, limit, Math.min(66, 28 + focus.zoom * 6));
    },
    highlight(index: number) {
      flight = undefined;
      selectedIndex = Number.isInteger(index) && index >= 0 && index < count ? index : -1;
      const selected = material.uniforms.selectedPosition.value;
      if (selectedIndex >= 0) selected.fromArray(position, selectedIndex * 3);
      else selected.set(10, 10, 10);
      wake();
    },
    rotate(dx: number, dy: number) {
      flight = undefined;
      resumeAt = 0;
      turn(dx, dy);
      lastInput = performance.now();
      if (animate()) glide.push(dx, dy, lastInput);
      wake();
    },
    zoom(factor: number) {
      flight = undefined;
      glide.clear();
      zoom = Math.max(.5, Math.min(2.6, zoom * factor));
      setDistance();
      wake();
    },
    pick(clientX: number, clientY: number) {
      flight = undefined;
      glide.clear();
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      return hits((clientX - rect.left) * width / rect.width, (clientY - rect.top) * height / rect.height, 1, 8)[0]?.id;
    },
    dispose() {
      canvas.removeAttribute('data-painted');
      disposed = true;
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', wake);
      stopResize();
      visibility.disconnect();
      geometry.dispose();
      material.dispose();
      if (fence && gl) gl.deleteSync(fence);
      renderer?.dispose();
      // A filter may reuse this exact node. Release the backing store and
      // the WebGL context only once React has actually removed the canvas.
      if (!canvas.isConnected) {
        renderer?.forceContextLoss();
        canvas.width = canvas.height = 1;
      }
    },
  };
}
