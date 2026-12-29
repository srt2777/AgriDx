import { ENTRY_RANGE_SIZE, type EntryRange } from './library-entry-index';
import type { LibraryFiltersRow } from './catalog-selection';
import type { CommonFrameworkDefinition } from './common-knowledge';
import type { CatalogEntry, KnowledgeCatalog, LibraryEntry } from './knowledge-catalog';
import type { KnowledgePointGroup, KnowledgePoints } from './knowledge-points';

export interface GraphRevision {
  kbVersion: string | null;
  snapshotSha256: string | null;
  archivedEntries: number;
  learningEntries: number;
}

/** A tiny generation pointer. All assets are addressed by their compressed SHA-256. */
export interface KnowledgeViewManifest extends GraphRevision {
  schema: 1;
  builtAt: string;
  catalog: string;
  points: string;
  /** Optional compact model recognition for the offline diagnostic worker. */
  intake?: string;
  chunks: number;
}
export interface PublishedCatalog {
  catalog: KnowledgeCatalog;
  pageSize: number;
  rowsPerShard: number;
  // ID order follows the unfiltered public library, including the interleaved learning rows.
  directory: string;
  /** Older publications have only the full directory used by advanced search. */
  entryRanges?: EntryRange[];
  shards: string[];
  filters: string;
  search: string[];
  searchIndex?: string;
  rowsPerSearchBlock: number;
}

export type ArchiveProfile = Extract<LibraryFiltersRow, { collection: 'archive' }> &
  Pick<CatalogEntry, 'configuration' | 'driveConfiguration' | 'emissionStage'> & {
    links: { component_id: string; part_ids: string[] }[];
  };
export type CatalogProfile = ArchiveProfile | Extract<LibraryFiltersRow, { collection: 'learning' }>;

/** Small reusable descriptors. Keep the edition of each match until reading the evidence. */
export interface PublishedFilters {
  common: CommonFrameworkDefinition;
  profiles: CatalogProfile[];
  primary: number[];
  alternatives: Record<number, number[]>;
  // Most IDs only occur in their own entry. Keep just the cross-references.
  mentions: [position: number, edition: number, token: string][];
}

export type LibraryRecord = LibraryEntry | LibraryEntry[];
export type LibraryText = string | string[];

const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function isGraphRevision(value: unknown): value is GraphRevision {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<GraphRevision>;
  return (v.kbVersion === null || typeof v.kbVersion === 'string') &&
    (v.snapshotSha256 === null || digest(v.snapshotSha256)) &&
    count(v.archivedEntries) && count(v.learningEntries);
}

export function isViewManifest(value: unknown): value is KnowledgeViewManifest {
  if (!isGraphRevision(value)) return false;
  const v = value as Partial<KnowledgeViewManifest>;
  return v.schema === 1 && !!v.kbVersion && digest(v.snapshotSha256) &&
    typeof v.builtAt === 'string' && Number.isFinite(Date.parse(v.builtAt)) &&
    digest(v.catalog) && digest(v.points) && (v.intake === undefined || digest(v.intake)) && count(v.chunks) && v.chunks >= value.archivedEntries + value.learningEntries;
}

export function sameRevision(a: GraphRevision, b: GraphRevision) {
  return a.kbVersion === b.kbVersion && a.snapshotSha256 === b.snapshotSha256 &&
    a.archivedEntries === b.archivedEntries && a.learningEntries === b.learningEntries;
}

export function isNewerView(current: KnowledgeViewManifest, next: KnowledgeViewManifest) {
  return Date.parse(next.builtAt) > Date.parse(current.builtAt) &&
    (!sameRevision(current, next) || current.catalog !== next.catalog || current.points !== next.points);
}

// The public count is known before the first block arrives. For large
// releases keep just one reference per slot and no insertion-order list.
// The hash only selects a starting slot. Equality is always full ID equality.
function pointIds(expected: number): (id: string) => boolean {
  const overflow = new Set<string>();
  const insert = (id: string) => {
    const before = overflow.size;
    return overflow.add(id).size !== before;
  };
  // Never size an unbounded allocation from a server-supplied number.
  if (!Number.isSafeInteger(expected) || expected < 32768 || expected > 1_500_000) return insert;
  const size = 2 ** Math.ceil(Math.log2(expected * 4 / 3));
  const slots = new Array<string | undefined>(size);
  return id => {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    const start = hash ^ (hash >>> 16);
    // A long probe chain falls back to Set. Slots never move or clear
    // during validation, so a repeated ID will follow the same path.
    for (let probe = 0; probe < 32; probe++) {
      const index = (start + probe) & (size - 1);
      const prior = slots[index];
      if (prior === id) return false;
      if (prior === undefined) {
        slots[index] = id;
        return true;
      }
    }
    return insert(id);
  };
}

