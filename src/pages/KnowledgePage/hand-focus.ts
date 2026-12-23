/** Positions use fractions of the unmirrored camera frame on input,
 * and fractions of the graph viewport on output. */
export type XY = { x: number; y: number };
export type HandSample = {
  palm: XY;
  joints?: XY[];
  tip?: XY;
  fingers: number;
  openness: number;
  quality: number;
};
export type Focus = XY & { zoom: number };
export type Aim = Focus & { mode: 'point' | 'spread' | 'palm'; held: boolean };
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(n, b));
const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
const blend = (v: number, target: number, alpha: number) => v + alpha * (target - v);

/** The frame outline in the camera preview marks the reachable screen.
 * Leave space for the edges of a real hand, especially above the palm. */
export const trackingArea = { left: .16, top: .15, width: .68, height: .64 };
export function graphPosition(p: XY, mirror = true): XY {
  const { left, top, width, height } = trackingArea;
  return { x: clamp(((mirror ? 1 - p.x : p.x) - left) / width), y: clamp((p.y - top) / height) };
}
export const maxFocusZoom = 6;
export const holdMs = 210;
export const frameTimeoutMs = 1200;
const alpha = (dt: number, hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));

/** Variable-rate One Euro filter (Casiez, Roussel & Vogel, 2012).
 * Share one cutoff across x/y so diagonal strokes keep their direction.
 * Use a separate speed and dead band for finger spread. */
export function createHandFocus() {
  let last: number | undefined;
  let raw: XY | undefined;
  let filtered: XY | undefined;
  let shown: Aim | undefined;
  let outlier: XY | undefined;
  let vx = 0, vy = 0, extent = 0, previousExtent = 0;
  let offset: XY = { x: 0, y: 0 };
  let nextMode: Aim['mode'] | undefined;
  let possibleOcclusion = false;

  function reset() {
    last = raw = filtered = shown = outlier = nextMode = undefined;
    possibleOcclusion = false;
    vx = vy = extent = previousExtent = 0;
    offset = { x: 0, y: 0 };
  }
  function hold(now: number): Aim | undefined {
    if (last !== undefined && now - last <= holdMs && shown) return { ...shown, held: true };
    reset();
  }
  function update(sample: HandSample | undefined, now: number, mirror = true): Aim | undefined {
    if (!Number.isFinite(now) || (last !== undefined && now <= last)) return shown;
    if (!sample || sample.quality < .56 ||
        ![sample.quality, sample.palm.x, sample.palm.y, sample.openness, sample.fingers,
          sample.tip?.x ?? 0, sample.tip?.y ?? 0].every(Number.isFinite)) {
      nextMode = outlier = undefined;
      possibleOcclusion = false;
      return hold(now);
    }
    // A late video callback still contains a hand. Slow software rendering
    // must not be mistaken for evidence that it left the frame.
    if (last !== undefined && now - last > frameTimeoutMs) reset();
    const palm = graphPosition(sample.palm, mirror);
    const mode = sample.fingers === 1 && sample.tip ? 'point'
      : sample.fingers >= 2 ? 'spread' : 'palm';
    const switching = shown && shown.mode !== mode;
    // Confirm pose changes on consecutive frames. Never chase the tallest
    // fingertip as a pointing hand unfolds. Rebase subsequent palm movement.
    if (switching && nextMode !== mode) {
      nextMode = mode;
      return { ...shown!, held: true };
    }
    nextMode = undefined;
    const origin = mode === 'point' ? graphPosition(sample.tip!, mirror) : palm;
    if (switching && shown && mode !== 'point') {
      offset = { x: shown.x - palm.x, y: shown.y - palm.y };
    } else if (mode === 'point') offset = { x: 0, y: 0 };
    const target = { x: clamp(origin.x + offset.x), y: clamp(origin.y + offset.y) };
    let value = mode === 'spread' ? clamp(sample.openness) : 0;
    // A temporarily occluded outer finger can halve the apparent span
    // without changing the pose. Confirm an abrupt collapse on the
    // next frame, while keeping ordinary aperture changes immediate.
    if (!switching && shown && mode === 'spread' && previousExtent - value > .24 && !possibleOcclusion) {
      possibleOcclusion = true;
      value = previousExtent;
    } else possibleOcclusion = false;
    if (!raw || !filtered || !shown || last === undefined) {
      extent = previousExtent = value;
      last = now;
      filtered = raw = target;
      return shown = { ...target, zoom: 1 + extent * (maxFocusZoom - 1), mode, held: false };
    }
    const dt = clamp((now - last) / 1000, .006, .09);
    if (!switching && distance(raw, target) > Math.max(.19, 4.4 * dt) &&
        (!outlier || distance(outlier, target) > .11)) {
      outlier = target;
      return hold(now);
    }
    outlier = undefined;
    const velocityBlend = alpha(dt, 4);
    vx = blend(vx, (target.x - raw.x) / dt, velocityBlend);
    vy = blend(vy, (target.y - raw.y) / dt, velocityBlend);
    const speed = Math.hypot(vx, vy);
    const travel = distance(filtered, target);
    // A slow fist drag can leave a sub-pixel filter tail for seconds. Settle
    // the remaining travel on a repeated palm sample, then stop scheduling
    // rotation. An isolated outlier still has to pass the guard above.
    const settled = mode === 'palm' && !switching && distance(raw, target) < .00065 && travel < .06;
    const follow = settled ? 1 : alpha(dt, 1.25 + Math.min(29, 15 * Math.max(0, speed - .08) + 72 * Math.max(0, travel - .009)));
    filtered = { x: blend(filtered.x, target.x, follow), y: blend(filtered.y, target.y, follow) };
    raw = target;
    last = now;
    const motion = distance(shown, filtered);
    const deadband = (mode === 'point' ? .0065 : .009) / (1 + 3 * Math.max(0, speed - .1));
    const fraction = motion > deadband + .00065 ? 1 - deadband / motion : 0;
    extent = blend(extent, value, alpha(dt, 2 + Math.min(15, 3.5 * Math.abs(value - previousExtent) / dt)));
    previousExtent = value;
    if (extent < .015 && value === 0) extent = 0;
    if (extent > .985 && value === 1) extent = 1;
    const zoom = 1 + extent * (maxFocusZoom - 1);
    return shown = {
      x: blend(shown.x, filtered.x, fraction),
      y: blend(shown.y, filtered.y, fraction),
      zoom: !extent || extent === 1 || Math.abs(zoom - shown.zoom) > .11 ? zoom : shown.zoom,
      mode, held: false,
    };
  }
  return { update, reset };
}
