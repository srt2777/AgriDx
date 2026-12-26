/** Pinch travel changes the scale immediately on touch. Keeping the tips
 * apart or together adds time-based zoom. A neutral gap holds the result. */
export const maxFocusZoom = 16;
export const directSpreadZoom = 6;
export type ZoomDirection = 'in' | 'out' | 'hold';

export function createPinchZoom(initial: number) {
  const bounded = (v: number) => Math.min(maxFocusZoom, Math.max(1, v));
  let zoom = bounded(initial);
  let direction: ZoomDirection = 'hold';
  let since = 0;
  let last = -Infinity;
  function pause() {
    direction = 'hold';
    last = -Infinity;
  }
  function step(gap: number, time: number, ratio = 1) {
    // A pair of touch contacts can arrive in the same timer tick. Each
    // contributes its own travel ratio, but the dwell clock advances once.
    if (!Number.isFinite(time) || time < last || (time === last && ratio === 1) ||
        !Number.isFinite(gap) || gap < 0 || !(ratio > 0 && Number.isFinite(ratio)))
      return { zoom, direction };
    const next = gap >= .65 || (direction === 'in' && gap >= .54) ? 'in'
      : gap <= .24 || (direction === 'out' && gap <= .32) ? 'out' : 'hold';
    if (next !== direction || time - last > 220) {
      since = time;
      direction = next;
    }
    // Integrate a 120 ms dwell plus a 360 ms speed ramp analytically.
    // Short transitions through the opposite pose add no counter-zoom.
    const area = (now: number) => {
      const t = Math.max(0, now - since - 120);
      return t < 360 ? t * t / 720 : t - 180;
    };
    const delta = direction === 'hold' ? 0 : (area(time) - area(last)) * (direction === 'in' ? 1 : -1);
    // Dwell belongs to the previous interval. Clamp it before applying
    // travel, so time spent at a limit cannot resist the first return move.
    zoom = bounded(bounded(zoom * Math.exp(.00084 * delta)) * ratio);
    last = time;
    return { zoom, direction };
  }
  return { step, pause };
}
