import { decodeSearchIndex, mayContain, searchProbes } from '../../../shared/library-search-index';
import { isCommonDefinition } from '../../../shared/common-knowledge';
import { canonicalCatalogBrand, type CatalogEntry, type CatalogFilters, type KnowledgeCatalog,
  type KnowledgeLibrary, type LibraryEntry } from '../../../shared/knowledge-catalog';
import { evidenceWindow, matchesMachineEvidence, isKnowledgeIdTerm, libraryCitation, libraryTerms, matchesLibraryFilters, selectCatalogScope } from '../../../shared/catalog-selection';
import type { ArchiveProfile, CatalogProfile, LibraryRecord, LibraryText, PublishedCatalog,
  PublishedFilters } from '../../../shared/knowledge-view';

export type ReadAsset = (sha: string, signal: AbortSignal) => Promise<unknown>;
export type RowRef = { position: number; edition: number };
type ScopedRow = RowRef & ArchiveProfile & { entryId: string };

function isProfile(row: CatalogProfile): boolean {
  if (row?.collection === 'learning') return typeof row.topic === 'string' &&
    (!row.learningKind || row.learningKind === 'terminology');
  return row?.collection === 'archive' && typeof row.brand === 'string' && typeof row.entryType === 'string' &&
    Array.isArray(row.models) && row.models.every(model => typeof model === 'string') &&
    Array.isArray(row.links) && row.links.every(link => typeof link?.component_id === 'string' && Array.isArray(link.part_ids));
}

const navigation = new WeakMap<PublishedCatalog, PublishedFilters>();
async function getFilters(data: PublishedCatalog, read: ReadAsset, signal: AbortSignal) {
  const cached = navigation.get(data);
  if (cached) return cached;
  const scope = await read(data.filters, signal) as PublishedFilters;
  const valid = (key: number) => Number.isSafeInteger(key) && key >= 0 && key < scope.profiles.length;
  if (!scope || !isCommonDefinition(scope.common) || !Array.isArray(scope.profiles) || !scope.profiles.every(isProfile) ||
      !Array.isArray(scope.primary) || scope.primary.length !== data.catalog.totals.entries || !scope.primary.every(valid) ||
      !Array.isArray(scope.mentions) || !scope.mentions.every(row => Array.isArray(row) && row.length === 3 &&
        Number.isSafeInteger(row[0]) && Number.isSafeInteger(row[1]) && typeof row[2] === 'string') ||
      !scope.alternatives || !Object.entries(scope.alternatives).every(([i, keys]) => /^\d+$/.test(i) &&
        Number(i) < scope.primary.length && Array.isArray(keys) && keys.length && keys.every(valid))) {
    throw new Error('Invalid compact catalog filters');
  }
  navigation.set(data, scope);
  return scope;
}

async function readShard(data: PublishedCatalog, part: number, read: ReadAsset, signal: AbortSignal) {
  const rows = await read(data.shards[part], signal) as LibraryRecord[];
  signal.throwIfAborted();
  const expected = Math.min(data.rowsPerShard, data.catalog.totals.entries - part * data.rowsPerShard);
  if (!Array.isArray(rows) || rows.length !== expected) throw new Error('Incomplete library shard');
  return rows;
}

/** A citation includes the manual. All editions are co-located in a single
 * verified row. Never substitute the primary edition for a missing one. */
export async function citedEdition(data: PublishedCatalog, position: number, pair: { entry: string; source: string },
  read: ReadAsset, signal: AbortSignal) {
  if (position < 0) return [];
  const rows = await readShard(data, Math.floor(position / data.rowsPerShard), read, signal);
  const row = rows[position % data.rowsPerShard];
  const editions = Array.isArray(row) ? row : [row];
  if (!editions.length || editions.some(item => item?.entryId !== pair.entry)) throw new Error('Knowledge point and evidence differ');
  const matches = editions.filter(item => item.collection === 'archive' && item.sourceId === pair.source);
  if (matches.length > 1) throw new Error('Ambiguous source edition');
  return matches;
}

