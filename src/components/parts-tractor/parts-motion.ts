export type StudioPresentation = 'solid' | 'isolate' | 'xray';

export type PartVisual = {
  opacity: number;
  depthWrite: boolean;
  desaturate: number;
  pulse: boolean;
  outline: boolean;
  accent: boolean;
};

/** Diesel shells that hide the powertrain. Fault mode turns these into a faint x-ray. */
export const OCCLUDING_PARTS = new Set(['engine_hood', 'cab', 'fenders', 'headlights']);

/** A grille, tyres or a cover hides these parts when the tractor is intact. */
export const INTERNAL_PARTS = new Set([
  'engine', 'gearbox', 'clutch', 'battery', 'radiator', 'frame', 'front_axle', 'rear_axle',
]);

/** Honghu T70 shell that hides the battery bay. */
export const T70_OCCLUDING_PARTS = new Set(['body_shell']);

/** Honghu T70 part the shell x-ray is meant to reveal. */
export const T70_INTERNAL_PARTS = new Set(['battery_box']);

export function visualSets(model: 'diesel' | 't70'): { occluding: ReadonlySet<string>; internal: ReadonlySet<string> } {
  if (model === 't70') return { occluding: T70_OCCLUDING_PARTS, internal: T70_INTERNAL_PARTS };
  return { occluding: OCCLUDING_PARTS, internal: INTERNAL_PARTS };
}

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** Progress since the interaction, independent of frame rate and idle time. */
export function studioTransition(start: number, now: number, duration: number) {
  return clamp01((now - start) / duration);
}

/** Smoothstep. The exploded offset uses this, so the ends ease in and out. */
export function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/** Local position = base + explode_dir * eased(t). t is 0..1. */
export function explodedPosition(
  base: readonly [number, number, number],
  dir: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const eased = smoothstep(t);
  return [
    base[0] + dir[0] * eased,
    base[1] + dir[1] * eased,
    base[2] + dir[2] * eased,
  ];
}

export function partVisual(input: {
  partId: string;
  selected: boolean;
  hovered: boolean;
  hasSelection: boolean;
  presentation: StudioPresentation;
  faultPartId: string | null;
  outlineEnabled?: boolean;
  occluding?: ReadonlySet<string>;
  internal?: ReadonlySet<string>;
}): PartVisual {
  const { partId, selected, hovered, hasSelection, presentation, faultPartId } = input;
  const occluding = input.occluding ?? OCCLUDING_PARTS;
  const internal = input.internal ?? INTERNAL_PARTS;
  const isolatedAway = presentation === 'isolate' && hasSelection && !selected && !faultPartId;
  const outline = !isolatedAway && input.outlineEnabled !== false && (selected || hovered);
  const accent = selected || outline;
  if (faultPartId) {
    const faulted = partId === faultPartId;
    const open = internal.has(faultPartId) && occluding.has(partId) && !faulted;
    if (faulted) return { opacity: 1, depthWrite: true, desaturate: 0, pulse: true, outline, accent: false };
    if (open) return { opacity: 0.15, depthWrite: false, desaturate: 0.35, pulse: false, outline: false, accent: false };
    return {
      opacity: presentation === 'xray' ? 0.22 : 0.42,
      depthWrite: presentation !== 'xray',
      desaturate: 0.72,
      pulse: false,
      outline,
      accent,
    };
  }
  if (presentation === 'isolate' && hasSelection) {
    return { opacity: selected ? 1 : 0, depthWrite: selected, desaturate: 0, pulse: false, outline, accent };
  }
  if (presentation === 'xray') {
    const solid = !hasSelection || selected;
    return { opacity: solid && hasSelection ? 1 : 0.22, depthWrite: solid && hasSelection, desaturate: 0, pulse: false, outline, accent };
  }
  return { opacity: 1, depthWrite: true, desaturate: 0, pulse: false, outline, accent };
}
