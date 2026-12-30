import { Box3, Vector3, type Camera } from 'three';
import type { PartRecord } from './load-parts-tractor';

const primary = new Set(['engine', 'cab', 'engine_hood', 'wheel_fl', 'wheel_rr', 'gearbox',
  'battery_box', 'three_point_hitch', 'steering_wheel', 'gps_antenna', 'body_shell', 'roof_cap']);

export function buildLeaders(records: PartRecord[]) {
  const box = new Box3();
  return records.map(record => {
    record.object.updateWorldMatrix(true, false);
    const point = box.setFromObject(record.object).getCenter(new Vector3());
    // The two T70 enclosures share a catalogue entry. The empty gap
    // between them is not a useful anchor for the parts label.
    if (record.partId === 'battery_box') point.z = box.max.z - .01;
    return { record, point };
  });
}

type Anchor = { x: number; y: number; index: number; priority: boolean; width: number };

/** Keep names in screen space. Reserve the two status strips and the centre
 * of the machine. Only show a few names per side, respecting reading order.
 * Every part remains available by hovering, tapping or the full parts list. */
export function placeLabels(anchors: Anchor[], width: number, height: number) {
  const compact = width < 520;
  const top = compact ? 100 : 80, bottom = height - (compact ? 90 : 106);
  const max = Math.min(compact ? 4 : 7, Math.floor((bottom - top) / 32));
  if (max < 1) return [];
  const placed: (Anchor & { left: boolean; row: number })[] = [];
  for (const left of [true, false]) {
    const candidates = anchors.filter(a => (a.x < width / 2) === left &&
      (left ? a.x : width - a.x) > a.width + 26 && a.y > 0 && a.y < height)
      .sort((a, b) => Number(b.priority) - Number(a.priority) || a.index - b.index)
      .slice(0, max).sort((a, b) => a.y - b.y);
    let next = top;
    for (const [index, anchor] of candidates.entries()) {
      const end = bottom - (candidates.length - index - 1) * 32;
      const row = Math.min(Math.max(anchor.y, next), end);
      placed.push({ ...anchor, left, row });
      next = row + 32;
    }
  }
  return placed;
}

const point = new Vector3();

/** Write the annotations only for frames actually submitted to WebGL. */
export function drawCallouts(svg: SVGSVGElement, anchors: ReturnType<typeof buildLeaders>,
  camera: Camera, width: number, height: number) {
  const groups = Array.from(svg.children) as SVGGElement[];
  const points: Anchor[] = [];
  groups.forEach((group, index) => {
    const target = anchors[Number(group.dataset.index)];
    if (!target) return;
    point.copy(target.point).project(camera);
    if (!Number.isFinite(point.z) || Math.abs(point.z) > 1) return;
    const text = group.lastElementChild as SVGTextElement;
    if (!group.dataset.width) group.dataset.width = String(Math.ceil(text.getComputedTextLength()));
    points.push({ x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2, index,
      priority: primary.has(target.record.partId), width: Number(group.dataset.width) });
  });
  for (const group of groups) group.style.visibility = 'hidden';
  for (const { index, left, row, x, y, width: length } of placeLabels(points, width, height)) {
    const group = groups[index];
    const [line, dot, label] = group.children;
    const start = left ? 12 : width - 12, end = start + (left ? 1 : -1) * (length + 6);
    group.style.visibility = 'visible';
    label.setAttribute('text-anchor', left ? 'start' : 'end');
    label.setAttribute('transform', 'translate(' + start + ' ' + row + ')');
    dot.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
    line.setAttribute('d', 'M' + x + ' ' + y + ' L' + (end * .6 + x * .4) + ' ' + row + ' H' + end);
  }
}
