import { Box3, Group, Vector3, type Object3D } from 'three';
import type { TractorComponent } from './tractor-model-info';

type SystemId = Exclude<TractorComponent, 'all'>;

// The locator groups the workshop's 23 assemblies by system. Use only
// top-level IDs. For example all three headlight meshes must move together.
// Target offsets are in the GLB's parent coordinates, before display scaling.
export const dieselSystems: Record<SystemId, { ids: string[]; offset: [number, number, number] }> = {
  body: { ids: ['engine_hood', 'fenders'], offset: [2.85, 2.62, -.42] },
  engine: { ids: ['engine', 'exhaust', 'radiator', 'fuel_tank'], offset: [3.22, .05, .12] },
  drivetrain: { ids: ['gearbox', 'frame', 'rear_axle', 'front_axle', 'pto', 'clutch'], offset: [0, 0, 0] },
  hydraulics: { ids: ['three_point_hitch', 'hydraulic_lift'], offset: [-1.58, .09, -.13] },
  electrical: { ids: ['headlights', 'battery'], offset: [-.2, .95, 2.52] },
  wheels: { ids: ['wheel_fr', 'wheel_fl', 'wheel_rr', 'wheel_rl'], offset: [0, -1.83, 0] },
  cab: { ids: ['cab', 'seat', 'steering_wheel'], offset: [-1.2, 1.52, 0] },
};

/** Regroup only a private clone of the supplied diesel GLB. Imported models
 * and the cached tree used by other viewers keep their native hierarchy. */
export function organizeDiesel(root: Object3D) {
  const parts = new Map(root.children.map(node => [node.name, node]));
  for (const [system, { ids }] of Object.entries(dieselSystems)) {
    const group = new Group();
    group.userData.component = system;
    group.name = 'system_' + system;
    for (const id of ids) {
      const part = parts.get(id);
      if (!part) throw new Error('Missing workshop assembly ' + id);
      group.add(part);
      parts.delete(id);
    }
    root.add(group);
  }
  if (parts.size) throw new Error('Unknown workshop assembly');
  root.updateMatrixWorld(true);
}

/** Aim at a representative subassembly. The combined centre of the front
 * and rear wheels would place a label in the empty gap under the cab. */
export function systemAnchor(group: Object3D, system: SystemId) {
  const first = group.getObjectByName(dieselSystems[system].ids[0]) ?? group;
  const box = new Box3().setFromObject(first, true);
  const point = box.getCenter(new Vector3());
  if (system === 'electrical') {
    const light = first.getObjectByName('headlights_front_r');
    if (light) box.setFromObject(light, true).getCenter(point);
  } else if (system === 'body' || system === 'cab') {
    point.y = box.max.y;
  } else if (system === 'wheels') {
    point.z = box.max.z;
  }
  return group.worldToLocal(point);
}
