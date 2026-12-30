import * as THREE from 'three';
import { disposeStudioModel, readStudioModel } from '../../lib/studio-model';
import { finishSurface } from '../../lib/studio-finish';
import { viewerLighting } from '../../lib/viewer-lighting';
import { catalogByName, type CatalogPart } from './parts-catalog';

export type CatalogLookup = (name: string) => { node: CatalogPart } | null;

export type PartRecord = {
  name: string;
  labelZh: string;
  partId: string;
  object: THREE.Object3D;
  base: THREE.Vector3;
  dir: THREE.Vector3;
  slots: MaterialSlot[];
  setOutline: (visible: boolean) => void;
};

type MaterialSlot = {
  material: THREE.Material;
  paint: THREE.MeshStandardMaterial | null;
  color: THREE.Color | null;
  emissive: THREE.Color | null;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  emissiveIntensity: number;
};

export type PreparedTractor = {
  root: THREE.Group;
  records: PartRecord[];
  lighting: ReturnType<typeof viewerLighting>;
  dispose: () => void;
};

function makeEdgeMaterial() {
  return new THREE.LineBasicMaterial({ color: 0x7ad7ff, transparent: true, opacity: 0.95 });
}

function asVec3(value: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const next = [Number(value[0]), Number(value[1]), Number(value[2])];
  return next.every(Number.isFinite) ? [next[0], next[1], next[2]] : fallback;
}

function hasPartChild(object: THREE.Object3D): boolean {
  for (const child of object.children) {
    if (typeof child.userData?.part_id === 'string') return true;
    if (hasPartChild(child)) return true;
  }
  return false;
}

function slotFor(material: THREE.Material): MaterialSlot {
  const paint = (material as THREE.MeshStandardMaterial).isMeshStandardMaterial
    ? material as THREE.MeshStandardMaterial
    : null;
  return {
    material,
    paint,
    color: paint ? paint.color.clone() : null,
    emissive: paint ? paint.emissive.clone() : null,
    opacity: material.opacity,
    transparent: material.transparent,
    depthWrite: material.depthWrite,
    emissiveIntensity: paint ? paint.emissiveIntensity : 0,
  };
}

function prepareMesh(mesh: THREE.Mesh, originals: Set<THREE.Material>, lighting: PreparedTractor['lighting'], baked: boolean) {
  const source = mesh.material;
  const list = (Array.isArray(source) ? source : [source]).filter(Boolean);
  const clones = list.map(material => {
    originals.add(material);
    const clone = material.clone();
    // The diesel's greyscale visibility is intentional. Only enable it on
    // marked meshes. The T70 photo atlas must ignore stray vertex colours.
    const paint = clone as THREE.MeshStandardMaterial;
    if (paint.isMeshStandardMaterial) {
      if (baked && mesh.geometry.hasAttribute('color')) {
        paint.vertexColors = true;
        finishSurface(paint, lighting);
      } else {
        paint.vertexColors = false;
        paint.onBeforeCompile = lighting.bind;
      }
    }
    return clone;
  });
  mesh.material = Array.isArray(source) ? clones : clones[0];
  mesh.castShadow = true;
  mesh.receiveShadow = true;
}

// The T70 contains almost 250,000 triangles. Most parts are never highlighted.
// Build each outline only on first use and retain it with its original mesh.
function outlineController(meshes: THREE.Mesh[], material: THREE.Material) {
  const outlines: THREE.LineSegments[] = [];
  return (visible: boolean) => {
    if (visible && !outlines.length) {
      for (const mesh of meshes) {
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 28), material);
        line.raycast = () => undefined;
        mesh.add(line);
        outlines.push(line);
      }
    }
    for (const line of outlines) line.visible = visible;
  };
}

export function preparePartsRoot(root: THREE.Group, lookup: CatalogLookup = name => catalogByName(name)): PreparedTractor {
  const originals = new Set<THREE.Material>();
  const edgesMaterial = makeEdgeMaterial();
  const lighting = viewerLighting();
  const records: PartRecord[] = [];
  root.traverse(object => {
    const partId = object.userData?.part_id;
    if (typeof partId !== 'string' || hasPartChild(object)) return;
    const catalog = lookup(object.name);
    const dir = asVec3(object.userData.explode_dir, catalog?.node.explodeDir ?? [0, 0, 0]);
    const slots: MaterialSlot[] = [];
    const meshes: THREE.Mesh[] = [];
    object.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      prepareMesh(mesh, originals, lighting, object.userData.surface_visibility === true);
      meshes.push(mesh);
      const mats = mesh.material;
      for (const material of (Array.isArray(mats) ? mats : [mats])) slots.push(slotFor(material));
    });
    records.push({
      name: object.name || partId,
      labelZh: typeof object.userData.label_zh === 'string' ? object.userData.label_zh : (catalog?.node.labelZh ?? partId),
      partId,
      object,
      base: object.position.clone(),
      dir: new THREE.Vector3(dir[0], dir[1], dir[2]),
      slots,
      setOutline: outlineController(meshes, edgesMaterial),
    });
  });

  const dispose = () => {
    lighting.dispose();
    disposeStudioModel(root, [...originals, edgesMaterial]);
  };

  return { root, records, lighting, dispose };
}

/**
 * The T70 carries embedded WebP maps. The diesel workshop version has
 * procedural paint and baked visibility. Both use the same GLB decoder.
 * Node scale stays as exported; it undoes the quantization, so positions move in parent metres.
 * Honghu T70 uses the same rule: explode adds explode_dir to the node position and leaves scale alone.
 */
export async function loadPartsTractor(url: string, lookup: CatalogLookup, signal: AbortSignal): Promise<PreparedTractor> {
  const { scene } = await readStudioModel(url, signal);
  try {
    signal.throwIfAborted();
    return preparePartsRoot(scene, lookup);
  } catch (error) {
    disposeStudioModel(scene);
    throw error;
  }
}

/** Raycaster tests invisible descendants as well. Ignore an isolated-away
 * assembly even if its original geometry is still in front of the selection. */
export function visiblePartHit(object: THREE.Object3D) {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

export function partOwner(object: THREE.Object3D | null): THREE.Object3D | null {
  let current = object;
  while (current) {
    if (typeof current.userData?.part_id === 'string') return current;
    current = current.parent;
  }
  return null;
}
