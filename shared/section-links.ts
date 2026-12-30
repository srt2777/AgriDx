import { choices, type SectionMachine } from './cutaway-guide';
import { partGuide, type Section } from './section-parts';

/** Identifiers only. A model may help locate a part, never substantiate a
 * repair. URLs, attributes, labels and HTML are not part of this protocol. */
export type Illustration = { machine: SectionMachine; section: Section; piece?: string };
type Anchor = {
  [K in Section]: { machine: SectionMachine; section: K; piece: keyof typeof partGuide[K] }
}[Section];

/** The symptom picker and confirmed chat replies point to the same part. */
export const anatomy = {
  crank: { machine: '6m', section: 'engine', piece: 'pistons' },
  stopped: { machine: '6m', section: 'starter', piece: 'switch' },
  slow: { machine: '6m', section: 'starter', piece: 'armature' },
  distribution: { machine: '6m', section: 'distribution', piece: 'starterFuse' },
  hot: { machine: '6m', section: 'cooling', piece: 'radiator' },
  filter: { machine: '6m', section: 'filter', piece: 'drain' },
  lift: { machine: '6m', section: 'cylinder', piece: 'piston' },
  speed: { machine: '6m', section: 'valve', piece: 'spool' },
  direction: { machine: '6m', section: 'cylinder', piece: 'ports' },
  power: { machine: 't70', section: 'battery', piece: 'monitor' },
  charge: { machine: 't70', section: 'battery', piece: 'leads' },
  drive: { machine: 't70', section: 'motor', piece: 'rotor' },
  position: { machine: 't70', section: 'navigation', piece: 'patch' },
  obstacle: { machine: 't70', section: 'radar', piece: 'face' },
} as const satisfies Record<string, Anchor>;

/** Drop only the optional link if a saved turn refers to an obsolete part. */
export function parseIllustration(input: unknown): Illustration | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const { machine, section, piece } = input as Partial<Illustration>;
  if ((machine !== '6m' && machine !== 't70') || !section || !choices[machine].includes(section)) return;
  if (piece === undefined) return { machine, section };
  if (typeof piece !== 'string' || !Object.hasOwn(partGuide[section], piece)) return;
  return { machine, section, piece };
}
