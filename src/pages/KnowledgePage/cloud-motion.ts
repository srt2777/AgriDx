import type { XY } from './hand-focus';

/** Estimate the tail from the last real movement. Integrate in time, not
 * frames. An active grip or a fresh pointer can interrupt it immediately. */
export function createCloudGlide() {
  let last = -Infinity;
  let dx = 0, dy = 0, progress = 0;
  function clear() { last = -Infinity; dx = dy = progress = 0; }
  function push(x: number, y: number, now: number) {
    const interval = now - last;
    const dt = interval > 135 ? 32 : Math.max(12, interval);
    const length = Math.hypot(x, y);
    if (!Number.isFinite(length) || length / dt < .0002) { clear(); return; }
    // At most 2.6 degrees in total, even after a very fast swipe.
    const gain = Math.min(.045 / length, 12 / dt);
    dx = x * gain;
    dy = y * gain;
    progress = 0;
    last = now;
  }
  function advance(now: number): XY | undefined {
    if (!dx && !dy) return;
    const ms = now - last - 48;
    if (ms > 420) { clear(); return; }
    if (ms <= 0) return;
    const next = 1 - Math.exp(-ms / 105);
    if (next <= progress) return;
    const delta = next - progress;
    progress = next;
    return { x: dx * delta, y: dy * delta };
  }
  return { push, advance, clear, pending: () => !!(dx || dy) };
}
