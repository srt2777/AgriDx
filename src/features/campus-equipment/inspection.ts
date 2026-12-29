import { hallAssets, english, exhibitDimensions, type DeviceId } from '../../../shared/equipment-reference';
export { hallAssets, assemblies, assemblyLabel, type DeviceId, type CameraView, type Offset } from '../../../shared/equipment-reference';
import { HALL_EXAMPLE_DEVICES, type HallExampleDevice } from './hall-example-data';

export const isDevice = (id: string): id is DeviceId => Object.hasOwn(hallAssets, id);
export function exhibit(id: string) {
  const item = HALL_EXAMPLE_DEVICES.find(device => device.id === id || device.zone === id);
  return item && isDevice(item.id) ? { ...item, id: item.id } : undefined;
}

export function exhibitPath(id: DeviceId, kind: 'glb' | 'webp') {
  const version = kind === 'glb' ? hallAssets[id].model : hallAssets[id].poster;
  return 'models/campus/' + id + '.' + kind + '?v=' + version;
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
