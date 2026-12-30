import { useCallback, useState } from 'react';
import inspection from '../../../shared/inspection-models.json' with { type: 'json' };

type ResourceHints = {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};
export type Machine = keyof typeof inspection;
export type Level = 'fine' | 'light';
export function defaultDetail(hints: ResourceHints): Level {
  if (hints.connection?.saveData || /^(slow-)?2g$/.test(hints.connection?.effectiveType ?? '')) return 'light';
  if ((hints.deviceMemory ?? 8) < 4 || (hints.hardwareConcurrency ?? 8) < 4) return 'light';
  return 'fine';
}

export function inspectionPath(machine: Machine) {
  const asset = inspection[machine];
  return asset.uri + '?v=' + asset.version;
}
export const insideBonnet = (name?: string | null) => name === 'engine' || name === 'radiator';
export const inspectionAssemblies = inspection['6m'].assemblies;

function storedLevel(machine: Machine) {
  try {
    const value = window.sessionStorage.getItem('sijia.detail.' + machine);
    if (value === 'fine' || value === 'light') return value;
  } catch { /* session storage can be disabled */ }
  return defaultDetail(typeof navigator === 'object' ? navigator : {});
}

/** Only one quality is mounted. A load, decode or GPU failure can move
 * down once. Do not keep retrying an unsupported asset on every frame. */
export function useInspectionDetail(machine: Machine, inspectInternal = false) {
  const [level, setLevel] = useState<Level>(() => inspectInternal ? 'fine' : storedLevel(machine));
  const [recovered, setRecovered] = useState(false);
  const choose = useCallback((next: Level) => {
    setRecovered(false);
    setLevel(next);
    try { window.sessionStorage.setItem('sijia.detail.' + machine, next); } catch { /* optional */ }
  }, [machine]);
  const recover = useCallback(() => {
    if (level !== 'fine') return false;
    setRecovered(true);
    setLevel('light');
    return true;
  }, [level]);
  return { fine: level === 'fine', level, recovered, choose, recover };
}
