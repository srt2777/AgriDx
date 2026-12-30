import { Box3, Vector3, type Object3D } from 'three';

/** A display pose, not the manufacturer's release or service angle.
 * Rotate the rigid cover about the rear edge. The exact same transform
 * supplies the camera fit and the drawing, even after reversing mid-flight. */
export function bonnetHinge(xyz: Float32Array, scale: number, node: Object3D) {
  const box = new Box3().setFromArray(xyz);
  const origin = node.position.clone();
  const axis = new Vector3(1, 0, 0);
  const pivot = new Vector3(0, box.max.y, box.min.z);
  const angle = -Math.PI * .341;
  const partPivot = pivot.clone().divideScalar(scale);
  const raised = new Float32Array(xyz.length);
  const point = new Vector3();
  for (let i = 0; i < xyz.length; i += 3) {
    point.fromArray(xyz, i).sub(pivot).applyAxisAngle(axis, angle).add(pivot).toArray(raised, i);
  }
  function move(open: number, spread: number, delta: Vector3) {
    node.rotation.x = open ? angle * open : 0;
    node.position.copy(origin);
    if (open) node.position.sub(partPivot).applyAxisAngle(axis, angle * open).add(partPivot);
    if (spread) node.position.addScaledVector(delta, spread / scale);
  }
  return { raised, move };
}
