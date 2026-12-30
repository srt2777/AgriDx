/**
 * n8ao 2.0 wraps its shader materials in full-screen triangles. Pass.dispose
 * only sees direct textures, materials, passes and render targets. Each
 * triangle shares a geometry whose dispose listeners otherwise keep every
 * previous WebGL context reachable after leaving the field.
 *
 * Use the triangle's own dispose method, including optional surfaces created
 * after the first frame for transparent cab glass and half-resolution AO.
 */
export function bindFieldOcclusion(pass: object | null) {
  if (!pass) return;
  return () => {
    for (const [key, surface] of Object.entries(pass)) {
      if ((key.endsWith('Quad') || key === 'depthCopyPass') && surface?.material?.isShaderMaterial) {
        surface.dispose?.();
      }
    }
  };
}
