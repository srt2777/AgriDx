import { MathUtils, Matrix3, Mesh, Spherical, Vector3, type PerspectiveCamera } from 'three';
import { fitPerspective, type CameraPose, type VertexGroup } from '../campus-equipment/camera-fit';
import type { Solid } from './geometry/solid';

type Silhouette = {
  forward: Vector3; tx: number; ty: number; linear: Matrix3; group: VertexGroup;
};
const supports = new WeakMap<Mesh, Silhouette>();

/**
 * fitPerspective only needs the point nearest each of the four frustum
 * sides, and the two ends in depth. A translation adds the same amount to
 * every vertex of a mesh on each plane. Cache the six extremal vertices for
 * a fixed view and orientation, then translate them as the slider moves.
 * Geometry in a built section is immutable. A cut creates new meshes.
 */
function silhouette(mesh: Mesh, forward: Vector3, x: Vector3, y: Vector3, tx: number, ty: number,
  linear: Matrix3): VertexGroup {
  const old = supports.get(mesh);
  linear.setFromMatrix4(mesh.matrixWorld);
  if (old && old.tx === tx && old.ty === ty && old.linear.equals(linear) &&
      old.forward.distanceToSquared(forward) < 1e-18) {
    old.group.shift.setFromMatrixPosition(mesh.matrixWorld);
    return old.group;
  }
  const positions = mesh.geometry.getAttribute('position');
  const p = new Vector3();
  const xyz = new Float32Array(18);
  let left = -Infinity, right = -Infinity, bottom = -Infinity, top = -Infinity;
  let near = -Infinity, far = Infinity;
  for (let i = 0; i < positions.count; i++) {
    p.fromBufferAttribute(positions, i).applyMatrix3(linear);
    const h = p.dot(x) / tx, v = p.dot(y) / ty, z = p.dot(forward);
    if (z - h > left) { left = z - h; p.toArray(xyz, 0); }
    if (z + h > right) { right = z + h; p.toArray(xyz, 3); }
    if (z - v > bottom) { bottom = z - v; p.toArray(xyz, 6); }
    if (z + v > top) { top = z + v; p.toArray(xyz, 9); }
    if (z > near) { near = z; p.toArray(xyz, 12); }
    if (z < far) { far = z; p.toArray(xyz, 15); }
  }
  const group = { xyz, shift: new Vector3().setFromMatrixPosition(mesh.matrixWorld) };
  supports.set(mesh, { forward, tx, ty, linear: linear.clone(), group });
  return group;
}

// Take the bounds of the visible vertices in camera space, not a cube around
// the entire assembly. In particular a single contact or a thin lip must fill
// the viewport on a phone. Runs only on framing, never on each animation tick.
export function frameSection(
  solid: Solid, direction: Vector3, camera: PerspectiveCamera, viewport: { width: number; height: number }, running = false,
): CameraPose {
  // Keep the model clear of the photo and orbit controls. On narrow
  // screens the four orbit buttons sit above the scene in a single row.
  const { width, height } = viewport;
  const stacked = width < 500;
  const x = stacked ? .89 : Math.min(.86, 1 - 118 / width);
  const y = Math.min(.845, 1 - (stacked ? 104 : 120) / height);
  const margin = running ? .9 : 1;
  const horizontal = Math.max(.45, x * margin), vertical = Math.max(.42, y * margin);
  const tangent = Math.tan(MathUtils.degToRad(camera.fov) / 2);
  const tx = tangent * horizontal * camera.aspect, ty = tangent * vertical;
  const forward = direction.clone().normalize();
  const right = new Vector3(forward.z, 0, -forward.x).normalize();
  const up = new Vector3().crossVectors(forward, right);
  const groups: VertexGroup[] = [];
  const linear = new Matrix3();
  solid.model.traverseVisible(node => {
    if (node instanceof Mesh) groups.push(silhouette(node, forward, right, up, tx, ty, linear));
  });
  if (!groups.length) throw new Error('Empty section');
  return fitPerspective(groups, forward, camera.aspect, camera.fov, horizontal, vertical);
}

export function currentPose(camera: PerspectiveCamera, target: Vector3) {
  return { target: target.clone(), orbit: new Spherical().setFromVector3(camera.position.clone().sub(target)) };
}
