import { shareSubjects } from './table-subjects';
import type { collectIndexedModels, ResolvedScope } from '../server/knowledge/scope';
import type { VectorStatistics } from '../server/knowledge/vectorRecall';
import type { ArchiveSource } from '../server/knowledge/archive';
import type { IndexedChunk, PreparedFact, RetrievalData } from '../server/knowledge/retrieval-data';
import type { KnowledgeChunk } from '../server/knowledge/types';
import type { KnowledgeCausalEdges } from './knowledge-causal';
import { sameRevision, type KnowledgeViewManifest } from './knowledge-view';

// Repeated manual, model, applicability, risk and diagnostic-coverage fields
// share one profile. Per-entry evidence and normalized search text stay separate.
type Evidence = Pick<KnowledgeChunk, 'heading' | 'text' | 'entryId' | 'locator' | 'pages' | 'indexedReference' | 'faultCodes' | 'trialSample'>;
type Scope = Omit<KnowledgeChunk, keyof Evidence>;
export type RetrievalProfile = [Scope, string];
export type PackedView = [number, Evidence & Pick<KnowledgeChunk, 'scopeBoundary'>, Omit<IndexedChunk, 'chunk' | 'applicabilityKey'>];
export type PackedFact = PackedView[];
export interface CompiledRetrieval extends Omit<RetrievalData, 'chunks' | 'prepared' | 'causal' | 'vectorScan'> {
  schema: 1;
  count: number;
  vectors: VectorStatistics;
  perPart: number;
  profiles: RetrievalProfile[];
  parts: string[];
  vocabulary: ReturnType<typeof collectIndexedModels>;
  locationsById: number[];
  /** Canonical ordinal for each file position. Never resolve ties by load order. */
  ordinals: number[];
  tableRows?: Record<string, number[]>;
  /** Manual -> sorted [part, ...caption buckets]. No duplicate label strings. */
  figures?: Record<string, number[][]>;
  ranges: { profiles: number[]; global: boolean; learning: number; archived: number; brands: string[]; models: string[] }[];
  sources: ArchiveSource[];
  causal: KnowledgeCausalEdges;
}

export function packView(view: IndexedChunk, profiles: RetrievalProfile[], ids: Map<string, number>): PackedView {
  const { chunk, applicabilityKey, ...terms } = view;
  const { heading, text, entryId, locator, pages, indexedReference, faultCodes, trialSample, scopeBoundary, ...scope } = chunk;
  // Only SPN/FMI tables use the original boundary text for whole-part market
  // filtering. All other boundary checks require an entry ID and happen on
  // the selected row. Preserve their applicability key and load the complete
  // wording with the evidence instead of expanding every edition at startup.
  const record: RetrievalProfile = [
    scope.spnFmiTable && scopeBoundary !== undefined ? { ...scope, scopeBoundary } : scope,
    applicabilityKey,
  ];
  const key = JSON.stringify(record);
  let index = ids.get(key);
  if (index === undefined) {
    index = profiles.length;
    ids.set(key, index);
    profiles.push(record);
  }
  return [index, { heading, text, entryId, locator, pages, indexedReference, faultCodes, trialSample,
    ...(!scope.spnFmiTable && scopeBoundary !== undefined ? { scopeBoundary } : {}) }, terms];
}

export function unpackView(row: PackedView, profiles: RetrievalProfile[]): IndexedChunk {
  const [number, evidence, terms] = row;
  const profile = profiles[number];
  if (!Number.isSafeInteger(number) || !profile || !profile[0]?.source || !profile[1] ||
      typeof evidence?.text !== 'string' || typeof evidence.heading !== 'string' ||
      typeof terms?.heading !== 'string' || typeof terms.haystack !== 'string') throw new Error('Invalid compiled knowledge record');
  const [scope, applicabilityKey] = profile;
  if (Object.hasOwn(evidence, 'scopeBoundary') &&
      (scope.scopeBoundary !== undefined || scope.spnFmiTable || typeof evidence.scopeBoundary !== 'string')) {
    throw new Error('Invalid or conflicting evidence boundary');
  }
  const chunk = { ...scope, ...evidence };
  return { chunk, applicabilityKey, heading: terms.heading, haystack: terms.haystack, requiredSubjects: shareSubjects(terms.requiredSubjects, terms.figureSubjects),
    ...(terms.manualTopic ? { manualTopic: terms.manualTopic } : {}),
    tableSymptom: terms.tableSymptom, tableBoxes: terms.tableBoxes, figureSubjects: terms.figureSubjects };
}

