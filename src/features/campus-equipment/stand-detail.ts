import { Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { dieselModelPath, dieselModelVersion } from '../../components/parts-tractor/parts-catalog';
import { publicAsset } from '../../lib/public-asset';
import { finishSurface } from '../../lib/studio-finish';
import { disposeStudioModel, readStudioModel } from '../../lib/studio-model';
import { viewerLighting } from '../../lib/viewer-lighting';
import { exhibitPath, hallAssets, isDevice } from './inspection';

/** The tour packer recorded its transform before simplification. Fitting the
 * new mesh to the thumbnail's bounds would make the wheels slide on arrival. */
export function standDetail(stand: Object3D, source: Group) {
  const { base, scale } = stand.userData;
  const detail = new Group();
  detail.name = stand.name + '_detail';
  const fit = new Group();
  fit.scale.setScalar(scale);
  fit.position.fromArray(base).multiplyScalar(-scale);
  fit.add(source);
  detail.add(fit);
  const hub = stand.getObjectByName('reel');
  const cutter = source.getObjectByName('reel');
  let pivot: Group | undefined;
  if (hub && cutter) {
    // Rotate around the bearings in stand space. Keep the current phase
    // of the reel when swapping in either direction during a demo.
    pivot = new Group();
    pivot.name = 'reel';
    pivot.position.copy(hub.position);
    detail.add(pivot);
    cutter.name = 'headerGeometry';
    pivot.attach(cutter);
    pivot.rotation.copy(hub.rotation);
  }

  const lighting = viewerLighting();
  const paints = new Set<MeshStandardMaterial>();
  detail.traverse(mesh => {
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return;
    const paint = mesh.material;
    mesh.castShadow = mesh.receiveShadow = !paint.transparent;
    if (paints.has(paint)) return;
    paints.add(paint);
    if (paint.name === 'paint') {
      paint.metalness = .23;
      paint.roughness = .21;
    }
    if (paint.name === 'glass') paint.opacity = .215;
    finishSurface(paint, lighting);
  });
  return {
    detail,
    dispose() {
      if (hub && pivot) hub.rotation.copy(pivot.rotation);
      disposeStudioModel(detail);
      lighting.dispose();
    },
  };
}

/** Only refine an explicitly selected stand. The contact pass, interaction
 * target and camera are shared. No loader overlay if the optional file fails. */
export function requestStandDetail(stand: Object3D, invalidate: () => void) {
  const id = stand.name;
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const asset = id === 'diesel' ? { version: dieselModelVersion, path: dieselModelPath }
    : isDevice(id) ? { version: hallAssets[id].model, path: exhibitPath(id, 'glb') } : null;
  if (!asset || asset.version !== stand.userData.source ||
      !Array.isArray(stand.userData.base) || !(stand.userData.scale > 0) ||
      network?.saveData || ['slow-2g', '2g'].includes(network?.effectiveType ?? '')) return;
  const preview = stand.children.filter(child => !child.userData.footprint);
  const controller = new AbortController();
  let mounted: ReturnType<typeof standDetail> | undefined;
  const timer = window.setTimeout(async () => {
    try {
      const { scene } = await readStudioModel(publicAsset(asset.path), controller.signal);
      if (controller.signal.aborted) return disposeStudioModel(scene);
      mounted = standDetail(stand, scene);
      stand.remove(...preview);
      stand.add(mounted.detail);
      invalidate();
    } catch {
      // The original tour stand remains visible and selectable.
    }
  }, 720);
  return () => {
    clearTimeout(timer);
    controller.abort();
    if (!mounted) return;
    stand.remove(mounted.detail);
    stand.add(...preview);
    mounted.dispose();
    invalidate();
  };
}
