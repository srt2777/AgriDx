/** The renderer supplies CSS pixels, independent of its dynamic resolution.
 * Keep enough space for the toolbar above and the photo button below.
 * A stationary point keeps its current side through small oscillations. */
export type ProjectedPoint = { x: number; y: number; width: number; height: number };
export function captionPosition(p: ProjectedPoint, width: number, height: number, above?: boolean) {
  const narrow = p.width < 500;
  const top = narrow ? 53 : 63;
  const bottom = p.height - (narrow ? 50 : 62);
  const right = p.width - (narrow ? 7 : 65);
  const before = p.y - height - 17;
  const after = p.y + 17;
  const up = before >= top && (above ?? true) || after + height > bottom && before - top > bottom - after - height;
  const left = Math.max(7, Math.min(p.x - width * .5, right - width));
  const y = Math.max(top, Math.min(up ? before : after, bottom - height));
  return { above: up, x: left - p.x, y: y - p.y };
}

export function bindMarker(pin: HTMLDivElement | null, signal: AbortSignal) {
  const label = pin?.querySelector('span');
  if (!pin || !label) return () => {};
  let position: ProjectedPoint | undefined;
  let above: boolean | undefined;
  let width = 0, height = 0;
  function moveLabel() {
    if (!position || !width || !height || signal.aborted) return;
    const next = captionPosition(position, width, height, above);
    above = next.above;
    label!.style.transform = 'translate3d(' + next.x + 'px,' + next.y + 'px,0)';
    label!.style.visibility = 'visible';
  }
  // Measure only when language, text or viewport changes. Never read layout
  // between renderer writes on each tick of the exploded-view animation.
  const observer = new ResizeObserver(([entry]) => {
    if (signal.aborted || !entry) return;
    width = entry.borderBoxSize?.[0]?.inlineSize ?? label.offsetWidth;
    height = entry.borderBoxSize?.[0]?.blockSize ?? label.offsetHeight;
    moveLabel();
  });
  observer.observe(label);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return (p?: ProjectedPoint) => {
    if (signal.aborted) return;
    position = p;
    if (pin.hidden === !!p) pin.hidden = !p;
    if (!p) { above = undefined; return; }
    pin.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0) translate(-50%,-50%)';
    moveLabel();
  };
}
