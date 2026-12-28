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

/** The cloud uses Three's XYZ Euler order. Undo roll in screen space,
 * align the point to the optical axis and take the shorter orbit. */
export function selectedView(point: { x: number; y: number; z: number }, pose: { y: number; z: number }) {
  const c = Math.cos(pose.z), s = Math.sin(pose.z);
  const horizontal = c * point.x - s * point.y;
  const vertical = s * point.x + c * point.y;
  const radial = Math.hypot(horizontal, point.z);
  const delta = Math.atan2(-horizontal, point.z) - pose.y;
  return {
    x: Math.atan2(vertical, radial),
    y: pose.y + Math.atan2(Math.sin(delta), Math.cos(delta)),
    radius: Math.hypot(vertical, radial),
  };
}

/** Smooth acceleration and a zero-velocity stop. Uses elapsed time so a
 * slow software canvas and a fast GPU reach the same endpoint. */
export function viewProgress(elapsed: number) {
  const t = Math.max(0, Math.min(1, elapsed / 680));
  return t * t * (3 - 2 * t);
}