/** Binary search only the terms in this question. A corpus of 100k documents
 * has over half a million repeated features, so no per-feature object graph. */
export function vectorDictionary({ hashes, frequencies }: VectorStatistics) {
  return { get(hash: number) {
    let lo = 0, hi = hashes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (hashes[mid] < hash) lo = mid + 1;
      else hi = mid;
    }
    return hashes[lo] === hash ? frequencies[lo] : undefined;
  } };
}

/** One directory key per book and table row, not one per position.
 * The normal ranker still selects the exact column and applicable edition. */
export function tableRowKey(manual: string, cell: string) {
  return manual + '｜' + cell.slice(0, cell.lastIndexOf('＋'));
}

export function rimTyreKey(manual: string, cell: string) {
  return manual + '｜' + cell.split('＋')[1];
}

/** Restrict only complete, single-book questions with a known index row.
 * Older snapshots and missing/invalid pointers fall back to the normal search. */
export function tableParts(data: CompiledRetrieval, scope: Pick<ResolvedScope, 'models' | 'manualNumbers'>,
  requested: Set<string>, fields: ReadonlySet<string>) {
  if (!data.tableRows || requested.size || scope.models.length !== 1 ||
      scope.manualNumbers?.length !== 1 ||
      (fields.size !== 3 && !(fields.size === 4 && [...fields][0].startsWith('胎压规格')))) return;
  const manual = scope.manualNumbers[0];
  const cell = [...fields].join('＋');
  const direct = data.tableRows[tableRowKey(manual, cell)];
  // A mistyped rim part must not force the browser to fetch an entire book.
  // All exact hits contain this tyre. The ranker still checks the part,
  // diagram, axle and position, so another row can never stand in for it.
  const ids = direct === undefined && cell.startsWith('轮辋表型') && cell.includes('＋轮辋胎号')
    ? data.tableRows[rimTyreKey(manual, cell)] : direct;
  return modelParts(data, scope.models[0], ids);
}

// This is a prefilter for transport only. Buckets can collide. Retain
// every matching shard, including alternate and ambiguous illustrations.
// The full key, model, issue, market and serial are checked after loading.
export function figureBucket(key: string): number {
  let value = 0;
  for (let i = 0; i < key.length; i++) value = (Math.imul(value, 31) + key.charCodeAt(i)) & 0xffff;
  return value;
}

export function figureParts(data: CompiledRetrieval, scope: Pick<ResolvedScope, 'models' | 'manualNumbers'>, key: string) {
  if (!key || !data.figures || scope.models.length !== 1 || scope.manualNumbers?.length !== 1) return;
  const indexes = data.figures[scope.manualNumbers[0]];
  if (!Array.isArray(indexes) || !indexes.length) return;
  const target = figureBucket(key);
  const candidates: number[] = [];
  let prior = -1;
  for (const row of indexes) {
    if (!Array.isArray(row) || row.length < 2 || !Number.isSafeInteger(row[0]) ||
        !data.ranges[row[0]] || row[0] <= prior) return;
    prior = row[0];
    if (row.includes(target, 1)) candidates.push(prior);
  }
  // On a miss (e.g. a wrong page) read only this book's illustration
  // shards. They still go through the same no-substitution checks.
  return candidates.length ? candidates : indexes.map(row => row[0]);
}

export function controllerRowKey(manual: string, controller: string) {
  return manual + '｜控制器' + controller;
}

/** All rows of the named controller, including alternative editions. This
 * narrows asset reads only. Applicability and exact codes are checked later. */
export function controllerParts(data: CompiledRetrieval, scope: Pick<ResolvedScope, 'models' | 'manualNumbers'>,
  requests: readonly { controller?: string; number: string; incomplete?: boolean }[]) {
  if (!data.tableRows || scope.models.length !== 1 || scope.manualNumbers?.length !== 1 ||
      requests.length !== 1 || !requests[0].controller || requests[0].incomplete ||
      !/^[0-9]{1,7}[.][0-9]{1,2}$/.test(requests[0].number)) return;
  const key = controllerRowKey(scope.manualNumbers[0], requests[0].controller);
  return modelParts(data, scope.models[0], data.tableRows[key]);
}

