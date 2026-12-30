import { BufferAttribute, Mesh, type BufferGeometry } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** A second, short index range shares the exact positions, normals and
 * materials of the full mesh. It can't change assembly keys, ray targets or
 * measured bounds. Older GLBs without the optional range still work. */
export async function motionDetail({ scene, parser }: GLTF) {
  const ranges = new Map<BufferGeometry, [number, number]>();
  const targets = new Set<BufferGeometry>();
  scene.traverse(child => {
    if (child instanceof Mesh && Number.isInteger(child.geometry.userData.motionIndices)) {
      targets.add(child.geometry);
    }
  });
  await Promise.all(Array.from(targets, async geometry => {
    const full = geometry.getIndex();
    if (!full) return;
    const proxy = await parser.getDependency('accessor', geometry.userData.motionIndices);
    if (!(proxy instanceof BufferAttribute) || proxy.itemSize !== 1 || !proxy.count ||
        proxy.count % 3 || proxy.count >= full.count) return;
    const Type = full.array instanceof Uint32Array ? Uint32Array : Uint16Array;
    const joined = new Type(full.count + proxy.count);
    joined.set(full.array);
    joined.set(proxy.array, full.count);
    geometry.setIndex(new BufferAttribute(joined, 1));
    geometry.setDrawRange(0, full.count);
    ranges.set(geometry, [full.count, proxy.count]);
  }));
  let moving = false;
  return (coarse: boolean) => {
    if (moving === coarse) return;
    moving = coarse;
    for (const [geometry, [full, proxy]] of ranges) {
      geometry.setDrawRange(coarse ? full : 0, coarse ? proxy : full);
    }
  };
}

/** Ignore the first frame and any pause between gestures. Once sustained
 * motion misses its budget, keep the lighter path for that canvas only.
 * One isolated late frame should not change the quality on a fast device. */
export function motionBudget() {
  let slow = false, lastTime = 0, debt = 0;
  return (time: number, moving: boolean, missed = false) => {
    if (!moving) {
      lastTime = debt = 0;
      return false;
    }
    if (lastTime) {
      debt = missed || time - lastTime > 34 ? debt + 1 : Math.max(0, debt - 1);
      if (debt >= 2) slow = true;
    }
    lastTime = time;
    return slow;
  };
}

/** Let the browser downsample thin grilles, decals and highlights once the
 * camera stops. Extra samples are confined to small buffers. Keep the
 * existing limits during a gesture, on large displays and on slow GPUs. */
export function inspectionRatios(width: number, height: number, density: number, fine = false) {
  const area = Math.max(1, width * height);
  const moving = Math.min(density || 1, 1.65, Math.sqrt(2_200_000 / area));
  const extra = fine ? Math.min(2, Math.sqrt(3_200_000 / area)) :
    Math.min(Math.max(1.5, density), 2, Math.sqrt(840_000 / area));
  return {
    still: Math.max(moving, extra),
    moving,
    coarse: Math.min(moving, 1.1, Math.sqrt(300_000 / area)),
  };
}
