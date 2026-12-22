import type { PointColumns } from '@/features/knowledge/point-index';
import { focusRadius, lensScale, projectFocus } from './cloud-lens';
import type { Focus, XY } from './hand-focus';

function hash(value: string) {
  let n = 2166136261;
  for (let i = 0; i < value.length; i++) n = Math.imul(n ^ value.charCodeAt(i), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return (n ^ n >>> 15) >>> 0;
}

/** Stable identity-based layout. Stream and colour are independent of
 * insertion order. Each position is an indexed entry, including the halo. */
export function cloudSpace(groups: readonly PointColumns[]) {
  const count = groups.reduce((n, group) => n + group.ids.length, 0);
  const position = new Float32Array(count * 3);
  const tints = new Uint8Array(count * 3);
  const tau = Math.PI * 2;
  let at = 0, state = 1;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  for (const group of groups) {
    const archive = group.collection === 'archive';
    const phase = hash(group.label) / 4294967296;
    for (const id of group.ids) {
      state = hash(id) || 1;
      const u = random(), family = random();
      const arm = Math.floor(random() * 6);
      const thread = Math.floor(random() * 4);
      // Six bending streams with smaller filaments and a sparse outer shell.
      const shell = family < .13;
      const spread = (random() + random() + random() - 1.5);
      const r = .045 + Math.pow(u, .73) * (shell ? 1.73 : 1.53);
      const angle = tau * (arm / 6 + phase * .072) + 3.78 * Math.pow(r, .81) +
        .092 * thread + spread * (shell ? 2.2 : family < .46 ? .46 : .095);
      const elevation = shell ? .60 : .075 + .105 * (1 - u);
      const bend = r * (.09 * Math.sin(2 * angle + 2.7 * r) + .044 * Math.sin(r * 6.7 + thread * 1.44));
      position[at] = Math.cos(angle) * r;
      position[at + 1] = bend + (random() + random() - 1) * elevation;
      position[at + 2] = Math.sin(angle) * r;
      const shine = random();
      // Cyan to glacial blue for archived evidence, warm gold for learning.
      tints[at] = archive ? 34 + 128 * shine + 86 * (1 - u) : 255;
      tints[at + 1] = archive ? 120 + 105 * shine + 27 * (1 - u) : 131 + 91 * shine;
      tints[at + 2] = archive ? 245 + shine * 10 : 42 + 48 * shine;
      at += 3;
    }
  }
  return { position, tints, count };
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
        id: group.ids[index], title: group.titles[index], label: group.label, collection: group.collection, x, y, labelX, labelY,
      };
      index -= group.ids.length;
    }
    throw new RangeError('Point index outside the current revision');
  });
}