export function modelParts(data: CompiledRetrieval, model: string, ids?: number[]) {
  if (!Array.isArray(ids) || !ids.length || ids.some((i, at) =>
    !Number.isSafeInteger(i) || !data.ranges[i] || at && i <= ids[at - 1])) return;
  const candidates = ids.filter(i => data.ranges[i].models.includes(model));
  return candidates.length ? candidates : undefined;
}

/** Each exported entry and all of its edition views occupy one shard.
 * This selector is only for explicit document reads. Diagnostic retrieval
 * still needs model-wide and global evidence even if it mentions an ID. */
export function directEntryParts(data: CompiledRetrieval, id: string) {
  const position = data.vocabulary.referenceIds.indexOf(id);
  const part = data.locationsById[position];
  return position >= 0 && Number.isSafeInteger(part) && part >= 0 && part < data.parts.length ? [part] : [];
}

/** A superset of all eligible evidence, before the regular retriever applies
 * full model, edition, component, region and serial-number checks. */
export function relevantParts(data: CompiledRetrieval, scope: Pick<ResolvedScope, 'models' | 'brand'>, requested: Set<string>,
  mayApply?: (profile: Scope) => boolean) {
  const model = scope.models.find(item => item !== '国三' && item !== '国四');
  const byId = new Set<number>();
  if (requested.size) data.vocabulary.referenceIds.forEach((id, i) => {
    if (requested.has(id)) byId.add(data.locationsById[i]);
  });
  return data.ranges.flatMap((part, i) => {
    if (part.global || byId.has(i)) return [i];
    if (model) return part.models.includes(model) ? [i] : [];
    if (scope.brand ? !part.brands.includes(scope.brand) : requested.size) return [];
    // For broad questions omit a whole part only if no edition in it can
    // apply. The regular retriever still checks every individual result.
    return !mayApply || part.profiles.some(n => mayApply(data.profiles[n][0])) ? [i] : [];
  });
}

function unpackPart(data: CompiledRetrieval, part: number, value: unknown) {
  const records = value as PackedFact[];
  if (!Array.isArray(records) || records.length !== Math.min(data.perPart, data.count - part * data.perPart)) {
    throw new Error('Incomplete compiled knowledge part');
  }
  let archive = 0, learning = 0;
  const facts = records.map(record => {
    if (!Array.isArray(record) || !record.length) throw new Error('Missing compiled knowledge evidence');
    const first = unpackView(record[0], data.profiles);
    const views = record.length === 1 ? first : [first, ...record.slice(1).map(item => unpackView(item, data.profiles))];
    if (Array.isArray(views) && views.some(view => !view.chunk.entryId || view.chunk.entryId !== first.chunk.entryId)) {
      throw new Error('Unrelated evidence in a compiled knowledge record');
    }
    if (first.chunk.entryId) {
      if (first.chunk.diagnosticEvidence === false && first.chunk.entryType === '通识学习') learning++;
      else archive++;
    }
    return views;
  });
  if (archive !== data.ranges[part].archived || learning !== data.ranges[part].learning) throw new Error('Compiled knowledge counts differ');
  return facts;
}

export interface PositionComponents {
  components: (readonly string[])[];
  byPosition: number[];
}

/** The caller verifies each compressed resource. Commit a new selection only
 * after every part succeeds, retaining at most the current turn's selection. */
