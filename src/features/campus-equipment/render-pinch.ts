type PictureBox = Pick<DOMRect, 'width' | 'height' | 'left' | 'top'>;
type Point = { x: number; y: number };
export type RenderPinch = { scale: number; detail: Point; target: Point };

function gesture(touches: TouchList) {
  const [a, b] = [touches[0], touches[1]];
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

// Retain the same point of the machine below the moving midpoint. Work in
// units of the fitted image, so rotating the phone can't leave a fixed width.
export function startPinch(
  frame: PictureBox, photo: PictureBox, fit: number, start: ReturnType<typeof gesture>, resolution: number,
) {
  const fitted = Math.min(frame.width * fit / 100, frame.height / .69);
  if (!fitted || !photo.width || !photo.height || start.span < 8) return;
  const ceiling = Math.max(photo.width, 2 * fitted, resolution);
  const within = (n: number) => Math.max(0, Math.min(1, n));
  const detail = { x: within((start.x - photo.left) / photo.width), y: within((start.y - photo.top) / photo.height) };
  return ({ x, y, span }: ReturnType<typeof gesture>): RenderPinch => ({
    scale: Math.max(1, Math.min(ceiling, photo.width * span / start.span) / fitted),
    detail,
    target: { x: x - frame.left, y: y - frame.top },
  });
}

/** Leave single-finger scrolling native. Handle two touches only when both
 * start inside the photo viewport, leaving the rest of the page zoomable. */
export function watchRenderPinch(area: HTMLElement, photo: HTMLElement, fit: number, update: (v: RenderPinch) => void) {
  let pinch: ReturnType<typeof startPinch>;
  function reset() { pinch = undefined; }
  function begin(event: TouchEvent) {
    reset();
    if (event.touches.length !== 2 || !event.cancelable ||
        !Array.from(event.touches).every(t => area.contains(t.target as Node))) return;
    const frame = area.getBoundingClientRect();
    const images = photo.querySelectorAll('img');
    const resolution = images[images.length - 1]?.naturalWidth || 1920;
    pinch = startPinch(frame, photo.getBoundingClientRect(), fit, gesture(event.touches), resolution);
    if (pinch) event.preventDefault();
  }
  function move(event: TouchEvent) {
    if (!pinch || event.touches.length !== 2 || !event.cancelable) return;
    event.preventDefault();
    update(pinch(gesture(event.touches)));
  }
  area.addEventListener('touchstart', begin, { passive: false });
  area.addEventListener('touchmove', move, { passive: false });
  area.addEventListener('touchend', reset);
  area.addEventListener('touchcancel', reset);
  window.addEventListener('resize', reset);
  return () => {
    area.removeEventListener('touchstart', begin);
    area.removeEventListener('touchmove', move);
    area.removeEventListener('touchend', reset);
    area.removeEventListener('touchcancel', reset);
    window.removeEventListener('resize', reset);
  };
}
