import { MathUtils, Spherical, Vector3 } from 'three';
import type { CameraView, DeviceId } from './inspection';

/** Directions from the machine towards the camera in the exported glTF frame. */
export function cameraDirection(view: CameraView, id: DeviceId) {
  const angle = id === 'b3' ? [.68, .75, -1.29] : id === 'd1' ? [.61, .87, 1.35] : [1.1, .485, 1.12];
  const xyz = { front: [0, .045, 1], side: [1, .045, 0], rear: [0, .045, -1],
    top: [0, 1, .003], angle }[view];
  return new Vector3(...xyz).normalize();
}
export interface VertexGroup {
  xyz: Float32Array;
  shift: Vector3;
}
export interface CameraPose {
  target: Vector3;
  orbit: Spherical;
}

/** Fit the actual vertices, including their depth. A generic bounding
 * sphere makes a wide planter tiny on a vertical phone and can cut off a
 * reel at an oblique view. Each side of the frustum constrains the camera
 * distance and the shift of its centre along the two perpendicular axes. */
export function fitPerspective(groups: VertexGroup[], direction: Vector3, aspect: number, fov: number, margin = .86): CameraPose {
  const z = direction.clone().normalize();
  const x = new Vector3(z.z, 0, -z.x).normalize();
  const y = new Vector3().crossVectors(z, x);
  const ty = Math.tan(MathUtils.degToRad(fov) / 2) * margin;
  const tx = ty * aspect;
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

export function glideView(from: CameraPose, to: CameraPose, fraction: number): CameraPose {
  const t = MathUtils.smootherstep(fraction, 0, 1);
  const delta = to.orbit.theta - from.orbit.theta;
  const theta = from.orbit.theta + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
  const phi = MathUtils.lerp(from.orbit.phi, to.orbit.phi, t);
  const radius = MathUtils.lerp(from.orbit.radius, to.orbit.radius, t);
  return { target: from.target.clone().lerp(to.target, t), orbit: new Spherical(radius, phi, theta) };
}
