import * as T from 'three';

/**
 * Reflection cards for the paint, windows and turned metal. Keep the lower
 * half a neutral bounce, with dark gaps between the banks. The colour values
 * are scene-linear. None of the cards are part of the visible scene, and
 * the finished lookup belongs to exactly one renderer.
 */
export function studioEnvironment(renderer: T.WebGLRenderer, size = 128) {
  const pmrem = new T.PMREMGenerator(renderer);
  const stage = new T.Scene();
  const plane = new T.PlaneGeometry();
  const materials: T.Material[] = [];
  const card = (x: number, y: number, z: number, w: number, h: number, watts: number, color = 0xffffff) => {
    const paint = new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(watts), toneMapped: false });
    materials.push(paint);
    const panel = new T.Mesh(plane, paint);
    panel.scale.set(w, h, 1);
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    stage.add(panel);
  };
  try {
    stage.background = new T.Color(.095, .108, .125);
    card(0, -3, 0, 26, 26, .48, 0xf5f4f2);
    card(-.1, 3, 0, 10, 10, .86, 0xfafcff);
    // Canopy, key, side, rear strip, front bounce and edge lights.
    card(-.39, 1.29, .49, 1.25, .43, 12.2, 0xfff9f1);
    card(-.83, .71, .39, .33, 1.09, 6.3, 0xfffcf8);
    card(1.11, .55, .06, 1.44, .177, 10.6, 0xe8f2ff);
    card(-.43, .68, -1.21, 1.82, .11, 18.6, 0xe6f3ff);
    card(.46, .165, 1.28, .65, .51, 1.47, 0xfffbf4);
    card(1.03, .082, -.97, .109, .79, 13.1, 0xfff7e8);
    card(-1.15, .06, -.82, .198, 1.28, 5.6, 0xe2edff);
    // Slim vertical banks below the header trace the two windscreen
    // angles. The highlights stay in the room when the cab rotates.
    card(-.798, .027, 1, .074, 1.23, 9.8, 0xf5fbff);
    card(.83, .073, -.99, .062, 1.4, 6.86, 0xeaf5ff);
    return pmrem.fromScene(stage, 0, .1, 32, { size });
  } finally {
    pmrem.dispose();
    for (const paint of materials) paint.dispose();
    plane.dispose();
  }
}

/** Fetch in parallel with the model. The CPU-side table is just a
 * per-viewer buffer, with no WebGL references or persistent global cache.
 * An absent table, unsupported browser or slow connection must not make
 * the model unavailable. See tools/blender/bake-reflections.ts. */
export async function readStudioLight(signal: AbortSignal) {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const bounded = AbortSignal.any?.([signal, AbortSignal.timeout(3200)]) ?? signal;
    const response = await fetch(new URL('./studio-reflections.bin', import.meta.url), { signal: bounded });
    if (!response.ok || !response.body) return null;
    const decoded = response.body.pipeThrough(new DecompressionStream('gzip'), { signal: bounded });
    const bytes = await new Response(decoded).arrayBuffer();
    if (bytes.byteLength !== 384 * 512 * 8) return null;
    return new Uint16Array(bytes);
  } catch {
    return null;
  }
}

export function reflectionCards(renderer: T.WebGLRenderer, pixels: Uint16Array | null, fallbackSize = 128) {
  if (!pixels) {
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
      return null;
    }
    return studioEnvironment(renderer, fallbackSize);
  }
  const texture = new T.DataTexture(pixels, 384, 512, T.RGBAFormat, T.HalfFloatType);
  texture.mapping = T.CubeUVReflectionMapping;
  texture.colorSpace = T.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return { texture, dispose: () => texture.dispose() };
}
