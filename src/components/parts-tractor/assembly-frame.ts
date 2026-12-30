import * as T from 'three';
import { fitPerspective, type VertexGroup } from '../../features/campus-equipment/camera-fit';
import { fitEngineToPart } from './engine-fit';

type RecordBounds = { object: T.Object3D; base: T.Vector3; dir: T.Vector3 };

/** The intact engine occupies less than half the display in a sphere
 * fitted to the whole tractor. Fit each visible assembly separately, and
 * account for the pulleys and the lifted sleeves in cutaway mode. */
export function assemblyFrame(records: readonly RecordBounds[], spread: number, direction: T.Vector3,
  aspect: number, fov: number, cutaway = false) {
  const groups: VertexGroup[] = [];
  const point = new T.Vector3();
  function corners(min: number[], max: number[], shift: T.Vector3, matrix?: T.Matrix4) {
    const xyz = new Float32Array(8 * 3);
    for (let i = 0; i < 8; i++) {
      point.set((i & 1 ? min : max)[0], (i & 2 ? min : max)[1], (i & 4 ? min : max)[2]);
      if (matrix) point.applyMatrix4(matrix);
      point.toArray(xyz, i * 3);
    }
    groups.push({ xyz, shift });
  }
  for (const { object, base, dir } of records) {
    object.updateWorldMatrix(true, false);
    const shift = base.clone().addScaledVector(dir, spread).sub(object.position);
    if (object.parent) shift.applyMatrix3(new T.Matrix3().setFromMatrix4(object.parent.matrixWorld));
    if (cutaway) {
      const fit = fitEngineToPart(object);
      const matrix = object.matrixWorld.clone().multiply(
        new T.Matrix4().makeScale(fit.scale, fit.scale, fit.scale).setPosition(...fit.position));
      corners([-2.856, -.44, -.44], [2.856, 1.77 + .46 * spread, .44], shift, matrix);
      corners([-3.21 - .46 * spread, -.68, -.68], [-2.96, .68, .68], shift, matrix);
      corners([2.84, -.31, -.31], [3.21, .31, .31], shift, matrix);
    } else {
      const box = new T.Box3().setFromObject(object);
      if (!box.isEmpty()) corners(box.min.toArray(), box.max.toArray(), shift);
    }
  }
  if (!groups.length || !(aspect > 0 && Number.isFinite(aspect))) return null;
  // Slightly more space for labels in the exploded view.
  return fitPerspective(groups, direction, aspect, fov, cutaway ? .9 : .89 - .12 * spread);
}