/** At most three decoded evidence shards are live at once. Keep only the requested rows. */
export async function materialize(data: PublishedCatalog, refs: RowRef[], read: ReadAsset, signal: AbortSignal, ids?: string[]) {
  const requests = new Map<number, number[]>();
  refs.forEach(({ position }, slot) => {
    const part = Math.floor(position / data.rowsPerShard);
    const slots = requests.get(part) ?? [];
    slots.push(slot);
    requests.set(part, slots);
  });
  const entries = new Array<LibraryEntry>(refs.length);
  const queue = requests.entries();
  async function worker() {
    for (const [part, slots] of queue) {
      signal.throwIfAborted();
      const rows = await readShard(data, part, read, signal);
      for (const slot of slots) {
        const { position, edition } = refs[slot];
        const row = rows[position % data.rowsPerShard];
        const entry = Array.isArray(row) ? row[edition] : edition === 0 ? row : undefined;
        if (!entry || (ids && ids[position] !== entry.entryId)) throw new Error('Knowledge point and evidence differ');
        entries[slot] = entry;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(requests.size, 3) }, worker));
  signal.throwIfAborted();
  return entries;
}

function matchingRows(scope: PublishedFilters, ids: string[], brand?: string, model?: string): ScopedRow[] {
  // At archive level only IDs linked to the common framework contribute to the matrix.
  const relevant = model ? undefined : new Set(scope.common.links.map(link => link.entryId));
  const rows: ScopedRow[] = [];
  for (let position = 0; position < ids.length; position++) {
    if (relevant && !relevant.has(ids[position])) continue;
    const extra = scope.alternatives[position];
    for (let edition = 0; edition <= (extra?.length ?? 0); edition++) {
      const profile = scope.profiles[edition ? extra[edition - 1] : scope.primary[position]];
      if (profile.collection === 'archive' && (!model || (profile.brand === brand && profile.models.includes(model)))) {
        rows.push({ ...profile, position, edition, entryId: ids[position] });
      }
    }
  }
  return rows;
}

function asCatalogEntry(entry: LibraryEntry): CatalogEntry {
  if (entry.collection !== 'archive') throw new Error('Learning record cannot be machine evidence');
  const { collection, brand, models, ...evidence } = entry;
  if (!brand || !models.length || collection !== 'archive') throw new Error('Machine evidence has no scope');
  return evidence;
}

const searchIndexes = new WeakMap<PublishedCatalog, Uint8Array[]>();

async function optionalIndex(data: PublishedCatalog, read: ReadAsset, signal: AbortSignal) {
  if (!data.searchIndex) return;
  const cached = searchIndexes.get(data);
  if (cached) return cached;
  try {
    const raw = await read(data.searchIndex, signal);
    signal.throwIfAborted();
    const bits = decodeSearchIndex(raw, data.search);
    if (bits) searchIndexes.set(data, bits);
    return bits;
  } catch {
    // Older deployments or an unavailable accelerator still have complete
    // text shards. Never fall back on an abort or on a missing text shard.
    signal.throwIfAborted();
  }
}

// Only the latest completed selection can be reused across pages. The
// array contains 0 for a miss and edition + 1 for a hit. No bodies or
// normalized text are retained. The catalog is the generation boundary.
type Selection = { editions: Uint32Array; total: number };
const recent = new WeakMap<PublishedCatalog, Selection & { key: string }>();

