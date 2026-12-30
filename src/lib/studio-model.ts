import { type BufferGeometry, type Material, Mesh, Line, type Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { readPackagedModel } from './packaged-model';

/** Self-contained models built with the site. Never fetch an external decoder. */
export async function decodeStudioModel(bytes: ArrayBuffer, signal?: AbortSignal) {
  if (!MeshoptDecoder.supported) throw Error('Meshopt decoder is unavailable');
  await MeshoptDecoder.ready;
  signal?.throwIfAborted();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const asset = await loader.parseAsync(bytes, '');
  if (signal?.aborted) {
    disposeStudioModel(asset.scene);
    signal.throwIfAborted();
  }
  return asset;
}

export async function readStudioModel(url: string, signal: AbortSignal) {
  return decodeStudioModel(await readPackagedModel(url, signal), signal);
}

/** Dispose only assets owned by this view. Several wheels can share a mesh or
 * texture. Separate colour and roughness maps can share an image bitmap. */
export function disposeStudioModel(root: Object3D, extra?: Iterable<Material>) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set(extra);
  const textures = new Set<Texture>();
  const images = new Set<ImageBitmap>();
  root.traverse(node => {
    if (!(node instanceof Mesh || node instanceof Line)) return;
    geometries.add(node.geometry);
    for (const slot of Array.isArray(node.material) ? node.material : [node.material]) {
      if (slot) materials.add(slot);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) images.add(texture.image);
    texture.dispose();
  }
  for (const image of images) image.close();
}
