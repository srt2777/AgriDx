import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Matrix4, Mesh, Vector3, type Material, type BufferGeometry, type Object3D } from 'three';
import { decodeStudioModel } from '../../lib/studio-model';
import asset from '../../../shared/tour-asset.json' with { type: 'json' };
import { studioShadow } from '../../lib/studio-shadow';
import { readPackagedModel } from '../../lib/packaged-model';
import { publicAsset } from '../../lib/public-asset';
import { requestStandDetail } from './stand-detail';
import { CAMPUS_EXHIBITS } from './campus-layout';

export async function decodeTour(bytes: ArrayBuffer) {
  const { scene } = await decodeStudioModel(bytes);
  // R3F reparents the groups under separate stands. Record resource ownership
  // before that happens. Glass and paint are shared by all the machines.
  const materials = new Set<Material>();
  const geometries = new Set<BufferGeometry>();
  scene.traverse(object => {
    if (object.userData.reel) object.name = 'reel';
    if (!(object instanceof Mesh)) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) materials.add(material);
    object.castShadow = list.every(material => !material.transparent);
    object.receiveShadow = true;
    geometries.add(object.geometry);
  });
  const models = new Map(scene.children.map(child => [child.name, child]));
  const dispose = () => {
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    geometries.clear();
    materials.clear();
  };
  if (!models.has('diesel') || !CAMPUS_EXHIBITS.every(item => models.has(item.id))) {
    dispose();
    throw new Error('Incomplete campus collection');
  }
  return { models, dispose };
}

export type TourModels = Awaited<ReturnType<typeof decodeTour>>['models'];

// Only the driven tractor and the focused stand need a contact pass. Reuse
// their local geometry so the shadow follows a moving or rotated vehicle.
export function attachFootprint(root: Object3D) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const local = new Matrix4();
  const point = new Vector3();
  const clouds: { xyz: Float32Array }[] = [];
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh) || !mesh.castShadow) return;
    local.multiplyMatrices(inverse, mesh.matrixWorld);
    const positions = mesh.geometry.getAttribute('position');
    const xyz = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(local).toArray(xyz, i * 3);
    }
    clouds.push({ xyz });
  });
  const { floor, map } = studioShadow(clouds, root.name === 'diesel' ? undefined : 1.27);
  floor.userData.footprint = true;
  floor.position.y = .006;
  root.add(floor);
  return () => {
    root.remove(floor);
    floor.material.dispose();
    floor.geometry.dispose();
    map.dispose();
  };
}

export function useTourModels(selected: string | null) {
  const invalidate = useThree(state => state.invalidate);
  const [models, setModels] = useState<TourModels | null | undefined>();
  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    let release: (() => void) | undefined;
    (async () => {
      try {
        const bytes = await readPackagedModel(publicAsset('models/campus/tour.glb?v=' + asset.model), controller.signal, 25000);
        if (!alive) return;
        const { models, dispose } = await decodeTour(bytes);
        if (!alive) return dispose();
        release = dispose;
        setModels(models);
      } catch {
        // The procedural stands remain selectable without the compressed file.
        if (alive) setModels(null);
      } finally {
        if (alive) invalidate();
      }
    })();
    return () => {
      alive = false;
      controller.abort();
      release?.();
    };
  }, [invalidate]);
  const tractor = models?.get('diesel');
  const stand = selected && models?.get(selected);
  useEffect(() => {
    if (tractor) {
      const clear = attachFootprint(tractor);
      invalidate();
      return clear;
    }
  }, [tractor, invalidate]);
  useEffect(() => {
    if (stand) {
      const release = requestStandDetail(stand, invalidate);
      const clear = stand === tractor ? null : attachFootprint(stand);
      invalidate();
      return () => {
        release?.();
        clear?.();
      };
    }
  }, [stand, tractor, invalidate]);
  return models;
}