async function matchLibrary(data: PublishedCatalog, ids: string[], scope: PublishedFilters, filters: CatalogFilters,
  read: ReadAsset, signal: AbortSignal): Promise<Selection> {
  const terms = libraryTerms(filters.q?.trim() ?? '');
  const brand = filters.model ? canonicalCatalogBrand(filters.brand) : undefined;
  const key = JSON.stringify({ ...filters, page: undefined });
  const last = recent.get(data);
  if (last && last.key === key) return last;
  const editions = new Uint32Array(ids.length);
  let total = 0;
  const single = filters.entry ? ids.indexOf(filters.entry) : undefined;
  const idTerm = terms.length === 1 && isKnowledgeIdTerm(terms[0]) ? terms[0] : undefined;
  const mentions = new Map<number, Set<number>>();
  if (idTerm) {
    for (const [position, edition, token] of scope.mentions) {
      if (!token.startsWith(idTerm)) continue;
      const candidates = mentions.get(position) ?? new Set<number>();
      candidates.add(edition);
      mentions.set(position, candidates);
    }
  }
  const size = data.rowsPerSearchBlock;
  const scan = terms.length > 0 && !idTerm;
  const eligible = scope.profiles.map(profile => matchesLibraryFilters(profile, filters, brand));
  const blocks: number[] = [];
  // Evaluate the cheap filters first. A secondary edition can be the
  // only matching model, so testing just the primary would lose records.
  for (let offset = 0; offset < ids.length; offset += size) {
    if (single !== undefined && (single < offset || single >= offset + size)) continue;
    const end = Math.min(offset + size, ids.length);
    for (let i = single ?? offset; i < end; i++) {
      if (eligible[scope.primary[i]] || scope.alternatives[i]?.some(index => eligible[index])) {
        blocks.push(offset);
        break;
      }
      if (single !== undefined) break;
    }
  }
  const probes = scan && blocks.length > 3 ? searchProbes(terms) : [];
  const index = probes.length ? await optionalIndex(data, read, signal) : undefined;
  for (const offset of blocks) {
    signal.throwIfAborted();
    const end = Math.min(offset + size, ids.length);
    if (index && !mayContain(index[offset / size], probes)) continue;
    const block = scan ? await read(data.search[offset / size], signal) as LibraryText[] : undefined;
    signal.throwIfAborted();
    if (scan && (!Array.isArray(block) || block.length !== end - offset)) throw new Error('Invalid search block');
    for (let position = offset; position < end; position++) {
      if (filters.entry && position !== single) continue;
      const matchId = !idTerm || ids[position].normalize('NFKC').toLocaleLowerCase().includes(idTerm);
      if (!matchId && !mentions.has(position)) continue;
      const additional = scope.alternatives[position];
      const row = block?.[position - offset];
      for (let edition = 0; edition <= (additional?.length ?? 0); edition++) {
        if (!matchId && !mentions.get(position)?.has(edition)) continue;
        if (!eligible[edition ? additional[edition - 1] : scope.primary[position]]) continue;
        if (block) {
          const text = Array.isArray(row) ? row[edition] : !edition ? row : undefined;
          if (typeof text !== 'string') throw new Error('Incomplete edition search record');
          if (!terms.every(term => text.includes(term))) continue;
        }
        editions[position] = edition + 1;
        total++;
        break;
      }
    }
  }
  signal.throwIfAborted();
  if (scan) recent.set(data, { key, editions, total });
  return { editions, total };
}

async function findLibrary(data: PublishedCatalog, ids: string[], scope: PublishedFilters, filters: CatalogFilters,
  read: ReadAsset, signal: AbortSignal): Promise<KnowledgeLibrary> {
  const query = filters.q?.trim() ?? '';
  const citation = libraryCitation(libraryTerms(query));
  if (citation) {
    // A citation needs only its own evidence shard. Check the actual
    // edition's source, not an embedded reference or another model.
    const position = ids.indexOf(citation.entry);
    const brand = filters.model ? canonicalCatalogBrand(filters.brand) : undefined;
    const refs = position < 0 || (filters.entry && filters.entry !== citation.entry) ? []
      : [scope.primary[position], ...(scope.alternatives[position] ?? [])]
        .flatMap((index, edition) => matchesLibraryFilters(scope.profiles[index], filters, brand) ? [{ position, edition }] : []);
    const entry = (await materialize(data, refs, read, signal, ids))
      .find(item => item.collection === 'archive' && item.sourceId === citation.source);
    return { collection: filters.collection ?? 'all', query, page: 1, pageSize: data.pageSize,
      total: entry ? 1 : 0, entries: entry ? [entry] : [] };
  }
  const { editions, total } = await matchLibrary(data, ids, scope, filters, read, signal);
  const { pageSize } = data;
  const page = Math.min(Number(filters.page ?? 1), Math.max(1, Math.ceil(total / pageSize)));
  const selected: RowRef[] = [];
  let skip = (page - 1) * pageSize;
  for (let position = 0; position < editions.length && selected.length < pageSize; position++) {
    if (editions[position] && skip-- <= 0) selected.push({ position, edition: editions[position] - 1 });
  }
  const entries = await materialize(data, selected, read, signal, ids);
  return { collection: filters.collection ?? 'all', query: filters.q?.trim() ?? '', page, pageSize, total, entries };
}


