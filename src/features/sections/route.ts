import { choices, type SectionMachine } from '../../../shared/cutaway-guide';
import type { Section } from '../../../shared/section-parts';

export function sectionFrom(machine: SectionMachine, params: URLSearchParams): Section | undefined {
  const match = machine === '6m' ? ['equipment', 'a2'] : ['machine', 't70'];
  if (params.getAll(match[0]).length !== 1 || params.get(match[0]) !== match[1] || params.getAll('section').length !== 1) return;
  return choices[machine].find(k => k === params.get('section'));
}

export function sectionForPart(machine: SectionMachine, part?: string | null): Section {
  if (machine === 't70') {
    if (part === 'gps_antenna' || part === 'roof_cap') return 'navigation';
    if (part && /^(wheel|hub)_[fr][lr]$/.test(part)) return 'wheel';
    if (part === 'sensor_roof_l' || part === 'sensor_roof_r') return 'harness';
    if (part === 'body_shell') return 'motor';
    return 'battery';
  }
  if (part === 'rear') return 'hub';
  if (part === 'cab' || part === 'interior') return 'console';
  if (part === 'hitch' || part === 'frontHitch') return 'cylinder';
  if (part === 'frame') return 'fastener';
  if (part === 'front' || part === 'radiator') return 'cooling';
  return 'engine';
}

function whole(machine: SectionMachine, part?: string | null, previous?: URLSearchParams) {
  const deere = machine === '6m';
  const params = new URLSearchParams(deere ? 'equipment=a2' : 'machine=t70');
  if (part && /^[A-Za-z0-9_-]{1,40}$/.test(part)) params.set('part', part);
  if (deere && previous) for (const key of ['zone', 'find']) {
    const value = previous.get(key)?.slice(0, 64);
    if (value) params.set(key, value);
  }
  return { path: deere ? '/' : '/models', params };
}

export function tractorLink(machine: SectionMachine, current: URLSearchParams) {
  const { path, params } = whole(machine, current.get('part'), current);
  return path + '?' + params;
}

export function sectionLink(machine: SectionMachine, key: Section, options?: {
  piece?: string | null; part?: string | null; previous?: URLSearchParams; split?: number; assembled?: boolean;
}) {
  const { path, params } = whole(machine, options?.part, options?.previous);
  if (choices[machine].includes(key)) {
    params.set('section', key);
    if (options?.piece) params.set('piece', options.piece);
    if (options?.split) params.set('split', String(Math.round(Math.max(0, Math.min(1, options.split)) * 100)));
    if (options?.assembled) params.set('view', 'whole');
  }
  return path + '?' + params;
}
