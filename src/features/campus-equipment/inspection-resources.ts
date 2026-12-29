import type { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Three r185 binds Control to the root at connect time. By the time a
 * passive effect runs its cleanup, getRootNode() can point to a detached
 * gallery. Its disconnect() also leaves keyup pending when Control is held.
 * Keep the compatibility cleanup optional and scoped to this viewer. */
export function attachInspectionOrbit(camera: PerspectiveCamera, canvas: HTMLCanvasElement) {
  const root = canvas.getRootNode();
  const controls: OrbitControls & {
    _interceptControlDown?: EventListener;
    _interceptControlUp?: EventListener;
  } = new OrbitControls(camera, canvas);
  return {
    controls,
    dispose() {
      controls.dispose();
      if (controls._interceptControlDown) root.removeEventListener('keydown', controls._interceptControlDown, { capture: true });
      if (controls._interceptControlUp) root.removeEventListener('keyup', controls._interceptControlUp, { capture: true });
    },
  };
}
