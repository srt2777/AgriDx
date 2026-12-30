export interface LabelPoint {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The antenna and two perception units can project to the same pixel.
 * Keep the tappable names apart even when the dots coincide. Join them
 * in vertical order to the closest side of the projected group.
 */
export function partLabels(points: LabelPoint[], width: number, height: number, locator = false) {
  if (!points.length) return [];
  const compact = width < 680;
  const portrait = !locator && compact && height > width * 1.24;
  // The wheel centres are below the bonnet and glazing. Run their leaders
  // downwards on a phone so that the lines never traverse the entire cab.
  if (portrait && height >= 560 && points.some(p => p.id === 'front' || p.id === 'rear')) {
    const result = [];
    for (const lower of [false, true]) {
      const pair = points.filter(p => (p.id === 'front' || p.id === 'rear') === lower)
        .sort((a, b) => a.x - b.x);
      for (const [index, p] of pair.entries()) {
        const left = pair.length > 1 ? index === 0 : p.x < width / 2;
        const center = left ? 12 + p.width / 2 : width - 12 - p.width / 2;
        const row = lower ? Math.min(height * .73, height - 128 - p.height / 2)
          : Math.max(height * .31, 123 + p.height / 2);
        result.push({ ...p, center, row, end: center + (left ? .38 : -.38) * p.width });
      }
    }
    return result;
  }
  const ordered = [...points].sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  const split = ordered.length === 1 && ordered[0].x > width / 2 ? 0 : Math.ceil(ordered.length / 2);
  const result: (LabelPoint & { center: number; row: number; end: number })[] = [];
  for (const left of [true, false]) {
    const group = (left ? ordered.slice(0, split) : ordered.slice(split)).sort((a, b) => a.y - b.y);
    if (!group.length) continue;
    const widest = Math.max(...group.map(p => p.width));
    const gap = locator ? 7 : compact ? 12 : 16;
    const block = group.reduce((n, p) => n + p.height + gap, -gap);
    const top = locator ? 64 : height > 320 ? 68 : 5;
    const bottom = height - (locator ? 70 : height > 460 ? 132 : 8);
    const anchorY = (group[0].y + group[group.length - 1].y) / 2;
    const middle = portrait ? Math.min(anchorY, .27 * height) : anchorY;
    const side = locator ? width / 2 : Math.min(width * .4, height * .49);
    const farX = left ? Math.min(...group.map(p => p.x)) : Math.max(...group.map(p => p.x));
    const rail = left
      ? Math.max(widest + 9, Math.min(farX - 20, width / 2 - side))
      : Math.min(width - widest - 9, Math.max(farX + 20, width / 2 + side));
    let next = Math.max(top, Math.min(middle - block / 2, bottom - block));
    for (const p of group) {
      const center = rail + (left ? -.5 : .5) * p.width;
      const row = next + p.height / 2;
      result.push({ ...p, center, row, end: rail });
      next += p.height + gap;
    }
  }
  return result;
}
