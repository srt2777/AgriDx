import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, type Intersection, PerspectiveCamera,
  Points, Raycaster, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { pointIdAt, pointIndexOf, type PointColumns } from '@/features/knowledge/point-index';
import { createCanvasPointPainter } from './knowledge-point-cloud-canvas';

const vertexShader = /* glsl */ `
  attribute vec3 tint;
  uniform float time;
  uniform float size;
  uniform vec3 selectedPosition;
  varying vec3 light;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.);
    float radius = length(position);
    float wave = pow(.5 + .5 * cos(radius * 12. - time * 2.4), 12.);
    float glint = pow(.5 + .5 * sin(dot(position, vec3(43., 69., 31.)) + time), 10.);
    float selected = step(distance(position, selectedPosition), .000001);
    light = mix(tint * (.30 + .44 * wave + .26 * glint), vec3(1., .96, .86), selected);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(size * 3.1 / -view.z * (1. + wave * .3), 1., size * 2.) + selected * size * 2.;
  }
`;
const fragmentShader = /* glsl */ `
  varying vec3 light;
  void main() {
    float radius = length(2. * gl_PointCoord - 1.);
    float glow = exp(-6. * radius * radius) * (1. - smoothstep(.68, 1., radius));
    gl_FragColor = vec4(light, glow);
  }
`;

function hash(value: string, result = 2166136261) {
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return result >>> 0;
}

export function createKnowledgePointCloud(canvas: HTMLCanvasElement, groups: readonly PointColumns[], animate: () => boolean, mode: 'gpu' | 'canvas') {
  const renderer = mode === 'gpu' ? new WebGLRenderer({
    canvas, alpha: true, antialias: false, failIfMajorPerformanceCaveat: true,
  }) : undefined;
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, .1, 30);
  camera.position.z = 3.1;
  const count = groups.reduce((n, group) => n + group.ids.length, 0);
  const position = new Float32Array(count * 3);
  const tints = new Uint8Array(count * 3);
  const color = new Color();
  let index = 0;
  for (const group of groups) {
    const cluster = hash(`${group.collection}/${group.label}`) / 2 ** 32;
    color.setHSL(group.collection === 'archive' ? .075 + .075 * cluster : .35 + .10 * cluster, .82, .66);
    const red = Math.round(color.r * 255), green = Math.round(color.g * 255), blue = Math.round(color.b * 255);
    for (const id of group.ids) {
      const seed = hash(id);
      const polar = 2 * (hash(':polar', seed) / 2 ** 32) - 1;
      const phase = 2 * Math.PI * (cluster + .48 * (hash(':angle', seed) / 2 ** 32 - .5));
      const radius = .17 + .94 * Math.sqrt(hash(':radius', seed) / 2 ** 32);
      const equator = Math.sqrt(1 - polar * polar);
      position[index] = Math.cos(phase) * equator * radius * 1.21;
      position[index + 1] = polar * radius * .88;
      position[index + 2] = Math.sin(phase) * equator * radius;
      tints[index] = red;
      tints[index + 1] = green;
      tints[index + 2] = blue;
      index += 3;
    }
  }
  // In dense software-rendered clouds each unselected point paints one pixel.
  const painter = renderer ? undefined : createCanvasPointPainter(canvas, position, tints, count > 240_000 ? 0 : 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('tint', new BufferAttribute(tints, 3, true));
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, size: { value: 1 }, selectedPosition: { value: new Vector3(10, 10, 10) } },
  });
  const points = new Points(geometry, material);
  points.rotation.set(.12, .3, -.17);
  scene.add(points);
  const ray = new Raycaster();
  const pointer = new Vector2();
  let frame = 0;
  let previous = 0;
  let elapsed = 0;
  let lastPaint = -Infinity;
  let dirty = true;
  let selectedIndex = -1;
  let inView = true;
  const draw = (now: number) => {
    const dt = Math.min((now - previous) / 1000, .036);
    previous = now;
    const moving = animate() && inView && !document.hidden;
    if (moving) {
      elapsed += dt;
      points.rotation.y += dt * .12;
      material.uniforms.time.value = elapsed;
    }
    if (renderer) renderer.render(scene, camera);
    else if (dirty || now - lastPaint >= 50) {
      painter?.paint(camera, points, elapsed, selectedIndex);
      lastPaint = now;
      dirty = false;
    }
    frame = moving ? requestAnimationFrame(draw) : 0;
  };
  const wake = () => {
    dirty = true;
    if (frame) return;
    previous = performance.now();
    frame = requestAnimationFrame(draw);
  };
  const resize = new ResizeObserver(([event]) => {
    const { width, height } = event.contentRect;
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio, 1.75);
    renderer?.setPixelRatio(dpr);
    renderer?.setSize(width, height, false);
    painter?.resize(width, height, dpr);
    material.uniforms.size.value = Math.max(1.2, Math.min(3.6, width / 140)) * dpr;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    wake();
  });
  resize.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) wake();
  });
  visibility.observe(canvas);
  document.addEventListener('visibilitychange', wake);
  wake();
  return {
    wake,
    highlight(id: string) {
      selectedIndex = id ? pointIndexOf(groups, id) : -1;
      const index = selectedIndex * 3;
      const selected = material.uniforms.selectedPosition.value;
      if (index >= 0) selected.fromArray(position, index);
      else selected.set(10, 10, 10);
      wake();
    },
    rotate(dx: number, dy: number) {
      points.rotation.y += dx;
      points.rotation.x = Math.max(-1.4, Math.min(1.4, points.rotation.x + dy));
      wake();
    },
    zoom(factor: number) {
      camera.position.z = Math.max(1.25, Math.min(8, camera.position.z * factor));
      wake();
    },
    pick(clientX: number, clientY: number) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height);
      camera.updateMatrixWorld();
      points.updateMatrixWorld();
      ray.setFromCamera(pointer, camera);
      ray.params.Points = { threshold: camera.position.z / rect.height * 3.2 };
      // Choose the particle closest to the pointer; depth resolves coincident hits.
      const hit = ray.intersectObject(points).reduce<Intersection | undefined>(
        (best, next) => !best || next.distanceToRay! < best.distanceToRay! ? next : best, undefined);
      return hit?.index === undefined ? undefined : pointIdAt(groups, hit.index);
    },
    dispose() {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', wake);
      resize.disconnect();
      visibility.disconnect();
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
    },
  };
}
