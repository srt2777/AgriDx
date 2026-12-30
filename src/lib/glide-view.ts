import { MathUtils, Spherical, type Vector3 } from 'three';

export interface CameraPose {
  target: Vector3;
  orbit: Spherical;
}

export function glideView(from: CameraPose, to: CameraPose, fraction: number): CameraPose {
  const t = MathUtils.smootherstep(fraction, 0, 1);
  const delta = to.orbit.theta - from.orbit.theta;
  const theta = from.orbit.theta + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;
  const phi = MathUtils.lerp(from.orbit.phi, to.orbit.phi, t);
  const radius = MathUtils.lerp(from.orbit.radius, to.orbit.radius, t);
  return { target: from.target.clone().lerp(to.target, t), orbit: new Spherical(radius, phi, theta) };
}
