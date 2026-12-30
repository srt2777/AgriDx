import * as T from 'three';
import { finishT70Paint, partsFootprint } from '../../components/parts-tractor/studio-rendering';
import { T70_PART_SOURCES, terrainHeight } from './showroom-data';
import { finishSurface } from '../../lib/studio-finish';
import { viewerLighting } from '../../lib/viewer-lighting';
import type { FieldTractor } from './field-fleet';

const up = new T.Vector3(0, 1, 0);
const white = new T.Vector3(1, 1, 1);

/** Only match complete part identifiers. In particular part_1 is not part_10.
 * Gallery GLBs face +Z. Attach them under a common +X driving frame
 * without altering their coordinates, textures or assembly hierarchy. */
export function fieldTractor(source: T.Group, id: FieldTractor = 't70') {
  const t70 = id === 't70';
  const scene = source.clone(true);
  const model = new T.Group();
  if (!t70) scene.rotation.y = Math.PI / 2;
  model.add(scene);
  const lighting = viewerLighting();
  const parts = new Map<string, T.Object3D>();
  const surface = new Set<T.MeshStandardMaterial>();
  const copies = new Set<T.Material>();
  const snow = { value: 0 };
  const wet = { value: 0 };
  const roots = t70 ? Object.entries(T70_PART_SOURCES) : scene.children.map(node => [node.name, node.name]);
  for (const [key, name] of roots) {
    const node = scene.getObjectByName(key) ?? scene.getObjectByName(name);
    if (!node) continue;
    parts.set(key, node);
    node.traverse(child => {
      if (!(child instanceof T.Mesh)) return;
      const copy = (material: T.Material) => {
        const paint = material.clone();
        copies.add(paint);
        if (!(paint instanceof T.MeshStandardMaterial)) return paint;
        if (t70) {
          paint.vertexColors = false;
          finishT70Paint(paint, key);
          paint.onBeforeCompile = shader => lighting.bind(shader);
        } else {
          if (paint.name === 'glass') paint.opacity = .23;
          if (paint.name === 'paint') {
            paint.metalness = .23;
            paint.roughness = .21;
          }
          finishSurface(paint, lighting);
        }
        surface.add(paint);
        // Paint the accumulation onto exposed upper surfaces, following
        // their actual normals. Nothing floats above the roof or tyres.
        const exposed = /^(body_shell|roof_cap|sensor_|gps_|hood|cab|front|rear|frontHitch)/.test(key)
          && !paint.transparent && !['rubber', 'lug', 'sidewall', 'rim'].includes(paint.name);
        const finish = paint.onBeforeCompile;
        paint.onBeforeCompile = (shader, renderer) => {
          finish.call(paint, shader, renderer);
          shader.uniforms.fieldSnow = exposed ? snow : { value: 0 };
          shader.uniforms.fieldWet = wet;
          shader.vertexShader = 'varying float fieldTop;\n' + shader.vertexShader
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n fieldTop = normalize(mat3(modelMatrix) * objectNormal).y;');
          shader.fragmentShader = 'varying float fieldTop;\nuniform float fieldSnow;\nuniform float fieldWet;\n' + shader.fragmentShader
            .replace('#include <color_fragment>', `#include <color_fragment>
              float cap = fieldSnow * smoothstep(.47, .96, fieldTop);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.91, .949, 1.), cap);`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
              roughnessFactor = mix(max(.15, roughnessFactor * (1. - fieldWet * .34)), .86, cap);`)
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1. - cap;');
        };
        return paint;
      };
      child.material = Array.isArray(child.material) ? child.material.map(copy) : copy(child.material);
      child.castShadow = child.receiveShadow = !Array.isArray(child.material) && !child.material.transparent;
    });
  }
  if (!t70) {
    for (const key of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr', 'fender_l', 'fender_r']) {
      const node = scene.getObjectByName(key);
      if (!node) throw Error('Incomplete running gear');
      parts.set(key, node);
    }
  }
  // The exhibition track and collision envelope use one display length.
  // Uniform scale preserves the selected model's wheelbase-to-track ratio.
  const box = new T.Box3().setFromObject(model, true);
  const size = box.getSize(new T.Vector3());
  const scale = 2.8 / Math.max(size.x, size.y, size.z);
  model.scale.setScalar(scale);
  const centre = box.getCenter(new T.Vector3()).multiplyScalar(scale);
  model.position.set(-centre.x, -scale * box.min.y, -centre.z);
  model.updateMatrixWorld(true);
  const shadow = partsFootprint(model);
  const wheels: { front: boolean; pivot: T.Group; axle: T.Group; radius: number }[] = [];
  for (const key of ['fl', 'fr', 'rl', 'rr']) {
    const tyre = parts.get('wheel_' + key);
    if (!tyre) continue;
    const hub = parts.get('hub_' + key);
    const bounds = new T.Box3().setFromObject(tyre, true);
    const pivot = new T.Group();
    // Counterweights and projecting bolts are asymmetric. Locate the
    // axis at the centre of the tyre carcass, never the accessory bounds.
    const rubber = new T.Box3();
    if (!t70) tyre.traverse(node => {
      if (node instanceof T.Mesh && node.material.name === 'rubber') rubber.expandByObject(node, true);
    });
    const centre = (rubber.isEmpty() ? bounds : rubber).getCenter(new T.Vector3());
    const radius = centre.y - bounds.min.y;
    pivot.position.copy(model.worldToLocal(centre));
    model.add(pivot);
    const axle = new T.Group();
    pivot.add(axle);
    axle.attach(tyre);
    if (hub) axle.attach(hub);
    const front = key[0] === 'f';
    const guard = front && parts.get('fender_' + key[1]);
    if (guard) pivot.attach(guard);
    wheels.push({ front, pivot, axle, radius });
  }
  model.updateMatrixWorld(true);
  const offsets = wheels.map(({ pivot }) => {
    const axis = pivot.getWorldPosition(new T.Vector3());
    return [axis.z, -axis.x] as const;
  });
  const span = offsets[2][1] - offsets[0][1];
  const geometry = { offsets, span };
  let previousDistance = 0;
  let side = 1;
  // Coordinates are local to the chassis. Pick the visible hub, including
  // steering angle. Use a dead band on the centre line to avoid flicker.
  function alignLabel(part: string, eye: T.Vector3, anchor: T.Group) {
    if (t70) return;
    if (Math.abs(eye.z) > .04) side = Math.sign(eye.z);
    const faceOn = Math.abs(eye.z) < .52 * Math.abs(eye.x);
    const low = eye.y < Math.abs(eye.x) * .65;
    const rearView = faceOn && low && eye.x < 0;
    if (part === 'hood') anchor.visible = !rearView;
    if (part !== 'front' && part !== 'rear') return;
    const front = part === 'front';
    anchor.visible = front ? !rearView : !(faceOn && low && eye.x > 0);
    const index = (front ? 0 : 2) + (side > 0 ? 1 : 0);
    const { pivot, radius } = wheels[index];
    const offset = side * radius * (front ? .3 : .29);
    anchor.position.copy(pivot.position).multiplyScalar(scale).add(model.position);
    anchor.position.z += Math.cos(pivot.rotation.y) * offset;
    anchor.position.x += Math.sin(pivot.rotation.y) * offset;
  }
  // The contact map is local to the chassis. Bend its receiver onto the same
  // field heights as the tyre treads, including the edge of the dirt track.
  const floor = shadow.floor;
  floor.material.opacity = .9;
  const plane = new T.PlaneGeometry(5, 5, 12, 12);
  floor.geometry.dispose();
  floor.geometry = plane;
  const attr = plane.getAttribute('position');
  const matrix = new T.Matrix4(), quaternion = new T.Quaternion(), point = new T.Vector3();
  const location = new T.Vector3(Infinity, 0, 0);
  let previousYaw = NaN;
  function placeShadow(x: number, z: number, yaw: number) {
    if (Math.abs(x - location.x) + Math.abs(z - location.z) < .01 && Math.abs(yaw - previousYaw) < .002) return;
    previousYaw = yaw;
    location.set(x, 0, z);
    matrix.compose(location, quaternion.setFromAxisAngle(up, yaw), white);
    floor.position.copy(location);
    floor.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    for (let i = 0; i < attr.count; i++) {
      point.set(attr.getX(i), 0, -attr.getY(i)).multiplyScalar(floor.scale.x).applyMatrix4(matrix);
      attr.setZ(i, (terrainHeight(point.x, point.z) + .032) / floor.scale.x);
    }
    attr.needsUpdate = true;
  }
  return {
    model, parts, surface, floor, snow, wet, wheels, geometry, placeShadow, alignLabel,
    roll(distance: number, steering: number) {
      const travel = distance - previousDistance;
      previousDistance = distance;
      const tangent = Math.tan(steering);
      // For the wheeled exhibits each wheel follows its own arc. The two
      // front guards pivot with the steering knuckles but never spin.
      for (let i = 0; i < wheels.length; i++) {
        const { pivot, front, radius, axle } = wheels[i];
        const ratio = 1 - offsets[i][0] * tangent / span;
        if (front) pivot.rotation.y = t70 ? -steering : -Math.atan2(tangent, ratio);
        axle.rotation.z -= travel * (t70 ? 1 : front ? Math.hypot(ratio, tangent) : ratio) / radius;
      }
    },
    dispose() {
      lighting.dispose();
      shadow.dispose();
      for (const material of copies) material.dispose();
    },
  };
}

/** A fixed vertical field of view calls for extra distance on tall screens. */
export function fieldDistance(width: number, height: number) {
  const aspect = width / Math.max(1, height);
  return 5.65 / T.MathUtils.clamp(aspect * .87, .21, 1);
}

export function slewCamera(eye: T.Vector3, goal: T.Vector3, centre: T.Vector3, fraction: number) {
  const a = new T.Spherical().setFromVector3(eye.sub(centre));
  const b = new T.Spherical().setFromVector3(goal.clone().sub(centre));
  const d = b.theta - a.theta;
  a.theta += fraction * Math.atan2(Math.sin(d), Math.cos(d));
  a.radius = T.MathUtils.lerp(a.radius, b.radius, fraction);
  a.phi = T.MathUtils.lerp(a.phi, b.phi, fraction);
  return eye.setFromSpherical(a).add(centre);
}
