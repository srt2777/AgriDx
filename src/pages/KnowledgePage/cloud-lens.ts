import type { Focus, XY, Aim } from './hand-focus';
import { maxFocusZoom } from './hand-focus';

export function focusRadius(width: number, height: number) {
  return Math.min(245, .42 * Math.min(width, height));
}

export function normalizedFocus(x: number, y: number, zoom: number): Focus {
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)),
    zoom: Math.min(maxFocusZoom, Math.max(1, zoom)) };
}

/** A monotone radial lens. The centre, outer boundary and all exterior
 * points stay fixed. Reciprocal zoom gives its exact inverse for picking. */
export function lensScale(d2: number, radius: number, zoom: number) {
  if (d2 >= radius * radius || zoom === 1) return 1;
  return zoom / (1 + (zoom - 1) * Math.sqrt(d2) / radius);
}

export function projectFocus(point: XY, width: number, height: number, focus?: Focus, inverse = false): XY {
  if (!focus || focus.zoom === 1) return point;
  const x = focus.x * width, y = focus.y * height;
  const dx = point.x - x, dy = point.y - y;
  const scale = lensScale(dx * dx + dy * dy, focusRadius(width, height), inverse ? 1 / focus.zoom : focus.zoom);
  return { x: x + dx * scale, y: y + dy * scale };
}

/** Integrate actual screen travel, never time or a synthetic inertia tail.
 * A deliberate fast pointing swipe engages rotation. A closed fist drags
 * even at low speed. Unfolding the hand always stops the orbit. */
export function createHandOrbit() {
  let last: Aim | undefined;
  let lastTime = 0;
  let swiping = false;
  let fastFrames = 0;
  let pendingX = 0, pendingY = 0;
  const clear = () => {
    swiping = false;
    fastFrames = pendingX = pendingY = 0;
  };
  function move(aim: Aim | undefined, now: number) {
    const before = last, dt = Math.max(8, now - lastTime);
    lastTime = now;
    last = aim;
    if (!before || !aim || aim.held || before.held || aim.mode !== before.mode || aim.mode === 'spread' || dt > 140) {
      clear();
      return;
    }
    let x = aim.x - before.x, y = aim.y - before.y;
    if (aim.mode === 'point') {
      const speed = Math.hypot(x, y) * 1000 / dt;
      if (speed < (swiping ? .35 : 1.05)) { clear(); return; }
      if (!swiping) {
        if (x * pendingX + y * pendingY < 0) clear();
        pendingX += x;
        pendingY += y;
        if (++fastFrames < 2 || Math.hypot(pendingX, pendingY) < .085) return;
        swiping = true;
        x = pendingX;
        y = pendingY;
      }
    }
    if (x || y) return { x: x * Math.PI * 1.6, y: y * Math.PI * .72 };
  }
  return { move };
}

/** The embedded-browser observer fallback reports changes only. A canvas
 * may be already visible when React attaches it and never change size. */
export function observeCloudSize(canvas: HTMLCanvasElement, apply: (width: number, height: number) => void) {
  let lastWidth = 0, lastHeight = 0;
  function measure({ width, height }: Pick<DOMRectReadOnly, 'width' | 'height'>) {
    if (width <= 0 || height <= 0 || (width === lastWidth && height === lastHeight)) return;
    lastWidth = width;
    lastHeight = height;
    apply(width, height);
  }
  measure(canvas.getBoundingClientRect());
  const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
  observer.observe(canvas);
  return () => observer.disconnect();
}
