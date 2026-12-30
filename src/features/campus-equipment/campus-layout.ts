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

// OrbitControls clamps the pose on every update. A target outside its
// limits would keep a stationary canvas invalidating indefinitely.
export const standPolarLimit = Math.PI / 2 - .1;
export const campusDistanceLimit = 100;
export function overviewScale(aspect: number) {
  // Leave space for the small pointer parallax at the edge of the map.
  return Math.min((campusDistanceLimit - 2) / Math.hypot(17, 30, 34), Math.max(1, 1.24 / Math.max(.1, aspect)));
}

export function standHeading(x: number, z: number) {
  return (z < 0 ? Math.PI : 0) + Math.sign(x * z) * .38;
}

export function equipmentCamera(id: string, narrow: boolean, aspect = 1) {
  const exhibit = exhibitForDevice(id);
  if (!exhibit) return null;
  const [x, , z] = exhibit.position;
  // Centre the visible silhouette. Wide seeders and headers extend across
  // the foreground while their support wheels are close to the rear axle.
  const seeder = exhibit.kind === 'seeder';
  const harvest = exhibit.kind === 'combine' || exhibit.kind === 'harvester';
  const shift = id === 'c2' ? -.27 : seeder ? .16 : harvest ? -.08 : 0;
  const centreX = x + Math.sign(z) * .88 * shift;
  const centreZ = z + Math.sign(x) * .47 * shift;
  const target = id === 'c2' ? .38 : seeder || id === 'd1' ? .48 : harvest ? .63 : .73;
  // Keep the entire base in a portrait canvas. Use the measured viewing
  // rectangle, excluding the controls and the equipment record.
  const fit = Math.max(1, 1 / Math.max(aspect, .3));
  // Lower inspection views keep both the grille and the cab in shot.
  const height = exhibit.kind === 'rig' ? (narrow ? 1.24 : 1.07) : (narrow ? 2.05 : 1.91);
  return { look: [centreX, target, centreZ] as [number, number, number],
    position: [centreX - Math.sign(x) * 2.08 * fit, target + height * fit,
      centreZ + Math.sign(z) * (narrow ? 4.04 : 3.86) * fit] as [number, number, number] };
}

/** A cropped phone stand has few pixels for tyre lettering and grilles.
 * Increase sampling for a selected exhibit, within a fixed canvas budget. */
export function tourPixelRatio(focused: boolean, width: number, height: number, density: number) {
  const limit = Math.sqrt(1_920_000 / Math.max(1, width * Math.min(height, 940)));
  if (!focused) return Math.min(limit, 1.25, Math.max(1, density));
  return Math.min(limit, 2, Math.max(width <= 650 ? 1.5 : 1.15, density));
}
