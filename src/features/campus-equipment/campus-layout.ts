import { EXHIBITS } from './hall-machines';

/** One stand per record on the perimeter, clear of the road and pavilions. */
const POSITIONS: Record<string, [number, number, number]> = {
  a1: [-11, .12, -8.5], a2: [-4.5, .12, -9.2], b2: [4.5, .12, -9.2], b3: [11, .12, -8.5],
  a3: [-7.8, .12, -10.26], b1: [7.8, .12, -10.26],
  c2: [-7.8, .12, 10.26], d2: [7.8, .12, 10.26],
  c3: [-11, .12, 8.5], c1: [-4.5, .12, 9.2], d1: [4.5, .12, 9.2], d3: [11, .12, 8.5],
};
export const CAMPUS_EXHIBITS = EXHIBITS.map(item => ({ ...item, position: POSITIONS[item.id], scale: item.scale * .8 }));

export function exhibitForDevice(id: string | null) {
  return CAMPUS_EXHIBITS.find(item => item.id === id) ?? null;
}

export function equipmentCamera(id: string, narrow: boolean) {
  const exhibit = exhibitForDevice(id);
  if (!exhibit) return null;
  const [x, , z] = exhibit.position;
  const direction = Math.sign(z);
  return { look: [x, .85, z] as [number, number, number],
    position: [x - Math.sign(x) * (narrow ? 3.4 : 2.6), narrow ? 4.15 : 3.1,
      z + direction * (narrow ? 6.8 : 4.9)] as [number, number, number] };
}