/** Accept complete groups or small runs from the same group. Both the
 * static build and the streaming client check every public ID exactly once. */
export function checkPointBlocks(expected: GraphRevision) {
  const unique = pointIds(expected.archivedEntries + expected.learningEntries);
  let archived = 0, total = 0;
  return {
    add(group: KnowledgePointGroup) {
      if (!group || (group.collection !== 'archive' && group.collection !== 'learning') ||
          typeof group.label !== 'string' || !Array.isArray(group.entries)) throw new Error('Invalid knowledge point group');
      for (const row of group.entries) {
        if (!Array.isArray(row) || row.length !== 2 || !row[0] || typeof row[0] !== 'string' ||
            typeof row[1] !== 'string' || !row[1].trim() || !unique(row[0])) throw new Error('Invalid or repeated knowledge point');
        total++;
      }
      if (group.collection === 'archive') archived += group.entries.length;
      if (archived > expected.archivedEntries || total - archived > expected.learningEntries) {
        throw new Error('Too many knowledge points');
      }
    },
    finish(points: Pick<KnowledgePoints, 'kbVersion' | 'snapshotSha256'>) {
      if (points.kbVersion !== expected.kbVersion || points.snapshotSha256 !== expected.snapshotSha256) {
        throw new Error('Knowledge graph generation mismatch');
      }
      if (archived !== expected.archivedEntries || total - archived !== expected.learningEntries) {
        throw new Error('Knowledge point totals disagree with the catalog');
      }
    },
  };
}

export function checkedPoints(data: unknown, expected: GraphRevision): KnowledgePoints {
  const points = data as KnowledgePoints;
  if (!points || !Array.isArray(points.groups)) throw new Error('Invalid knowledge graph');
  const check = checkPointBlocks(expected);
  for (const group of points.groups) check.add(group);
  check.finish(points);
  return points;
}

export function assertCatalogGeneration(data: PublishedCatalog, expected: KnowledgeViewManifest) {
  const base = data?.catalog;
  if (!base?.totals || !sameRevision(expected, { ...base.totals, kbVersion: base.kbVersion ?? null, snapshotSha256: base.snapshotSha256 ?? null }) ||
      base.totals.entries !== expected.archivedEntries + expected.learningEntries ||
      !count(data.pageSize) || !data.pageSize || !count(data.rowsPerShard) || !data.rowsPerShard ||
      data.rowsPerShard % data.pageSize !== 0 || !digest(data.filters) ||
      !count(data.rowsPerSearchBlock) || !data.rowsPerSearchBlock || !Array.isArray(data.search) ||
      data.search.length !== Math.ceil(base.totals.entries / data.rowsPerSearchBlock) || !data.search.every(digest) ||
      (data.searchIndex !== undefined && !digest(data.searchIndex)) ||
      (data.entryRanges !== undefined && (!Array.isArray(data.entryRanges) ||
        data.entryRanges.length !== Math.ceil(base.totals.entries / ENTRY_RANGE_SIZE) ||
        !data.entryRanges.every((range, i, ranges) => range && typeof range.first === 'string' &&
          range.first > (i ? ranges[i - 1].first : '') && digest(range.digest)))) ||
      !digest(data.directory) || !Array.isArray(data.shards) ||
      data.shards.length !== Math.ceil(base.totals.entries / data.rowsPerShard) || !data.shards.every(digest)) {
    throw new Error('Knowledge catalog generation mismatch');
  }
}

/** Map a page of one collection back to the interleaved catalog, without retaining every record. */
export function libraryPosition(index: number, type: LibraryEntry['collection'] | 'all', counts: GraphRevision) {
  if (type === 'all') return index;
  const pairs = Math.min(counts.archivedEntries, counts.learningEntries);
  return index >= pairs ? index + pairs : index * 2 + Number(type === 'learning');
}
