import type { IUniform, Texture } from 'three';

// Respect a more specific binding installed by the individual vehicle.
const scoped = new WeakSet<IUniform>();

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
  scoped.add(lookup);
  return {
    // Moving the panels apart exposes areas which were shadowed at rest.
    // The blend belongs to a single viewer, even if another is open.
    exposed: { value: 0 },
    bind({ uniforms }: { uniforms: Record<string, IUniform> }) {
      const lut = uniforms.dfgLUT;
      if (!lut || scoped.has(lut)) return;
      if (lut.value) lookup.value = lut.value;
      uniforms.dfgLUT = lookup;
    },
    dispose() { lookup.value = null; },
  };
}
