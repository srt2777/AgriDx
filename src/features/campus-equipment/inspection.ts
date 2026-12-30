import { assemblies, hallAssets, english, exhibitDimensions, type CameraView, type DeviceId } from '../../../shared/equipment-reference';
export { hallAssets, assemblies, assemblyLabel, type DeviceId, type CameraView, type Offset } from '../../../shared/equipment-reference';
import { HALL_EXAMPLE_DEVICES, type HallExampleDevice } from './hall-example-data';
import { canDrive } from './field-route';

export const isDevice = (id: string): id is DeviceId => Object.hasOwn(hallAssets, id);
export function exhibit(id: string) {
  const item = HALL_EXAMPLE_DEVICES.find(device => device.id === id || device.zone === id);
  return item && isDevice(item.id) ? { ...item, id: item.id } : undefined;
}

export function exhibitPath(id: DeviceId, kind: 'glb' | 'webp' | 'studio') {
  if (kind === 'studio') return 'models/campus/studio/' + id + '.webp?v=' + hallAssets[id].studio;
  const version = kind === 'glb' ? hallAssets[id].model : hallAssets[id].poster;
  return 'models/campus/' + id + '.' + kind + '?v=' + version;
}

// The same part name can sit on opposite sides of different machines.
// These are opening views only. The user can still choose any camera.
const viewpoints: Partial<Record<DeviceId, Record<string, CameraView>>> = {
  a2: { exhaust: 'front' },
  a3: { exhaust: 'front' },
  b1: { meter: 'rear' },
  c1: { body: 'side', bin: 'rear' },
  c2: { body: 'side', bin: 'top', feeder: 'side', header: 'side' },
  c3: { body: 'side', bin: 'top', auger: 'front' },
  d1: { tank: 'rear', spray: 'side', skids: 'side' },
  d3: { frame: 'rear' },
};

function concealed(id: DeviceId, part: string | null) {
  if (part === 'frame') return canDrive(id) || id.startsWith('c');
  if (part === 'interior') return canDrive(id);
  if (id === 'a2' && (part === 'engine' || part === 'radiator')) return true;
  return part === 'threshing' || part === 'drive';
}

type Focus = { selected: string | null; view: CameraView; isolated: boolean };
export function assemblyFocus(id: DeviceId, selected: string | null, previous?: Focus & { separated: boolean }): Focus {
  if (!selected) return { selected, view: 'angle', isolated: false };
  const view = viewpoints[id]?.[selected] ?? (selected === 'cab' && canDrive(id) ? 'rear' : assemblies[selected].view) ?? 'angle';
  // Carry explicit isolation across a comparison. Auto-revealing a hidden
  // component shouldn't make the next, exterior selection lose its context.
  const hidden = !previous?.separated && concealed(id, selected);
  const isolated = previous?.selected === selected ? previous.isolated :
    hidden || !!(previous?.isolated && !concealed(id, previous.selected));
  return { selected, view, isolated };
}

export function deviceTitle(item: HallExampleDevice, zh: boolean) {
  return zh || !isDevice(item.id) ? item.name : english[item.id];
}
export function modelQuery(item: HallExampleDevice) {
  const ref = isDevice(item.id) && exhibitDimensions[item.id]?.referenceModel;
  if (ref) return ref;
  const generic: Record<string, string> = { b1: '2BF-24', b3: '播种机', d2: '导航', d3: '监测' };
  return generic[item.id] ?? item.name.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/)?.[0] ?? item.name;
}
const key = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s·—-]+/g, '');
export function matchingEquipment(zone: string, query: string) {
  const needle = key(query);
  return HALL_EXAMPLE_DEVICES.filter(item => (zone === 'all' || item.zone === zone) &&
    [item.name, deviceTitle(item, false), item.specZh, item.specEn, item.id, modelQuery(item),
      ...isDevice(item.id) ? exhibitDimensions[item.id]?.variant ?? [] : []].some(value => key(value).includes(needle)));
}
