/** Illustrative dimensions in units of cylinder pitch. The pairs share
 * piston phase. This models the linkage, not a firing or injection order. */
export const crankRadius = .32;
export const rodLength = 1.12;
const turn = Math.PI * 2 / 3;
export const throws = [0, turn, -turn, -turn, turn, 0].map((phase, index) => ({ phase, x: index - 2.5 }));

export function pistonPosition(angle: number) {
  const offset = crankRadius * Math.sin(angle);
  return crankRadius * Math.cos(angle) + Math.sqrt(rodLength ** 2 - offset ** 2);
}

/** The big end turns on the crankpin and the small end stays on the bore axis. */
export function cylinderPose(angle: number) {
  const y = crankRadius * Math.cos(angle);
  const z = crankRadius * Math.sin(angle);
  const pin = pistonPosition(angle);
  return { y, z, pin, tilt: Math.atan2(-z, pin - y) };
}
