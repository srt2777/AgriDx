import type { IUniform, Texture } from 'three';

/** Three r185 sets a shared 16 × 16 specular lookup on each draw. Its
 * texture's dispose listeners otherwise keep every old WebGL context and
 * canvas alive. Share the pixels, but give each renderer its own texture
 * and listeners. Other scenes can keep using the global texture. */
export function viewerLighting() {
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
