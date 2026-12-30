import { MathUtils, Spherical, Vector3 } from 'three';
import type { CameraView, DeviceId } from './inspection';
import type { CameraPose } from '../../lib/glide-view';
export { glideView, type CameraPose } from '../../lib/glide-view';

/** Directions from the machine towards the camera in the exported glTF frame. */
export function cameraDirection(view: CameraView, id: DeviceId) {
  const angle = ({
    b1: [1.05, .69, 1.3], b3: [.697, .70, -1.29], c2: [.89, .445, 1.28],
    d1: [.406, 1.352, 1.31], d2: [.61, .52, 1.59], d3: [1.1, .49, 1.23],
  } as Partial<Record<DeviceId, number[]>>)[id] ?? [1.16, .281, 1.34];
  const xyz = { front: [0, .045, 1], side: [1, .045, 0], rear: [0, .045, -1],
    top: [0, 1, .003], angle }[view];
  return new Vector3(...xyz).normalize();
}
export interface VertexGroup {
  xyz: Float32Array;
  shift: Vector3;
}

/** In the opening view of a long repeated assembly, fit the central stations.
 * Both implements are centred on X=0 in the source model. This window affects
 * the camera only. All vertices remain available to orbit, pick and measure. */
export function detailVertices(id: DeviceId, part: string, view: CameraView, xyz: Float32Array, scale: number) {
  const halfWidth = id === 'c2' && part === 'knife' && view === 'angle' ? .36 :
    id === 'b1' && part === 'meter' && view === 'rear' ? .3 : 0;
  if (!halfWidth) return xyz;
  const band = new Float32Array(xyz.length);
  const limit = halfWidth * scale;
  let n = 0;
  for (let i = 0; i < xyz.length; i += 3) {
    if (Math.abs(xyz[i]) > limit) continue;
    band[n++] = xyz[i];
    band[n++] = xyz[i + 1];
    band[n++] = xyz[i + 2];
  }
  return n ? band.subarray(0, n) : xyz;
}

/** On a compact stage the zoom controls cover much of the lower edge.
 * Only inset the vertical limits so long implements still fill the width. */
export function verticalLimit(height: number, margin: number) {
  return Math.min(margin, Math.max(.6, 1 - 126 / height));
}

/** Keep a manually chosen angle and zoom on a canvas resize. The tangent
 * of half the viewing angle on the shorter side scales with min(aspect,1).
 * Clone both vectors so repeated resizes cannot mutate a pending flight. */
export function resizeOrbit(pose: CameraPose, previous: number, next: number): CameraPose {
  const orbit = pose.orbit.clone();
  orbit.radius *= Math.min(previous, 1) / Math.min(next, 1);
  return { orbit, target: pose.target.clone() };
}

/** Fit the actual vertices, including their depth. A generic bounding
 * sphere makes a wide planter tiny on a vertical phone and can cut off a
 * reel at an oblique view. Each side of the frustum constrains the camera
 * distance and the shift of its centre along the two perpendicular axes. */
export function fitPerspective(groups: VertexGroup[], direction: Vector3, aspect: number, fov: number, margin = .86, vertical = margin): CameraPose {
  const z = direction.clone().normalize();
  const x = new Vector3(z.z, 0, -z.x).normalize();
  const y = new Vector3().crossVectors(z, x);
  const tangent = Math.tan(MathUtils.degToRad(fov) / 2);
  const ty = tangent * vertical;
  const tx = tangent * margin * aspect;
  let left = -Infinity, right = -Infinity, top = -Infinity, bottom = -Infinity;
  let nearest = -Infinity, farthest = Infinity;
  for (const { xyz, shift } of groups) {
    for (let i = 0; i < xyz.length; i += 3) {
      const a = xyz[i] + shift.x, b = xyz[i + 1] + shift.y, c = xyz[i + 2] + shift.z;
      const horizontal = (x.x * a + x.z * c) / tx;
      const vertical = (y.x * a + y.y * b + y.z * c) / ty;
      const depth = z.x * a + z.y * b + z.z * c;
      left = Math.max(left, depth - horizontal);
      right = Math.max(right, depth + horizontal);
      bottom = Math.max(bottom, depth - vertical);
      top = Math.max(top, depth + vertical);
      nearest = Math.max(nearest, depth);
      farthest = Math.min(farthest, depth);
    }
  }
  const center = (nearest + farthest) / 2;
  const distance = Math.max((left + right) / 2, (top + bottom) / 2, nearest + .05) - center;
  const target = x.multiplyScalar((right - left) * tx / 2)
    .addScaledVector(y, (top - bottom) * ty / 2).addScaledVector(z, center);
  return { target, orbit: new Spherical().setFromVector3(z.multiplyScalar(distance)) };
}