// One query per immutable generation. Store only the compact source positions,
// never the potentially hundreds of MB of matching bodies. A page change can
// reuse the positions, while a different edition or scope starts a fresh scan.
const lastMatch = new WeakMap<PublishedCatalog, { key: string; rows: RowRef[] }>();

async function matchingEvidence(data: PublishedCatalog, ids: string[], filters: CatalogFilters, rows: ScopedRow[],
  read: ReadAsset, signal: AbortSignal): Promise<RowRef[]> {
  const terms = libraryTerms(filters.evidenceQuery ?? '');
  if (!terms.length) return rows;
  const key = JSON.stringify([filters.brand, filters.model, filters.component, filters.part, filters.symptom,
    filters.configuration, filters.driveConfiguration, filters.emissionStage, terms]);
  const prior = lastMatch.get(data);
  if (prior?.key === key) return prior.rows;
  const matches: RowRef[] = [];
  // Rows are in physical shard order, including each applicable edition.
  // Cap each read to the same three-shard budget as materialize().
  for (let start = 0; start < rows.length;) {
    signal.throwIfAborted();
    let end = start, previous = -1, blocks = 0;
    while (end < rows.length) {
      const part = Math.floor(rows[end].position / data.rowsPerShard);
      if (part !== previous && ++blocks > 3) break;
      previous = part;
      end++;
    }
    const section = await materialize(data, rows.slice(start, end), read, signal, ids);
    section.forEach((entry, i) => {
      if (!matchesMachineEvidence(asCatalogEntry(entry), terms)) return;
      const { position, edition } = rows[start + i];
      matches.push({ position, edition });
    });
    start = end;
  }
  signal.throwIfAborted();
  lastMatch.set(data, { key, rows: matches });
  return matches;
}

export async function filteredCatalog(data: PublishedCatalog, ids: string[], filters: CatalogFilters, read: ReadAsset,
  signal: AbortSignal): Promise<KnowledgeCatalog> {
  const scope = await getFilters(data, read, signal);
  signal.throwIfAborted();
  const { result, selectedRows } = selectCatalogScope(data.catalog, scope.common, filters,
    (brand, model) => matchingRows(scope, ids, brand, model),
    (row, component, part) => row.links.some(link => link.component_id === component && (!part || link.part_ids.includes(part))));
  if (result.selected) {
    let visible: RowRef[] = selectedRows;
    if (filters.evidencePage) {
      const matches = await matchingEvidence(data, ids, filters, selectedRows, read, signal);
      const { start, end, evidence } = evidenceWindow(filters, matches.length);
      result.selected.evidence = evidence;
      visible = matches.slice(start, end);
    }
    result.selected.entries = (await materialize(data, visible, read, signal, ids)).map(asCatalogEntry);
  }
  if (filters.collection || filters.kind || filters.topic || filters.entryType || filters.entry || filters.q || filters.page || filters.role) {
    return { ...result, library: await findLibrary(data, ids, scope, filters, read, signal) };
  }
  return result;
}
