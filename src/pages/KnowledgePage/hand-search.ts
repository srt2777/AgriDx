import type { HandDetection } from './hand-landmarks';

type Region = { x: number; y: number; w: number; h: number; width: number; height: number };

/** Search one view per camera frame, always starting with the full image.
 * Alternate with the centre and the two ends of the long axis. A small,
 * stationary hand can then be acquired without weakening confidence gates
 * or running multiple inferences on an old frame. Keep the winning view. */
export function createHandSearch() {
  let step = 0;
  function region(width: number, height: number): Region {
    if (step % 2 === 0) return { x: 0, y: 0, w: width, h: height, width, height };
    const side = Math.max(1, Math.round(Math.min(width, height) * .94));
    const at = step === 1 ? .5 : step === 3 ? 0 : 1;
    return {
      x: Math.round((width - side) * (width >= height ? at : .5)),
      y: Math.round((height - side) * (height > width ? at : .5)),
      w: side, h: side, width, height,
    };
  }
  function observe(found: boolean) {
    if (!found) step = (step + 1) % 6;
  }
  return { region, observe, reset: () => { step = 0; } };
}

/** Image depth uses units of image width. World joints stay in metres.
 * Mirroring happens later, once, in the same frame as the video preview. */
export function restoreHand(hand: HandDetection | undefined, region: Region): HandDetection | undefined {
  const { x, y, w, h, width, height } = region;
  if (!hand || (width === w && height === h)) return hand;
  return {
    world: hand.world,
    points: hand.points.map(p => ({
      x: (x + w * p.x) / width, y: (y + h * p.y) / height, z: w * p.z / width,
    })),
  };
}
