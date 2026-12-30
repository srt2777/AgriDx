import { Quaternion, Vector3, type Camera, type WebGLRenderer } from 'three';
import { inspectionRatios, motionBudget } from '../../features/campus-equipment/motion-detail';

/** Only a completed draw advances the camera sample. The GPU fence may
 * discard multiple frames including the very end of a drag. */
export function detailPass(detail: (coarse: boolean) => void) {
  const position = new Vector3();
  const orientation = new Quaternion();
  const budget = motionBudget();
  let previous = -1, proxyShadow = false;
  return {
    moved(camera: Camera, split: number) {
      return previous !== -1 && (split !== previous ||
        position.distanceToSquared(camera.position) > 1e-13 ||
        1 - Math.abs(orientation.dot(camera.quaternion)) > 1e-12);
    },
    missed(time: number, moving: boolean) { budget(time, moving, true); },
    paint(gl: WebGLRenderer, camera: Camera, width: number, height: number,
      split: number, time: number, moving: boolean) {
      const coarse = budget(time, moving);
      const limits = inspectionRatios(width, height, gl.domElement.ownerDocument.defaultView?.devicePixelRatio ?? 1, true);
      const ratio = coarse ? limits.coarse : moving ? limits.moving : limits.still;
      if (gl.getPixelRatio() !== ratio) gl.setPixelRatio(ratio);
      detail(coarse);
      // Orbiting changes the camera, not the direction of the key light.
      // Reuse the full shadow unless the assembly itself has changed.
      if (split !== previous || (proxyShadow && !coarse)) gl.shadowMap.needsUpdate = true;
      if (gl.shadowMap.needsUpdate) proxyShadow = coarse;
      position.copy(camera.position);
      orientation.copy(camera.quaternion);
      previous = split;
    },
  };
}
