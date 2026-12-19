import { filteredCatalog, materialize } from './published-filters';
import { parseKnowledgeCatalog } from './catalog-validation';
import type { CatalogFilters, KnowledgeCatalog, KnowledgeLibrary } from '../../../shared/knowledge-catalog';
import { readCatalogFilters } from '../../../shared/knowledge-catalog';
import type { PointIndex } from './point-index';
import { readPointStream } from './point-stream';
import { assertCatalogGeneration, checkedPoints, isViewManifest, libraryPosition, isNewerView, sameRevision,
  type GraphRevision, type KnowledgeViewManifest, type PublishedCatalog } from '../../../shared/knowledge-view';

const bundledView = typeof __AGRIDX_KNOWLEDGE_VIEW__ === 'undefined' ? undefined : __AGRIDX_KNOWLEDGE_VIEW__;
let current = bundledView;
/** The full offline diagnosis snapshot is pinned to the application build. */
export const offlineViewIsCurrent = () => !bundledView || (!!current && sameRevision(current, bundledView) &&
  current.catalog === bundledView.catalog && current.points === bundledView.points);
let generation = 0;
const subscribers = new Set<() => void>();
export function subscribeKnowledgeGeneration(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}
export const knowledgeGeneration = () => generation;
export const previewManifest = () => current;

const assetUrl = (name: string) => typeof document === 'undefined'
  ? new URL('/assets/' + name, globalThis.location.href).href
  : new URL('assets/' + name, document.baseURI).href;
async function openAsset(sha: string, signal: AbortSignal, prefix = 'knowledge-view-') {
  if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error('Invalid knowledge asset name');
  const response = await fetch(assetUrl(prefix + sha + '.bin'), { signal, redirect: 'error', credentials: 'omit' });
  if (!response.ok) throw new Error('Missing knowledge asset');
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  signal.throwIfAborted();
  if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') !== sha) {
    throw new Error('Knowledge asset digest mismatch');
  }
  // Verify the compressed file before parsing. Feeding bounded views into
  // gzip lets the reader consume a block before more output is allocated.
  const packed = new Uint8Array(bytes);
  let start = 0;
  const compressed = new ReadableStream<BufferSource>({
    pull(controller) {
      const block = packed.subarray(start, start + 64 * 1024);
      controller.enqueue(block);
      start += block.length;
      if (start === packed.length) controller.close();
    },
  });
  return new Response(compressed.pipeThrough(new DecompressionStream('gzip'), { signal }));
}

export async function loadAsset(sha: string, signal: AbortSignal, prefix = 'knowledge-view-') {
  return (await openAsset(sha, signal, prefix)).json() as Promise<unknown>;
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
async function readIds(data: PublishedCatalog, signal: AbortSignal) {
  let ids = indexes.get(data);
  if (!ids) {
    const array = await loadAsset(data.directory, signal);
    if (!Array.isArray(array) || array.length !== data.catalog.totals.entries ||
        !array.every(id => typeof id === 'string' && id.length) || new Set(array).size !== array.length) throw new Error('Invalid library record directory');
    ids = array as string[];
    indexes.set(data, ids);
  }
  return ids;
}

// Keep direct opens and unfiltered pagination independent of the search index.
export async function publishedCatalog(query: string | CatalogFilters, signal: AbortSignal, view = current): Promise<KnowledgeCatalog | undefined> {
  if (!view) return;
  const filters = typeof query === 'string' ? readCatalogFilters(new URLSearchParams(query)) : query;
  const fields = Object.keys(filters);
  const advanced = fields.some(key => key !== 'collection' && key !== 'entry' && key !== 'page');
  const data = await readCatalog(view);
  signal.throwIfAborted();
  if (!fields.length) return data.catalog;
  if (advanced) return filteredCatalog(data, await readIds(data, signal), filters, loadAsset, signal);
  const collection = filters.collection ?? 'all';
  const { pageSize } = data;
  let total = collection === 'archive' ? view.archivedEntries :
    collection === 'learning' ? view.learningEntries : data.catalog.totals.entries;
  const page = filters.entry ? 1 : Math.min(Number(filters.page ?? 1), Math.max(1, Math.ceil(total / pageSize)));
  const start = (page - 1) * pageSize;
  const ids = filters.entry ? await readIds(data, signal) : undefined;
  const positions = filters.entry && ids ? [ids.indexOf(filters.entry)].filter(index => index >= 0)
    : Array.from({ length: Math.min(pageSize, total - start) }, (_, i) => libraryPosition(start + i, collection, view));
  const entries = await materialize(data, positions.map(position => ({ position, edition: 0 })), loadAsset, signal, ids);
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

/** The graph reads straight into its display columns. The JSON API above
 * continues to expose ordinary [id, title] pairs for other callers. */
export async function readPreviewPointIndex(view: KnowledgeViewManifest, signal: AbortSignal, previous?: PointIndex) {
  const decoding = new AbortController();
  const input = AbortSignal.any([signal, decoding.signal]);
  try {
    const [data] = await Promise.all([
      openAsset(view.points, input).then(response => readPointStream(response, view, input, previous)),
      readCatalog(view),
    ]);
    signal.throwIfAborted();
    return data;
  } finally {
    // A catalog failure must also stop an in-flight download or decode.
    // Other readers can still finish the shared catalog request.
    decoding.abort();
  }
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
