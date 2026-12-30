/** Open the local Vite app, then in the browser console run
 * (await import('/tools/blender/bake-reflections.ts')).saveStudio().
 * Only rerun after changing the light cards or the Three.js PMREM layout.
 */
import * as T from 'three';
import { studioEnvironment } from '../../src/lib/studio-environment';

export async function bakeStudio() {
  const renderer = new T.WebGLRenderer({ alpha: true });
  try {
    const target = studioEnvironment(renderer);
    try {
      const { texture, width, height } = target;
      if (texture.type !== T.HalfFloatType || texture.mapping !== T.CubeUVReflectionMapping ||
          width !== 384 || height !== 512) throw Error('Unexpected PMREM format');
      const pixels = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      if (!pixels.some(n => n > 0x3c00) || pixels.some(n => (n & 0x7c00) === 0x7c00)) {
        throw Error('Empty or non-finite lighting table');
      }
      const stream = new Blob([pixels]).stream().pipeThrough(new CompressionStream('gzip'));
      return await new Response(stream).blob();
    } finally {
      target.dispose();
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export async function saveStudio() {
  const file = await bakeStudio();
  const link = document.createElement('a');
  link.download = 'studio-reflections.bin';
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
