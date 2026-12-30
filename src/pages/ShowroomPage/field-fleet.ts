import { assemblyLabel, deviceTitle, exhibit } from '../../features/campus-equipment/inspection';
import { T70_PARTS } from './showroom-data';
import type { FieldTractor } from '../../features/campus-equipment/field-route';
export { canDrive, fieldLink, fieldTractors, type FieldTractor } from '../../features/campus-equipment/field-route';

export function fieldTitle(id: FieldTractor, zh: boolean) {
  return id === 't70' ? zh ? '鸿鹄 T70' : 'Honghu T70' : deviceTitle(exhibit(id)!, zh);
}

export function fieldParts(id: FieldTractor) {
  if (id === 't70') return T70_PARTS.filter(part => part.hotspot);
  return ['hood', 'cab', 'front', 'rear'].map(key => {
    const [zh, detailZh] = assemblyLabel(key, true, id);
    const [en, detailEn] = assemblyLabel(key, false, id);
    return { id: key, zh, en, detailZh, detailEn };
  });
}

/** Deep-link to the precise assembly, never to a part on another exhibit. */
export function fieldInspection(id: FieldTractor, part?: string) {
  const params = new URLSearchParams();
  if (id !== 't70') params.set('equipment', id);
  if (part && fieldParts(id).some(entry => entry.id === part)) params.set('part', part);
  return (id === 't70' ? '/models' : '/') + (params.size ? '?' + params : '');
}
