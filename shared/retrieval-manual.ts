import { type PackedFact, unpackView } from './compiled-retrieval';
import { type GraphRevision, type KnowledgeViewManifest, sameRevision } from './knowledge-view';
import { ENTRY_RANGE_SIZE, locateLibraryEntry, type EntryRange } from './library-entry-index';
import { unpackProfiles } from './retrieval-manifest';

/** An address book only. No duplicated passages, statuses or applicability
 * fields. The catalog and retrieval shards use different orders. */
interface ManualDirectory extends GraphRevision {
  schema: 1;
  catalog: string;
  retrieval: string;
  count: number;
  entryRanges: EntryRange[];
  byPosition: number[];
  profiles: string;
  perPart: number;
  parts: string[];
}

export interface ManualLibrary {
  catalog: string;
  ids: readonly string[];
  entryRanges: EntryRange[];
}

export function manualDirectory(view: GraphRevision & { count: number; retrieval: string }, library: ManualLibrary,
  locations: ReadonlyMap<string, number>, files: Pick<ManualDirectory, 'profiles' | 'perPart' | 'parts'>): ManualDirectory {
  const { kbVersion, snapshotSha256, archivedEntries, learningEntries, count, retrieval } = view;
  const { catalog, ids, entryRanges } = library;
  if (ids.length !== archivedEntries + learningEntries) throw new Error('Missing library entries');
  const byPosition = ids.map(id => {
    const part = locations.get(id);
    if (part === undefined || !Number.isSafeInteger(part) || !files.parts[part]) throw new Error('Missing manual record address');
    return part;
  });
  return { schema: 1, kbVersion, snapshotSha256, archivedEntries, learningEntries, catalog, retrieval, count,
    entryRanges, byPosition, profiles: files.profiles, perPart: files.perPart, parts: files.parts };
}

const digest = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
type Read = (sha: string) => Promise<unknown>;

/** Load one ID block and one packed fact shard. All editions travel together.
 * This never seeds or changes the diagnostic ranker's active snapshot. */
export async function readManualEntry(entryId: string, expected: KnowledgeViewManifest, retrieval: string,
  directory: string, read: Read, readCatalog: Read) {
  const data = await read(directory) as ManualDirectory;
  const size = expected.archivedEntries + expected.learningEntries;
  if (data?.schema !== 1 || !sameRevision(data, expected) || data.catalog !== expected.catalog ||
      data.retrieval !== retrieval || data.count !== expected.chunks || !digest(data.profiles) ||
      !Number.isSafeInteger(data.perPart) || data.perPart < 1 || data.perPart > 8192 ||
      !Array.isArray(data.parts) || data.parts.length !== Math.ceil(data.count / data.perPart) ||
      !Array.isArray(data.byPosition) || data.byPosition.length !== size ||
      !Array.isArray(data.entryRanges) || data.entryRanges.length !== Math.ceil(size / ENTRY_RANGE_SIZE) ||
      !data.entryRanges.every((r, i, all) => r && typeof r.first === 'string' && r.first && digest(r.digest) &&
        (!i || r.first > all[i - 1].first))) throw new Error('Invalid manual address book');
  const position = await locateLibraryEntry(data.entryRanges, size, entryId, readCatalog);
  if (position === -1) return [];
  const part = data.byPosition[position];
  if (!Number.isSafeInteger(part) || !digest(data.parts[part])) throw new Error('Invalid manual shard address');
  const records = await read(data.parts[part]) as PackedFact[];
  if (!Array.isArray(records) || records.length !== Math.min(data.perPart, data.count - part * data.perPart)) {
    throw new Error('Incomplete manual shard');
  }
  const matches = records.filter(views => Array.isArray(views) && views[0]?.[1]?.entryId === entryId);
  if (matches.length !== 1 || matches[0].some(view => view?.[1]?.entryId !== entryId)) {
    throw new Error('Ambiguous manual record');
  }
  const profiles = unpackProfiles(await read(data.profiles) as Parameters<typeof unpackProfiles>[0]);
  return matches[0].map(view => unpackView(view, profiles).chunk);
}
