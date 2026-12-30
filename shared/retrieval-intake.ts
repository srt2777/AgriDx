import type { SymptomDirectory } from './retrieval-symptoms';
import type { IdentitySource } from '../server/knowledge/scope';
import type { DiagnosticRequest } from '../server/diagnosis/request';
import { readRetrievalManifest, unpackProfiles } from './retrieval-manifest';
import type { CompiledRetrieval, PositionComponents } from './compiled-retrieval';
import { sameRevision, type GraphRevision, type KnowledgeViewManifest } from './knowledge-view';

export interface Intake extends GraphRevision {
  schema: 1;
  count: number;
  retrieval: string;
  positions: string;
  faultTables?: SymptomDirectory;
  /** Optional single-record addressing in the same immutable generation. */
  manual?: string;
  /** Optional small edition-complete lookup for closed service questions. */
  service?: string;
  locations: number[];
  vocabulary: CompiledRetrieval['vocabulary'];
  sources: IdentitySource[];
}

/** The two very large ID families must resolve by exact membership, never a
 * prefix guess. Raw and NFKC forms both route to the complete ID directory.
 * Other ID families are small and retained verbatim, including their offsets. */
export function needsReferenceDirectory(text: string) {
  return /(?:KB|SRC)[‐‑‒–—−-]/i.test(text.normalize('NFKC'));
}

export function canIdentifyTurn(input: DiagnosticRequest) {
  // A citation printed by the assistant is not a user selector. Keep all
  // user-supplied IDs, including older turns. A follow-up that resolves
  // to a specific ID is checked again at prepareCompiledTurn.
  return input.history.some(turn => turn.role === 'user') &&
    input.history.every(turn => turn.role === 'assistant' || !needsReferenceDirectory(turn.content)) &&
    [input.brand, input.model, input.machineType, input.engineModel, ...input.faultCodes ?? []]
      .every(value => !value || !needsReferenceDirectory(value));
}

/** Encode component memberships by canonical ordinal. The worker can then
 * rebuild only the selected rows instead of interning every archive ID. */
export function packPositionComponents(data: Pick<CompiledRetrieval, 'count' | 'ordinals' | 'retrievalOrganization'>,
  chunks: readonly { entryId?: string }[]) {
  const { entryComponents } = data.retrievalOrganization;
  if (chunks.length !== data.count) throw new Error('Missing retrieval rows');
  let assigned = 0;
  const components: (readonly string[])[] = [];
  const seen = new Map<string, number>();
  const byPosition = chunks.map(({ entryId }) => {
    if (!entryId || !Object.hasOwn(entryComponents, entryId)) return -1;
    assigned++;
    const values = entryComponents[entryId];
    const key = JSON.stringify(values);
    const index = seen.get(key);
    if (index !== undefined) return index;
    seen.set(key, components.length);
    return components.push(values) - 1;
  });
  if (assigned !== Object.keys(entryComponents).length) throw new Error('Missing component memberships');
  return { ordinals: data.ordinals, components, byPosition };
}

/** Retain model, trial and drive recognition in full. Keep
 * bulky reference tables, causal edges and evidence off the intake path. */
export function packIntake(data: CompiledRetrieval, retrieval: string, positions: string): Intake {
  const { kbVersion, snapshotSha256, archivedEntries, learningEntries, count } = data;
  const locations: number[] = [];
  const referenceIds = data.vocabulary.referenceIds.filter((id, index) => {
    if (/^(?:KB|SRC)-/i.test(id)) return false;
    locations.push(data.locationsById[index]);
    return true;
  });
  return { schema: 1, kbVersion, snapshotSha256, archivedEntries, learningEntries, count, retrieval, positions, locations,
    vocabulary: { ...data.vocabulary, referenceIds },
    sources: data.sources.map(({ source_id, version, document_type, models, brand, model_drive_types,
      trial_samples, cited_trial_model, cites_trial_source_id, superseded_trial_numbers, verified_pdf_pages }) =>
      ({ source_id, version, document_type, models, brand, model_drive_types,
        trial_samples, cited_trial_model, cites_trial_source_id, superseded_trial_numbers,
        verified_pdf_pages: cites_trial_source_id || cited_trial_model || superseded_trial_numbers ? verified_pdf_pages : undefined })),
  };
}

/** Hash validation happens in loadAsset. Also pin identity to the exact
 * compiled index so an independently updated view cannot cross editions. */
export function readIntake(value: unknown, expected: KnowledgeViewManifest, retrieval: string): Intake {
  const data = value as Intake;
  const v = data?.vocabulary;
  if (data?.schema !== 1 || !sameRevision(data, expected) || data.count !== expected.chunks ||
      (data.service !== undefined && !/^[a-f0-9]{64}$/.test(data.service)) ||
      (data.manual !== undefined && !/^[a-f0-9]{64}$/.test(data.manual)) ||
      (data.faultTables !== undefined && (!/^[a-f0-9]{64}$/.test(data.faultTables?.digest) ||
        !Number.isSafeInteger(data.faultTables.count) || data.faultTables.count < 1 || data.faultTables.count > expected.chunks)) ||
      data.retrieval !== retrieval || !Array.isArray(data.sources) || !Array.isArray(v?.referenceIds) ||
      !/^[a-f0-9]{64}$/.test(data.positions) || !Array.isArray(data.locations) ||
      data.locations.length !== v.referenceIds.length || v.referenceIds.some(id => typeof id !== 'string' || /^(?:KB|SRC)-/i.test(id)) ||
      ![v.models, v.trials, v.compactGroupLookups, v.engineNames, v.manualReferences,
        v.faultCodes].every(Array.isArray)) throw new Error('Invalid recognition dictionary');
  return data;
}

/** Shared evidence, vector statistics, profiles and editions. Only the
 * addressing of component memberships differs from the full ID reader. */
export async function readSearchIndex(intake: Intake, expected: KnowledgeViewManifest, read: (sha: string) => Promise<unknown>) {
  const { layout: _layout, directory: _directory, facets, profiles, vectors, ...base } =
    await readRetrievalManifest(intake.retrieval, expected, read);
  const map = await read(intake.positions) as PositionComponents & Pick<CompiledRetrieval, 'ordinals'>;
  if (!Array.isArray(map?.ordinals) || !Array.isArray(map.byPosition) || map.byPosition.length !== base.count ||
      !Array.isArray(map.components) || map.components.some(list => !Array.isArray(list) || list.some(s => typeof s !== 'string')) ||
      map.byPosition.some(id => !Number.isInteger(id) || id < -1 || id >= map.components.length)) {
    throw new Error('Invalid retrieval component positions');
  }
  const values = await read(vectors) as CompiledRetrieval['vectors'];
  const scopes = unpackProfiles(await read(profiles) as Parameters<typeof unpackProfiles>[0]);
  const data: CompiledRetrieval = { ...base, vocabulary: intake.vocabulary, locationsById: intake.locations,
    ordinals: map.ordinals, profiles: scopes, vectors: values, retrievalOrganization: { ...facets, entryComponents: {} } };
  return { data, map };
}