export function compiledReader(data: CompiledRetrieval, expected: KnowledgeViewManifest, positions?: PositionComponents) {
  if (data?.schema !== 1 || !sameRevision(data, expected) || data.count !== expected.chunks ||
      data.causal?.kbVersion !== expected.kbVersion || data.causal?.snapshotSha256 !== expected.snapshotSha256 ||
      !Number.isSafeInteger(data.perPart) || data.perPart < 1 || data.perPart > 8192 ||
      !Array.isArray(data.profiles) || !Array.isArray(data.sources) || !Array.isArray(data.parts) ||
      data.parts.length !== Math.ceil(data.count / data.perPart) || data.ranges?.length !== data.parts.length ||
      !Array.isArray(data.vocabulary?.referenceIds) || data.locationsById?.length !== data.vocabulary.referenceIds.length ||
      data.locationsById.some(part => !Number.isSafeInteger(part) || part < -1 || part >= data.parts.length) ||
      data.ranges.some(part => !Array.isArray(part.profiles) || !part.profiles.length ||
        part.profiles.some(n => !Number.isInteger(n) || !data.profiles[n])) ||
      data.ranges.reduce((n, part) => n + part.archived, 0) !== expected.archivedEntries ||
      data.ranges.reduce((n, part) => n + part.learning, 0) !== expected.learningEntries) throw new Error('Invalid compiled knowledge generation');
  if (!Array.isArray(data.ordinals) || data.ordinals.length !== data.count) throw new Error('Missing knowledge order');
  const seen = new Uint8Array(data.count);
  for (const position of data.ordinals) {
    if (!Number.isInteger(position) || position < 0 || position >= data.count || seen[position]) throw new Error('Invalid knowledge order');
    seen[position] = 1;
  }
  const { hashes, frequencies, norms } = data.vectors ?? {};
  if (!Array.isArray(norms) || norms.length !== data.count || norms.some(norm => !Number.isFinite(norm) || norm <= 0) ||
      !Array.isArray(hashes) || !Array.isArray(frequencies) || hashes.length !== frequencies.length ||
      hashes.some((hash, i) => (hash >>> 0) !== hash || (i > 0 && hashes[i - 1] >= hash)) ||
      frequencies.some(df => !Number.isSafeInteger(df) || df < 2 || df > data.count)) throw new Error('Invalid compiled vector statistics');
  const documentFrequency = vectorDictionary(data.vectors);
  let cached = new Map<number, PreparedFact[]>();
  let previous: RetrievalData | undefined;

  return async (read: (sha: string) => Promise<unknown>, selection = [...data.parts.keys()]): Promise<RetrievalData> => {
    if (selection.some((i, at) => !Number.isInteger(i) || i < 0 || i >= data.parts.length || (at && selection[at - 1] >= i))) {
      throw new Error('Invalid knowledge part selection');
    }
    if (previous && cached.size === selection.length && selection.every(i => cached.has(i))) return previous;
    const next = new Map<number, PreparedFact[]>();
    const pending = selection.values();
    const load = async () => {
      for (const part of pending) {
        next.set(part, cached.get(part) ?? unpackPart(data, part, await read(data.parts[part])));
      }
    };
    await Promise.all([load(), load()]);
    const prepared: PreparedFact[] = [], lengths: number[] = [];
    const selected: Record<string, readonly string[]> = {};
    const append = (fact: PreparedFact, position: number) => {
      if (positions && positions.byPosition[position] !== -1) {
        const { entryId } = (Array.isArray(fact) ? fact[0] : fact).chunk;
        const list = positions.components[positions.byPosition[position]];
        if (!entryId || entryId === '__proto__' || !list || Object.hasOwn(selected, entryId)) {
          throw new Error('Invalid selected component reference');
        }
        selected[entryId] = list;
      }
      prepared.push(fact);
      lengths.push(norms[position]);
    };
    // A controller row or table lookup may load just 600 out of 680k
    // facts. Sort only their physical offsets, with no full sparse array
    // per turn. For broad searches a single linear scatter is cheaper.
    const upperBound = selection.length * data.perPart;
    if (upperBound * 32 < data.count) {
      const offsets: number[] = [];
      for (const part of selection) {
        const start = part * data.perPart;
        const end = start + next.get(part)!.length;
        for (let slot = start; slot < end; slot++) offsets.push(slot);
      }
      offsets.sort((a, b) => data.ordinals[a] - data.ordinals[b]);
      for (const slot of offsets) {
        const part = Math.floor(slot / data.perPart);
        append(next.get(part)![slot % data.perPart], data.ordinals[slot]);
      }
    } else {
      const ordered: PreparedFact[] = new Array(data.count);
      for (const part of selection) {
        const offset = part * data.perPart;
        next.get(part)!.forEach((fact, i) => { ordered[data.ordinals[offset + i]] = fact; });
      }
      ordered.forEach(append);
    }
    const chunks = prepared.map(view => Array.isArray(view) ? view[0].chunk : view.chunk);
    const textAt = (position: number) => {
      const view = prepared[position];
      return Array.isArray(view) ? view[0].heading : view.haystack;
    };
    const { kbVersion, snapshotSha256, fileCount, retrievalOrganization, manualSourceIds, archivedEntries, learningEntries, causal } = data;
    cached = next;
    previous = { kbVersion, snapshotSha256, fileCount, manualSourceIds, archivedEntries, learningEntries,
      retrievalOrganization: positions ? { ...retrievalOrganization, entryComponents: selected } : retrievalOrganization,
      causal, chunks, prepared, vectorScan: { documents: data.count, documentFrequency, norms: lengths, textAt } };
    return previous;
  };
}
