import { createPinchZoom, directSpreadZoom, type ZoomDirection } from './pinch-zoom';

/** Positions use fractions of the unmirrored camera frame on input,
 * and fractions of the graph viewport on output. */
export type XY = { x: number; y: number };
export type HandSample = {
  palm: XY;
  joints?: XY[];
  pinch?: XY & { gap: number };
  tip?: XY;
  fingers: number;
  openness: number;
  quality: number;
};
export type Focus = XY & { zoom: number };
export type Aim = Focus & { mode: 'point' | 'spread' | 'palm'; held: boolean; pinch?: ZoomDirection };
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
export { maxFocusZoom } from './pinch-zoom';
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
  let reducedSpan: number | undefined;
  let fingers = 0;
  let steadySpan = false;
  let lastFrame = -Infinity;
  let pinch: ReturnType<typeof createPinchZoom> | undefined;
  let pinchedAt = -Infinity;
  let missingTips = false;

  function reset() {
    last = raw = filtered = shown = outlier = nextMode = undefined;
    reducedSpan = undefined;
    fingers = 0;
    steadySpan = false;
    lastFrame = pinchedAt = -Infinity;
    pinch = undefined;
    missingTips = false;
    vx = vy = extent = previousExtent = 0;
    offset = { x: 0, y: 0 };
  }
  function hold(now: number): Aim | undefined {
    if (last !== undefined && now - last <= holdMs && shown) return { ...shown, held: true };
    reset();
    lastFrame = now;
  }
  function update(sample: HandSample | undefined, now: number, mirror = true): Aim | undefined {
    if (!Number.isFinite(now) || now <= lastFrame) return shown;
    lastFrame = now;
    if (!sample || sample.quality < .56 ||
        ![sample.quality, sample.palm.x, sample.palm.y, sample.openness, sample.fingers,
          sample.tip?.x ?? 0, sample.tip?.y ?? 0].every(Number.isFinite)) {
      nextMode = outlier = undefined;
      reducedSpan = undefined;
      pinchedAt = -Infinity;
      pinch?.pause();
      return hold(now);
    }
    // A late video callback still contains a hand. Slow software rendering
    // must not be mistaken for evidence that it left the frame.
    if (last !== undefined && now - last > frameTimeoutMs) {
      reset();
      lastFrame = now;
    }
    const palm = graphPosition(sample.palm, mirror);
    const tips = sample.pinch;
    const validTips = tips && [tips.gap, tips.x, tips.y].every(Number.isFinite) &&
      tips.gap >= 0 && tips.gap <= 2.6 && tips.x >= 0 && tips.x <= 1 && tips.y >= 0 && tips.y <= 1;
    let startingPinch = false;
    if (pinch && !validTips) {
      pinch.pause();
      if (!missingTips && shown) { missingTips = true; return { ...shown, held: true }; }
      pinch = undefined;
      pinchedAt = -Infinity;
    }
    missingTips = false;
    if (!pinch && validTips && tips.gap <= .24) {
      if (now - pinchedAt <= 200) {
        pinch = createPinchZoom(shown?.zoom ?? 1);
        startingPinch = true;
        pinchedAt = -Infinity;
      } else {
        pinchedAt = now;
        if (shown) return { ...shown, held: true };
      }
    } else pinchedAt = -Infinity;
    const mode = pinch ? 'spread' : sample.fingers === 1 && sample.tip ? 'point'
      : sample.fingers >= 2 ? 'spread' : 'palm';
    const switching = shown && (shown.mode !== mode || !!shown.pinch !== !!pinch);
    // Confirm pose changes on consecutive frames. Never chase the tallest
    // fingertip as a pointing hand unfolds. Rebase subsequent palm movement.
    if (switching && !startingPinch && nextMode !== mode) {
      nextMode = mode;
      outlier = reducedSpan = undefined;
      return { ...shown!, held: true };
    }
    nextMode = undefined;
    const origin = mode === 'point' ? graphPosition(sample.tip!, mirror) : palm;
    if (startingPinch && tips) {
      // Preserve a prior point. When starting directly with a pinch, aim
      // between the two tips. Their opening cannot displace the target.
      const pivot = shown?.mode === 'point' ? shown : graphPosition(tips, mirror);
      offset = { x: pivot.x - palm.x, y: pivot.y - palm.y };
    } else if (switching && shown && mode !== 'point') {
      offset = { x: shown.x - palm.x, y: shown.y - palm.y };
    } else if (mode === 'point') offset = { x: 0, y: 0 };
    const target = switching && !startingPinch && shown && mode !== 'point' ? { x: shown.x, y: shown.y }
      : { x: clamp(origin.x + offset.x), y: clamp(origin.y + offset.y) };
    let value = mode === 'spread' ? clamp(sample.openness) : 0;
    // The wrist and fingertip are different reference frames. A switch must
    // not convert the distance between them into a swipe or a slow drift.
    if (switching) {
      raw = filtered = target;
      vx = vy = 0;
      outlier = reducedSpan = undefined;
    }
    if (!raw || !filtered || !shown || last === undefined) {
      fingers = sample.fingers;
      extent = previousExtent = value;
      last = now;
      filtered = raw = target;
      const control = pinch && tips && pinch.step(tips.gap, now);
      return shown = { ...target, zoom: control?.zoom ?? 1 + extent * (directSpreadZoom - 1), mode, held: false,
        ...(control && { pinch: control.direction }) };
    }
    const dt = clamp((now - last) / 1000, .006, .09);
    const step = distance(raw, target);
    const jump = Math.min(.16, Math.max(mode === 'point' ? .068 : .125, 2.48 * dt));
    const dx = target.x - raw.x, dy = target.y - raw.y;
    const continuing = (v: XY) => {
      const travel = Math.hypot(v.x, v.y);
      return travel > .015 && step < 3.2 * travel &&
        dx * v.x + dy * v.y > .91 * step * travel;
    };
    // One bad detection used to fling the camera and start a reverse swipe.
    // Accept a fast, coherent stroke, or confirm a new location just once.
    if (step > jump && !continuing({ x: vx * dt, y: vy * dt }) &&
        (!outlier || distance(outlier, target) > .065 &&
          !continuing({ x: outlier.x - raw.x, y: outlier.y - raw.y }))) {
      outlier = target;
      pinch?.pause();
      // We have a valid hand, just not a confirmed move. A slow camera can
      // take longer than holdMs between samples. Keep the reticle for this
      // frame without extending the last accepted pose or the loss timeout.
      return { ...shown, held: true };
    }
    outlier = undefined;
    // Partially covered fingers change the span before the hand actually
    // closes. Confirm the drop once; never put the short sample in the filter.
    const drop = previousExtent - value;
    // A stray fingertip can also inflate the span of a stationary hand.
    // Confirm only the first abrupt increase. Do not delay a continuing
    // opening motion, position updates or a slow camera.
    const suddenRise = steadySpan && !switching && now - last <= 110 &&
      -drop > (sample.fingers > fingers ? .10 : .21);
    steadySpan = !switching && mode === 'spread' && Math.abs(drop) < .045;
    if (suddenRise) {
      reducedSpan = undefined;
      value = previousExtent;
    } else if (!switching && mode === 'spread' && drop > (sample.fingers < fingers ? .075 : .21) &&
        (reducedSpan === undefined || value > reducedSpan + .09)) {
      reducedSpan = value;
      value = previousExtent;
    } else {
      reducedSpan = undefined;
      fingers = sample.fingers;
    }
    const velocityBlend = alpha(dt, 3.2);
    vx = blend(vx, dx / dt, velocityBlend);
    vy = blend(vy, dy / dt, velocityBlend);
    const speed = Math.hypot(vx, vy);
    const travel = distance(filtered, target);
    // A slow fist drag can leave a sub-pixel filter tail for seconds. Settle
    // the remaining travel on a repeated palm sample, then stop scheduling
    // rotation. An isolated outlier still has to pass the guard above.
    const settled = mode === 'palm' && !switching && step < .00065 && travel < .06;
    const follow = settled ? 1 : alpha(dt, .88 + Math.min(32,
      24 * Math.max(0, speed - .15) + 99 * Math.max(0, travel - .016)));
    filtered = { x: blend(filtered.x, target.x, follow), y: blend(filtered.y, target.y, follow) };
    raw = target;
    last = now;
    const motion = distance(shown, filtered);
    const deadband = (mode === 'point' ? .0065 : .009) / (1 + 3 * Math.max(0, speed - .15));
    const fraction = motion > deadband + .00065 ? 1 - deadband / motion : 0;
    // Follow deliberate changes quickly. Deriving the cutoff from successive
    // raw samples instead would amplify alternating detector noise at high FPS.
    const apertureRate = 1.45 + Math.min(17, Math.max(0, Math.abs(value - extent) - .045) * 78);
    extent = mode === 'spread' ? blend(extent, value, alpha(dt, apertureRate)) : 0;
    previousExtent = value;
    if (extent < .015 && value === 0) extent = 0;
    if (extent > .985 && value === 1) extent = 1;
    const zoom = 1 + extent * (directSpreadZoom - 1);
    const control = pinch && tips && pinch.step(tips.gap, now);
    return shown = {
      x: switching ? target.x : blend(shown.x, filtered.x, fraction),
      y: switching ? target.y : blend(shown.y, filtered.y, fraction),
      zoom: control?.zoom ?? (!extent || extent === 1 || Math.abs(zoom - shown.zoom) > .11 ? zoom : shown.zoom),
      ...(control && { pinch: control.direction }),
      mode, held: false,
    };
  }
  return { update, reset };
}
