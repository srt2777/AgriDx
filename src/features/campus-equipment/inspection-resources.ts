import type { IUniform, PerspectiveCamera, Texture } from 'three';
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

/** Three r185 sets a shared 16 × 16 specular lookup on each draw. Its
 * texture's dispose listeners otherwise keep every old WebGL context and
 * canvas alive. Share the pixels, but give each renderer its own texture
 * and listeners. Other scenes can keep using the global texture. */
export function inspectionLighting() {
  let original: Texture | null = null;
  let local: Texture | null = null;
  const lookup = {
    get value() { return local; },
    set value(source: Texture | null) {
      if (source === original) return;
      local?.dispose();
      original = source;
      local = source?.clone() ?? null;
    },
  };
  return {
    bind({ uniforms }: { uniforms: Record<string, IUniform> }) {
      const lut = uniforms.dfgLUT;
      if (!lut) return;
      if (lut.value) lookup.value = lut.value;
      uniforms.dfgLUT = lookup;
    },
    dispose() { lookup.value = null; },
  };
}
