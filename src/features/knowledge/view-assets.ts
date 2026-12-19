import { parseKnowledgeCatalog } from './catalog-validation';
import type { CatalogFilters, KnowledgeCatalog, KnowledgeLibrary, LibraryEntry } from '../../../shared/knowledge-catalog';
import { validCatalogCondition } from '../../../shared/knowledge-catalog';
import { assertCatalogGeneration, checkedPoints, isViewManifest, libraryPosition, isNewerView,
  type GraphRevision, type KnowledgeViewManifest, type PublishedCatalog } from '../../../shared/knowledge-view';

let current = typeof __AGRIDX_KNOWLEDGE_VIEW__ === 'undefined' ? undefined : __AGRIDX_KNOWLEDGE_VIEW__;
let generation = 0;
const subscribers = new Set<() => void>();
export function subscribeKnowledgeGeneration(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}
export const knowledgeGeneration = () => generation;
export const previewManifest = () => current;

const assetUrl = (name: string) => new URL('assets/' + name, document.baseURI).href;
async function loadAsset(sha: string, signal: AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error('Invalid knowledge asset name');
  const response = await fetch(assetUrl('knowledge-view-' + sha + '.bin'), { signal, redirect: 'error', credentials: 'omit' });
  if (!response.ok) throw new Error('Missing knowledge asset');
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  signal.throwIfAborted();
  if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') !== sha) {
    throw new Error('Knowledge asset digest mismatch');
  }
  const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip'), { signal });
  return new Response(stream).json() as Promise<unknown>;
}

// One immutable catalog is shared by the workbench, library and graph. Only the current
// page is retained by the UI. Concurrent readers never poison each other on abort.
const catalogLoads = new WeakMap<KnowledgeViewManifest, Promise<PublishedCatalog>>();
function readCatalog(view: KnowledgeViewManifest) {
  let load = catalogLoads.get(view);
  if (!load) {
    load = loadAsset(view.catalog, AbortSignal.timeout(40_000)).then(value => {
      const data = value as PublishedCatalog;
      assertCatalogGeneration(data, view);
      parseKnowledgeCatalog(data.catalog);
      return data;
    }).catch(error => { catalogLoads.delete(view); throw error; });
    catalogLoads.set(view, load);
  }
  return load;
}

const indexes = new WeakMap<PublishedCatalog, string[]>();
async function rowFor(data: PublishedCatalog, id: string, signal: AbortSignal) {
  let ids = indexes.get(data);
  if (!ids) {
    const array = await loadAsset(data.directory, signal);
    if (!Array.isArray(array) || array.length !== data.catalog.totals.entries ||
        !array.every(id => typeof id === 'string' && id.length) || new Set(array).size !== array.length) throw new Error('Invalid library record directory');
    ids = array as string[];
    indexes.set(data, ids);
  }
  return ids.indexOf(id);
}

// Other filters (in particular a model, an edition, a role or a full-text query)
// still go through the canonical selector and retain its original scope checks.
export async function publishedCatalog(query: string, signal: AbortSignal, view = current): Promise<KnowledgeCatalog | undefined> {
  if (!view) return;
  const params = new URLSearchParams(query);
  params.delete('__agridx_check');
  const filters: CatalogFilters = {};
  for (const [key, value] of params) {
    if ((key !== 'collection' && key !== 'entry' && key !== 'page') || params.getAll(key).length !== 1 ||
        value.trim() !== value || !value || value.length > 100 || !validCatalogCondition(key, value)) return;
    Object.assign(filters, { [key]: value });
  }
  const data = await readCatalog(view);
  signal.throwIfAborted();
  if (!params.size) return data.catalog;
  const collection = filters.collection ?? 'all';
  const { pageSize, rowsPerShard } = data;
  let total = collection === 'archive' ? view.archivedEntries :
    collection === 'learning' ? view.learningEntries : data.catalog.totals.entries;
  const page = filters.entry ? 1 : Math.min(Number(filters.page ?? 1), Math.max(1, Math.ceil(total / pageSize)));
  const start = (page - 1) * pageSize;
  const positions = filters.entry ? [await rowFor(data, filters.entry, signal)].filter(index => index >= 0)
    : Array.from({ length: Math.min(pageSize, total - start) }, (_, i) => libraryPosition(start + i, collection, view));
  const shards = new Map<number, LibraryEntry[]>();
  await Promise.all([...new Set(positions.map(i => Math.floor(i / rowsPerShard)))].map(async index => {
    const rows = await loadAsset(data.shards[index], signal);
    if (!Array.isArray(rows) || rows.length !== Math.min(rowsPerShard, data.catalog.totals.entries - index * rowsPerShard)) {
      throw new Error('Incomplete library shard');
    }
    shards.set(index, rows);
  }));
  signal.throwIfAborted();
  const entries = positions.map(i => shards.get(Math.floor(i / rowsPerShard))![i % rowsPerShard]);
  if (filters.entry) {
    if (entries.length && entries[0].entryId !== filters.entry) throw new Error('Knowledge point and evidence differ');
    if (collection !== 'all' && entries[0]?.collection !== collection) entries.length = 0;
    total = entries.length;
  }
  if (collection !== 'all' && entries.some(entry => entry.collection !== collection)) {
    throw new Error('Unexpected library collection');
  }
  const library: KnowledgeLibrary = { collection, query: '', page, pageSize, total, entries };
  return { ...data.catalog, library };
}

export async function fetchPreviewRevision(signal: AbortSignal) {
  const response = await fetch(assetUrl('knowledge-view.json') + '?t=' + Date.now(), {
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal,
  });
  if (!response.ok) throw new Error('Knowledge version unavailable');
  const next: unknown = await response.json();
  if (!isViewManifest(next)) throw new Error('Invalid knowledge version');
  return next;
}

export async function readPreviewPoints(view: KnowledgeViewManifest, signal: AbortSignal) {
  const [data] = await Promise.all([loadAsset(view.points, signal), readCatalog(view)]);
  signal.throwIfAborted();
  return checkedPoints(data, view);
}

/** Commit a generation only after its complete point set and matching catalog validate. */
export function announceGraphRevision(next: GraphRevision) {
  if (current) {
    if (!isViewManifest(next) || !isNewerView(current, next)) return;
    current = next;
  }
  generation++;
  for (const notify of subscribers) notify();
}
