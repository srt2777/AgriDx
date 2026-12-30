import * as THREE from 'three';

/** Fit in part-local coordinates; neither model quantization nor exploded position changes the fit. */
export function fitEngineToPart(part: THREE.Object3D) {
  part.updateWorldMatrix(true, true);
  const inverse = part.matrixWorld.clone().invert();
  const bounds = new THREE.Box3();
  // The portal may already be mounted during a resize or after a pause.
  part.traverse(child => {
    for (let cursor: THREE.Object3D | null = child; cursor && cursor !== part; cursor = cursor.parent) {
      if (cursor.userData.integratedEngine) return;
    }
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.computeBoundingBox();
    if (child.geometry.boundingBox) bounds.union(child.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(child.matrixWorld)));
  });
  if (bounds.isEmpty()) throw new Error('Engine part has no geometry');
  const size = bounds.getSize(new THREE.Vector3());
  const scale = Math.min(size.x / 6.5, size.y / 2.65, size.z / 1.4) * .95;
  const center = bounds.getCenter(new THREE.Vector3());
  return { scale, position: [center.x, center.y - .54 * scale, center.z] as [number, number, number] };
}
