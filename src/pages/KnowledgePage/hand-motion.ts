import type { HandSample, XY } from './hand-focus';

export type Luma = { w: number; h: number; gray: Uint8Array };
type Anchor = { image: Luma; sample: HandSample; time: number };

/** Short-lived translation of an already recognised finger. Never detect
 * a new hand, change pose, or infer zoom from motion alone. */
export function fingerShift(anchor: Anchor, next: Luma, time: number): XY | undefined {
  const { image: { gray, w, h }, sample: { tip, joints } } = anchor;
  if (!tip || !joints || time <= anchor.time || time - anchor.time > 260 ||
      w !== next.w || h !== next.h) return;
  const finger = joints.indexOf(tip);
  if (finger < 4) return;
  const radius = 3, diameter = radius * 2 + 1, area = diameter * diameter;
  const rx = Math.round(w * .13), ry = Math.round(h * .13);
  const match = (joint: XY) => {
    const x = Math.round(joint.x * w), y = Math.round(joint.y * h);
    if (x < radius || x + radius >= w || y < radius || y + radius >= h) return;
    const origin = x + w * y;
    let light = 0, dark = 255, still = 0;
    for (let j = -radius; j <= radius; j++) {
      for (let i = -radius; i <= radius; i++) {
        const k = origin + w * j + i;
        light = Math.max(light, gray[k]);
        dark = Math.min(dark, gray[k]);
        still += Math.abs(gray[k] - next.gray[k]);
      }
    }
    if (light - dark < 36 || still <= area * 9) return;
    let best = area * 15, dx = 0, dy = 0;
    for (let j = Math.max(-ry, radius - y); j <= Math.min(ry, h - radius - y - 1); j++) {
      for (let i = Math.max(-rx, radius - x); i <= Math.min(rx, w - radius - x - 1); i++) {
        const delta = j * w + i;
        let error = 0;
        for (let a = -radius; a <= radius && error < best; a++) {
          const k = origin + a * w;
          for (let b = k - radius; b <= k + radius; b++) error += Math.abs(gray[b] - next.gray[b + delta]);
        }
        if (error < best) { best = error; dx = i; dy = j; }
      }
    }
    if (best < still * .55 && Math.hypot(dx, dy) >= 2) return { x: dx, y: dy };
  };
  const shift = match(tip);
  if (!shift) return;
  let votes = 0;
  for (const joint of [joints[finger - 1], joints[finger - 2], joints[finger - 3], joints[9]]) {
    const p = match(joint);
    if (p && Math.hypot(p.x - shift.x, p.y - shift.y) < 1.6 && ++votes === 2) {
      return { x: shift.x / w, y: shift.y / h };
    }
  }
}

export function createFingerMotion() {
  let reference: Anchor | undefined;
  let context: CanvasRenderingContext2D | null | undefined;
  let previous = -Infinity;
  function capture(video: HTMLVideoElement, time: number, requested: boolean) {
    if (!requested && (!reference || time - reference.time > 260 || time - previous < 30)) return;
    if (context === undefined) context = document.createElement('canvas').getContext('2d', { willReadFrequently: true, alpha: false });
    if (!context) return;
    const factor = 128 / Math.max(video.videoHeight, video.videoWidth);
    const w = Math.max(1, Math.round(video.videoWidth * factor));
    const h = Math.max(1, Math.round(video.videoHeight * factor));
    const { canvas } = context;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    context.drawImage(video, 0, 0, w, h);
    const rgba = context.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (rgba[j] + 2 * rgba[j + 1] + rgba[j + 2]) >> 2;
    previous = time;
    return { w, h, gray };
  }
  return {
    capture,
    shift: (next: Luma, time: number) => reference && fingerShift(reference, next, time),
    confirm: (image?: Luma, sample?: HandSample, time = 0) => {
      reference = image && sample?.tip ? { image, sample, time } : undefined;
    },
    dispose() {
      reference = undefined;
      if (context) context.canvas.width = context.canvas.height = 0;
      context = undefined;
    },
  };
}
