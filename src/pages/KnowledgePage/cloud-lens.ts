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
  let grip: Aim | undefined;
  let dragTime = -Infinity;
  // Motion is measured in video time. A short history bridges a frame
  // where a finger slowed or the camera delivered the same position twice.
  // Store only displacements, never frames or an extrapolated release speed.
  const trail: { x: number; y: number; start: number }[] = [];
  const clear = () => {
    swiping = false;
    trail.length = 0;
    grip = undefined;
    dragTime = -Infinity;
  };
  function move(aim: Aim | undefined, now: number) {
    if (!Number.isFinite(now) || (last && now <= lastTime)) return;
    const before = last, start = lastTime, dt = Math.max(8, now - start);
    lastTime = now;
    last = aim;
    if (!before || !aim || aim.held || before.held || aim.mode !== before.mode || aim.mode === 'spread' || dt > 160) {
      clear();
      return;
    }
    let x = aim.x - before.x, y = aim.y - before.y;
    if (aim.mode === 'palm') {
      // Ignore tremor on closing the fist or after a pause. Accumulate
      // movement from the anchor so a slow intentional drag retains its arc.
      if (now - dragTime > 140) {
        grip ??= before;
        x = aim.x - grip.x;
        y = aim.y - grip.y;
        if (Math.hypot(x, y) < .009) return;
        grip = undefined;
      }
      if (x || y) dragTime = now;
    } else {
      const speed = Math.hypot(x, y) * 1000 / dt;
      if (swiping) {
        if (speed < .35) { clear(); return; }
      } else {
        while (trail.length && (now - trail[0].start > 220 || trail.length >= 4)) trail.shift();
        if (speed < .35) return;
        const previous = trail.at(-1);
        if (previous && (x * previous.x + y * previous.y <= 0 ||
            Math.abs(x * previous.y - y * previous.x) > 1.7 * (x * previous.x + y * previous.y))) clear();
        trail.push({ x, y, start });
        // Require two coherent displacements. Try the most recent motion first,
        // so the slow approach does not dilute the start of a fast swipe.
        for (let i = trail.length - 2; i >= 0; i--) {
          x += trail[i].x;
          y += trail[i].y;
          const distance = Math.hypot(x, y);
          if (distance >= .085 && distance * 1000 >= 1.05 * (now - trail[i].start)) {
            swiping = true;
            trail.length = 0;
            break;
          }
        }
        if (!swiping) return;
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
