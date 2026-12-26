import type { HandSample, XY } from './hand-focus';

type Joint = XY & { z: number };
export type HandDetection = { points: Joint[]; world?: Joint[] };
export type LandmarkFrame = { bitmap: ImageBitmap | VideoFrame; time: number };
export type LandmarkReply = { type: 'ready' | 'error' | 'bitmap' } | { type: 'result'; hand?: HandDetection };

const bases = [5, 9, 13, 17]; // Index through little finger, in MediaPipe order.
const unit = (n: number) => Math.max(0, Math.min(1, n));
function valid(points?: Joint[]): points is Joint[] {
  return points?.length === 21 && points.every(p =>
    p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
}
const dist = (a: Joint, b: Joint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Screen coordinates place the cursor. Length ratios in 3D classify the pose
 * without assuming an upright hand, a particular distance, or left/right. */
export function readLandmarks(hand: HandDetection | undefined, aspect: number): HandSample | undefined {
  if (!hand || !valid(hand.points) || !Number.isFinite(aspect) || aspect <= 0) return;
  const { points } = hand;
  const image = points.map(p => ({ x: p.x, y: p.y / aspect, z: p.z }));
  const joints = valid(hand.world) ? hand.world : image;
  const length = (a: number, b: number) => dist(joints[a], joints[b]);
  const size = (length(5, 17) + length(0, 9)) / 2;
  const palm = { x: 0, y: 0 };
  for (const i of [0, ...bases]) {
    palm.x += points[i].x * .2;
    palm.y += points[i].y * .2;
  }
  const visibleSize = Math.max(...[5, 9, 17].map(i =>
    Math.hypot(image[0].x - image[i].x, image[0].y - image[i].y))) * Math.max(aspect, 1);
  if (size < .001 || visibleSize < .032 || palm.x < 0 || palm.x > 1 || palm.y < 0 || palm.y > 1) return;
  const extended: number[] = [];
  let distinctPointer = false;
  for (const i of bases) {
    const distal = length(i + 1, i + 2) + length(i + 2, i + 3);
    const straight = length(i, i + 3) / (length(i, i + 1) + distal);
    const reach = (length(0, i + 3) - length(0, i + 1)) / distal;
    if (straight > .84 && reach > .22) {
      extended.push(i + 3);
      distinctPointer = straight > .95 || reach > .45;
    }
  }
  // A single half-curled finger (often the little finger in a side
  // view) is weak evidence for aiming. Keep it for a multi-finger span.
  if (extended.length === 1 && !distinctPointer) extended.pop();
  const thumb = length(4, 5) > .78 * size && length(4, 2) > .90 * (length(2, 3) + length(3, 4));
  // A pinched or curled hand can have a straight thumb in depth. Only
  // treat the thumb alone as a pointer when the image separates it from
  // the folded fingers. Measure in image space with square pixels.
  const separated = (i: number) => Math.hypot(image[4].x - image[i].x, image[4].y - image[i].y)
    * Math.max(aspect, 1) > .38 * visibleSize;
  const thumbOnly = !extended.length && thumb && separated(8) && separated(12);
  const tip = extended.length === 1 ? points[extended[0]] : thumbOnly ? points[4] : undefined;
  // A raised thumb next to a pointing index finger must not start a zoom.
  const fingers = tip ? 1 : extended.length > 1 ? extended.length + Number(thumb) : 0;
  if (tip && (tip.x < -.035 || tip.x > 1.035 || tip.y < -.035 || tip.y > 1.035)) return;
  const span = extended.length > 1 ? length(extended[0], extended[extended.length - 1]) / size : 0;
  const aperture = unit((length(4, 20) / size - .85) / 1.43);
  const openness = fingers < 2 ? 0 : unit(.12 * (extended.length - 1) +
    .38 * unit((span - .52) / 1.06) + .26 * aperture);
  // Handedness scores classify left versus right, not tracking quality. The
  // detector already gates presence; only screen geometry is checked here.
  // An extended thumb beside a pointing index is not a zoom command.
  // Only a confirmed tip-to-tip pinch can start one. Use palm lengths,
  // not pixels. The other three fingers may be folded or upright.
  // The state machine requires two closed samples before zoom can start.
  const pinch = length(0, 8) > 1.08 * size &&
    length(5, 8) > .4 * size && length(0, 4) > .65 * size &&
    [points[4], points[8]].every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
    ? { gap: length(4, 8) / size, x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2 }
    : undefined;
  return { palm, fingers, tip, quality: 1, openness, joints: points, ...(pinch && { pinch }) };
}

const chains = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [17, 0]];
export function handOutline(points: XY[], mirror: boolean) {
  const path = points.map(p => (100 * (mirror ? 1 - p.x : p.x)).toFixed(2) + ',' + (100 * p.y).toFixed(2));
  return chains.map(chain => 'M' + chain.map(i => path[i]).join('L')).join('');
}
