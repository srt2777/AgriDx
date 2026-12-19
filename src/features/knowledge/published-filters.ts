import { isCommonDefinition } from '../../../shared/common-knowledge';
import { canonicalCatalogBrand, type CatalogEntry, type CatalogFilters, type KnowledgeCatalog,
  type KnowledgeLibrary, type LibraryEntry } from '../../../shared/knowledge-catalog';
import { isKnowledgeIdTerm, libraryTerms, matchesLibraryFilters, selectCatalogScope } from '../../../shared/catalog-selection';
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
      const rows = await read(data.shards[part], signal) as LibraryRecord[];
      const expected = Math.min(data.rowsPerShard, data.catalog.totals.entries - part * data.rowsPerShard);
      if (!Array.isArray(rows) || rows.length !== expected) throw new Error('Incomplete library shard');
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

async function findLibrary(data: PublishedCatalog, ids: string[], scope: PublishedFilters, filters: CatalogFilters,
  read: ReadAsset, signal: AbortSignal): Promise<KnowledgeLibrary> {
  const query = filters.q?.trim() ?? '';
  const terms = libraryTerms(query);
  const brand = filters.model ? canonicalCatalogBrand(filters.brand) : undefined;
  const matches: RowRef[] = [];
  const single = filters.entry ? ids.indexOf(filters.entry) : undefined;
  const idTerm = terms.length === 1 && isKnowledgeIdTerm(terms[0]) ? terms[0] : undefined;
  const mentions = new Map<number, Set<number>>();
  if (idTerm) {
    for (const [position, edition, token] of scope.mentions) {
      if (!token.startsWith(idTerm)) continue;
      const editions = mentions.get(position) ?? new Set<number>();
      editions.add(edition);
      mentions.set(position, editions);
    }
  }
  const size = data.rowsPerSearchBlock;
  for (let offset = 0; offset < ids.length; offset += size) {
    signal.throwIfAborted();
    const end = Math.min(offset + size, ids.length);
    if (typeof single === 'number' && (single < offset || single >= end)) continue;
    // Keep normalized search strings only until this block has been examined.
    const scan = terms.length > 0 && !idTerm;
    const block = scan ? await read(data.search[offset / size], signal) as LibraryText[] : undefined;
    if (scan && (!Array.isArray(block) || block.length !== end - offset)) throw new Error('Invalid search block');
    for (let position = offset; position < end; position++) {
      if (filters.entry && position !== single) continue;
      const matchId = !idTerm || ids[position].normalize('NFKC').toLocaleLowerCase().includes(idTerm);
      if (!matchId && !mentions.has(position)) continue;
      const additional = scope.alternatives[position];
      const row = block?.[position - offset];
      for (let edition = 0; edition <= (additional?.length ?? 0); edition++) {
        if (!matchId && !mentions.get(position)?.has(edition)) continue;
        const profile = scope.profiles[edition ? additional[edition - 1] : scope.primary[position]];
        if (!matchesLibraryFilters(profile, filters, brand)) continue;
        if (block) {
          const text = Array.isArray(row) ? row[edition] : !edition ? row : undefined;
          if (typeof text !== 'string') throw new Error('Incomplete edition search record');
          if (!terms.every(term => text.includes(term))) continue;
        }
        matches.push({ position, edition });
        break; // One library row per ID, even when several editions match.
      }
    }
  }
  const { pageSize } = data;
  const page = Math.min(Number(filters.page ?? 1), Math.max(1, Math.ceil(matches.length / pageSize)));
  const selected = matches.slice((page - 1) * pageSize, page * pageSize);
  const entries = await materialize(data, selected, read, signal, ids);
  return { collection: filters.collection ?? 'all', query, page, pageSize, total: matches.length, entries };
}

export async function filteredCatalog(data: PublishedCatalog, ids: string[], filters: CatalogFilters, read: ReadAsset,
  signal: AbortSignal): Promise<KnowledgeCatalog> {
  const scope = await getFilters(data, read, signal);
  signal.throwIfAborted();
  const { result, selectedRows } = selectCatalogScope(data.catalog, scope.common, filters,
    (brand, model) => matchingRows(scope, ids, brand, model),
    (row, component, part) => row.links.some(link => link.component_id === component && (!part || link.part_ids.includes(part))));
  if (result.selected) result.selected.entries = (await materialize(data, selectedRows, read, signal, ids)).map(asCatalogEntry);
  if (filters.collection || filters.kind || filters.topic || filters.entryType || filters.entry || filters.q || filters.page || filters.role) {
    return { ...result, library: await findLibrary(data, ids, scope, filters, read, signal) };
  }
  return result;
}
