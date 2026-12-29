export { exhibitDimensions, type Dimension } from '../../../shared/equipment-reference';

/** Keep the guide tied to the current WebGL frame, including while dragging.
 * When both points project onto one spot, hide it until the next valid pose. */
export function drawDimension(svg: SVGSVGElement, x1: number, y1: number, x2: number, y2: number, width: number, height: number) {
  const dx = x2 - x1, dy = y2 - y1;
  const span = Math.hypot(dx, dy);
  if (!Number.isFinite(span) || span < 32 || Math.min(x1, y1, x2, y2, width - x1, width - x2, height - y1, height - y2) < 3) {
    svg.style.opacity = '0';
    return;
  }
  const tx = 7 * dy / span, ty = -7 * dx / span;
  const sx = Math.max(51, Math.min(width - 51, (x1 + x2) / 2));
  const sy = Math.max(35, Math.min(height - 30, (y1 + y2) / 2));
  svg.firstElementChild?.setAttribute('d', 'M' + x1 + ',' + y1 + 'L' + x2 + ',' + y2 +
    'M' + (x1 - tx) + ',' + (y1 - ty) + 'l' + 2 * tx + ',' + 2 * ty +
    'M' + (x2 - tx) + ',' + (y2 - ty) + 'l' + 2 * tx + ',' + 2 * ty);
  svg.lastElementChild?.setAttribute('transform', 'translate(' + sx + ' ' + sy + ')');
  svg.style.opacity = '1';
}
