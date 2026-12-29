import type { PointColumns } from '@/features/knowledge/point-index';
import { titleAt } from '../../features/knowledge/point-titles';
import { yieldGraph } from '../../features/knowledge/yield-graph';
import { focusRadius, lensScale, projectFocus } from './cloud-lens';
import type { Focus, XY } from './hand-focus';

function hash(value: string) {
  let n = 2166136261;
  for (let i = 0; i < value.length; i++) n = Math.imul(n ^ value.charCodeAt(i), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return (n ^ n >>> 15) >>> 0;
}

// The two light cycles depend on the point's position, never on the
// camera. Store their initial angles as 1/256 turns for both renderers.
export const PHASE_STEPS = 128 / Math.PI;
function setPhases(phases: Uint8Array, positions: Float32Array, index: number) {
  const offset = index * 3;
  const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
  const wave = 2 * Math.atan2(y, x) - 7.1 * Math.sqrt(Math.hypot(x, y, z)) + z * 2;
  const sparkle = x * 87 + y * 151 + z * 59;
  phases[index * 2] = Math.round(wave * PHASE_STEPS);
  phases[index * 2 + 1] = Math.round(sparkle * PHASE_STEPS);
}

export function pointPhases(positions: Float32Array) {
  const count = positions.length / 3;
  const phases = new Uint8Array(count * 2);
  for (let i = 0; i < count; i++) setPhases(phases, positions, i);
  return phases;
}

const tau = 2 * Math.PI;
type Slot = readonly [x: number, y: number, z: number, radius: number];
const slots: Slot[] = [
  [0, .03, .08, 1.5], [-2.02, .75, .43, .66], [2.09, -.75, -.34, .61],
  [1.98, .79, .32, .47], [-2.08, -.78, -.43, .46],
];

export function rankedGroups(groups: readonly PointColumns[]) {
  return groups.filter(group => group.ids.length).sort((a, b) =>
    b.ids.length - a.ids.length || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

/** Large groups occupy separate spirals. Smaller ones lie along an outer
 * ellipse. The order of the columns still exactly matches picking and search.
 * Each collection has its own ranking so hiding it never shifts the other. */
function* layoutBlocks(groups: readonly PointColumns[], isolate: boolean) {
  const count = groups.reduce((n, group) => n + group.ids.length, 0);
  const position = new Float32Array(count * 3);
  const tints = new Uint8Array(count * 3);
  const phases = new Uint8Array(count * 2);
  const anchors = new Map<PointColumns, Slot>();
  const ranks = new Map<PointColumns, number>();
  for (const collection of ['archive', 'learning'] as const) {
    rankedGroups(groups.filter(g => g.collection === collection)).forEach((g, i) => ranks.set(g, i));
  }
  let at = 0, state = 1;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  for (const group of groups) {
    const archive = group.collection === 'archive';
    const rank = ranks.get(group) ?? 0;
    const phase = hash(group.label) / 4294967296;
    const orbit = !archive && !isolate;
    const satellite = !orbit && rank >= slots.length;
    const angle = (rank - slots.length) * 2.39996 + .52;
    const anchor: Slot = satellite
      ? [Math.cos(angle) * 2.78, Math.sin(angle) * 1.38, .48 * Math.sin(3 * angle), .09 + phase * .12]
      : slots[rank] ?? slots[0];
    const [cx, cy, cz, size] = anchor;
    if (!orbit && !satellite) anchors.set(group, anchor);
    const tilt = rank === 0 ? .63 : .32 + phase * .95;
    const sin = Math.sin(tilt), cos = Math.cos(tilt);
    const spin = rank === 0 ? .24 : (phase - .5) * 1.6;
    const sx = Math.sin(spin), sy = Math.cos(spin);
    for (const id of group.ids) {
      state = hash(id) || 1;
      const family = random();
      const dust = family < .13;
      // Thin, bright lanes sit inside the softer arms. They share their
      // geometry and colours with picking, filtering and the 2D fallback.
      const strand = family > .74;
      const arm = Math.floor(random() * 4);
      const wave = random();
      const r = dust ? Math.sqrt(wave) * 1.24 : .034 + wave ** .86;
      const offset = (random() + random() + random() - 1.5) * (strand ? .019 : .31);
      const a = dust ? tau * random() :
        arm * tau / 4 + 5.6 * Math.sqrt(r) + .82 * r + offset + (strand ? (Math.floor(random() * 5) - 2) * .126 : 0);
      const ax = Math.cos(a) * r, ay = Math.sin(a) * r;
      const depth = dust ? .8 : strand ? .055 : .13 + .19 * (1 - r);
      const az = (random() + random() + random() - 1.5) * depth + .11 * Math.sin(a * 3 + r) * r;
      if (orbit) {
        // The warm orbits are learning entries. No synthetic background stars.
        const theta = random() * tau;
        const lane = Math.floor(phase * 5) - 2;
        const radius = 1.93 + .19 * lane + (dust ? .48 : .036) * offset;
        position[at] = Math.cos(theta) * radius;
        position[at + 1] = Math.sin(theta) * (1.3 - lane * .08) + lane * .18 * Math.cos(theta);
        position[at + 2] = Math.sin(theta) * .99 + lane * .32;
      } else {
        const yy = ay * cos - az * sin;
        position[at] = cx + (ax * sy - yy * sx) * size;
        position[at + 1] = cy + (ax * sx + yy * sy) * size;
        position[at + 2] = cz + (ay * sin * 1.22 + az * cos) * size;
      }
      const shimmer = strand && !orbit ? .34 : 0;
      const ice = Math.min(1, random() ** 4 * .88 + shimmer + .84 * Math.max(0, 1 - r * 3));
      const hue = rank === 0 ? .5 + .5 * Math.cos(a + r * .9) : rank % 2;
      tints[at] = archive ? Math.min(255, 25 + 88 * hue + ice * 183) : 255;
      tints[at + 1] = archive ? Math.min(255, 254 - 103 * hue + ice * 143) : 167 + ice * 69;
      tints[at + 2] = archive ? 234 + 21 * hue : 67 + ice * 95;
      setPhases(phases, position, at / 3);
      at += 3;
      if ((at & 4095) === 0) yield;
    }
  }
  return { position, tints, phases, count, anchors };
}


export function cloudSpace(groups: readonly PointColumns[], isolate = false) {
  const blocks = layoutBlocks(groups, isolate);
  let result = blocks.next();
  while (!result.done) result = blocks.next();
  return result.value;
}

// A renderer switch may reuse this exact immutable selection. Never keep
// positions alive independently of their groups, or cache a partial layout.
const layouts = new WeakMap<readonly PointColumns[], ReturnType<typeof cloudSpace>>();

export async function prepareCloudSpace(groups: readonly PointColumns[], signal: AbortSignal) {
  signal.throwIfAborted();
  const cached = layouts.get(groups);
  if (cached) return cached;
  const blocks = layoutBlocks(groups, groups.every(g => g.collection === 'learning'));
  let start = performance.now();
  for (;;) {
    const result = blocks.next();
    if (result.done) {
      layouts.set(groups, result.value);
      return result.value;
    }
    if (performance.now() - start >= 8) {
      await yieldGraph();
      signal.throwIfAborted();
      start = performance.now();
    }
  }
}

export interface CloudHit extends XY {
  id: string;
  title: string;
  label: string;
  collection: PointColumns['collection'];
  labelX: number;
  labelY: number;
}

/** Project into the very same CSS pixels as the renderer, including its
 * lens. Keep a bounded set of nearest entries without allocating per point.
 * This runs only on selection or when the user's aim settles. */
export function cloudHits(groups: readonly PointColumns[], positions: Float32Array, m: readonly number[],
  width: number, height: number, target: XY, focus: Focus | undefined, limit: number, tolerance: number): CloudHit[] {
  const hits: Array<{ index: number; distance: number; depth: number; x: number; y: number }> = [];
  const anchor = projectFocus(target, width, height, focus, true);
  const zoom = focus?.zoom ?? 1;
  const radius = focusRadius(width, height);
  const cx = (focus?.x ?? .5) * width, cy = (focus?.y ?? .5) * height;
  const centred = target.x === cx && target.y === cy;
  // At the centre the inverse image of the search disc is another disc.
  // Off centre, use a conservative bound and test in displayed pixels.
  const threshold = tolerance * (centred ? lensScale(tolerance ** 2, radius, 1 / zoom) : zoom);
  let max = tolerance * tolerance;
  for (let j = 0; j < positions.length; j += 3) {
    const x = positions[j], y = positions[j + 1], z = positions[j + 2];
    const depth = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (depth < .1 || depth >= 30) continue;
    const sx = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / depth) * width * .5;
    if (Math.abs(sx - anchor.x) > threshold || sx < 0 || sx > width) continue;
    const sy = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth) * height * .5;
    if (Math.abs(sy - anchor.y) > threshold || sy < 0 || sy > height) continue;
    const dx = sx - cx, dy = sy - cy;
    const scale = lensScale(dx * dx + dy * dy, radius, zoom);
    const px = cx + dx * scale, py = cy + dy * scale;
    if (px < 0 || px > width || py < 0 || py > height) continue;
    const distance = (px - target.x) ** 2 + (py - target.y) ** 2;
    if (distance > max) continue;
    let at = hits.length;
    while (at && (hits[at - 1].distance > distance ||
      hits[at - 1].distance === distance && hits[at - 1].depth > depth)) at--;
    if (at >= limit) continue;
    hits.splice(at, 0, { index: j / 3, distance, depth, x: px / width, y: py / height });
    if (hits.length > limit) hits.pop();
    if (hits.length === limit) max = hits[limit - 1].distance;
  }
  // Numbered leader lines avoid obscuring several close neighbours.
  const right = target.x < width / 2;
  const offset = Math.min(92, width * .29);
  const margin = Math.min(height / 2, 22 + 16 * (hits.length - 1));
  const middle = Math.max(margin, Math.min(target.y, height - margin));
  const sorted = [...hits].sort((a, b) => a.y - b.y);
  return hits.map(hit => {
    let { index } = hit;
    const { x, y } = hit;
    const labelX = (target.x + (right ? offset : -offset)) / width;
    const labelY = (middle + (sorted.indexOf(hit) - (hits.length - 1) * .5) * 28) / height;
    for (const group of groups) {
      if (index < group.ids.length) return {
        id: group.ids[index], title: titleAt(group.titles, index)!, label: group.label, collection: group.collection, x, y, labelX, labelY,
      };
      index -= group.ids.length;
    }
    throw new RangeError('Point index outside the current revision');
  });
}
