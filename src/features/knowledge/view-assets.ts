import { filteredCatalog, materialize } from './published-filters';
import { decodeView, inflateView, type DecodeJob } from './decode-view';
import type { CatalogFilters, KnowledgeCatalog, KnowledgeLibrary } from '../../../shared/knowledge-catalog';
import { readCatalogFilters } from '../../../shared/knowledge-catalog';
import type { PointIndex } from './point-index';
import { readPointStream } from './point-stream';
import { checkedPoints, isViewManifest, libraryPosition, isNewerView, sameRevision,
  type GraphRevision, type KnowledgeViewManifest, type PublishedCatalog } from '../../../shared/knowledge-view';

const bundledView = typeof __AGRIDX_KNOWLEDGE_VIEW__ === 'undefined' ? undefined : Object.freeze(__AGRIDX_KNOWLEDGE_VIEW__);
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
// A new conversation can depend on dozens of immutable parts. A single
// transient failure should not discard every other successful read. Retry
// only that public GET, with the original deadline and digest.
async function fetchPart(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const options = { signal, redirect: 'error', credentials: 'omit' } as const;
  signal.throwIfAborted();
  let response: Response | undefined;
  try {
    response = await fetch(url, options);
    if (response.ok) return await response.arrayBuffer();
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof TypeError)) throw error;
  }
  if (response && !response.ok) {
    await response.body?.cancel().catch(() => {});
    if (![408, 502, 503, 504].includes(response.status)) throw new Error('Missing knowledge asset');
  }
  signal.throwIfAborted();
  const retry = await fetch(url, { ...options, cache: 'reload' });
  if (!retry.ok) {
    await retry.body?.cancel().catch(() => {});
    throw new Error('Missing knowledge asset');
  }
  return retry.arrayBuffer();
}

async function verifiedBytes(sha: string, signal: AbortSignal, prefix = 'knowledge-view-') {
  if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error('Invalid knowledge asset name');
  const bytes = await fetchPart(assetUrl(prefix + sha + '.bin'), signal);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  signal.throwIfAborted();
  if (Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') !== sha) {
    throw new Error('Knowledge asset digest mismatch');
  }
  return bytes;
}

async function openAsset(sha: string, signal: AbortSignal, prefix = 'knowledge-view-') {
  return inflateView(await verifiedBytes(sha, signal, prefix), signal);
}

// Give the large, one-off JSON parse and ID validation set a short lifetime.
// Live revisions still diff against existing columns on the main thread.
async function unpack(job: DecodeJob, signal: AbortSignal, progress?: (rows: number) => void) {
  signal.throwIfAborted();
  if (typeof document === 'undefined' || typeof Worker === 'undefined') return decodeView(job, signal, progress);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./decode-view.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return decodeView(job, signal, progress);
  }
  let sent = false;
  let abort: () => void;
  try {
    const value = await new Promise<Awaited<ReturnType<typeof decodeView>> | null>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.ready) {
          try {
            worker.postMessage(job, [job.bytes]);
            sent = true;
          } catch { resolve(null); }
        } else if (job.kind === 'points' && Number.isSafeInteger(data.rows)) {
          if (!signal.aborted) progress?.(data.rows);
        } else if (data.result) resolve(data.result);
        else reject(new Error(data.error || 'Invalid knowledge asset'));
      };
      worker.onmessageerror = () => reject(new Error('Invalid worker response'));
      worker.onerror = event => {
        event.preventDefault();
        if (sent) reject(new Error('Could not decode knowledge asset'));
        else resolve(null);
      };
    });
    return value ?? decodeView(job, signal, progress);
  } finally {
    worker.terminate();
    signal.removeEventListener('abort', abort!);
  }
}

async function unpackAsset(kind: 'catalog', view: KnowledgeViewManifest, signal: AbortSignal): Promise<PublishedCatalog>;
async function unpackAsset(kind: 'points', view: KnowledgeViewManifest, signal: AbortSignal, progress?: (rows: number) => void): Promise<PointIndex>;
async function unpackAsset(kind: 'catalog' | 'points', view: KnowledgeViewManifest, signal: AbortSignal, progress?: (rows: number) => void) {
  return unpack({ kind, view, bytes: await verifiedBytes(view[kind], signal) }, signal, progress);
}

export async function loadAsset(sha: string, signal: AbortSignal, prefix = 'knowledge-view-') {
  return (await openAsset(sha, signal, prefix)).json() as Promise<unknown>;
}

// One immutable catalog is shared by the workbench, library and graph. Only the current
// page is retained by the UI. Concurrent readers never poison each other on abort.
const catalogLoads = new WeakMap<KnowledgeViewManifest, Promise<PublishedCatalog>>();
// A manifest lives for the whole session. Do not let it pin the catalog and
// its ID index after the last consumer leaves. Keep an in-flight promise strong.
const catalogRefs = new WeakMap<KnowledgeViewManifest, WeakRef<PublishedCatalog>>();
const visibleCatalogs = new WeakMap<KnowledgeCatalog['brands'], PublishedCatalog>();
function readCatalog(view: KnowledgeViewManifest) {
  const cached = catalogRefs.get(view)?.deref();
  if (cached) return Promise.resolve(cached);
  let load = catalogLoads.get(view);
  if (!load) {
    load = unpackAsset('catalog', view, AbortSignal.timeout(40_000)).then(data => {
      if (typeof WeakRef === 'function') catalogRefs.set(view, new WeakRef(data));
      // The directory and its filtered pages share the brands array.
      visibleCatalogs.set(data.catalog.brands, data);
      return data;
    }).finally(() => { catalogLoads.delete(view); });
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
  // Identity-based caches require the small asset pointer to stay immutable.
  return Object.freeze(next);
}

export async function readPreviewPoints(view: KnowledgeViewManifest, signal: AbortSignal) {
  const [data] = await Promise.all([loadAsset(view.points, signal), readCatalog(view)]);
  signal.throwIfAborted();
  return checkedPoints(data, view);
}

async function checkGraphCatalog(view: KnowledgeViewManifest, signal: AbortSignal) {
  if (catalogRefs.get(view)?.deref()) return;
  const pending = catalogLoads.get(view);
  if (pending) {
    await pending;
    return;
  }
  const bytes = await verifiedBytes(view.catalog, signal);
  if (await unpack({ kind: 'verify-catalog', view, bytes }, signal) !== true) {
    throw new Error('Invalid graph catalog receipt');
  }
}

/** The graph reads straight into its display columns. The JSON API above
 * continues to expose ordinary [id, title] pairs for other callers. */
export async function readPreviewPointIndex(view: KnowledgeViewManifest, signal: AbortSignal, previous?: PointIndex, progress?: (rows: number) => void) {
  const decoding = new AbortController();
  const input = AbortSignal.any([signal, decoding.signal]);
  try {
    const [data] = await Promise.all([
      previous
        ? openAsset(view.points, input).then(response => readPointStream(response, view, input, previous, progress))
        : unpackAsset('points', view, input, progress),
      checkGraphCatalog(view, input),
    ]);
    signal.throwIfAborted();
    // Structured cloning may copy identical titles. Share exact matches in
    // the new columns only. One slot per hash bounds temporary allocations.
    const titles: string[] = [];
    for (const [index, group] of data.groups.entries()) {
      if (group === previous?.groups[index]) continue;
      for (let i = 0; i < group.titles.length; i++) {
        const title = group.titles[i];
        let slot = title.length;
        for (let j = 0; j < title.length; j++) slot = (31 * slot + title.charCodeAt(j)) & 65535;
        if (titles[slot] === title) group.titles[i] = titles[slot];
        else titles[slot] = title;
      }
    }
    return data;
  } finally {
    // A catalog failure must also stop an in-flight download or decode.
    // Other readers can still finish the shared catalog request.
    decoding.abort();
  }
}

// Remounts within one validated preview may reuse its exact columns, but
// a hidden graph must not keep a large index alive. A probe with a previous
// generation always decodes and checks the replacement, even on retry.
const displayedPoints = new WeakMap<KnowledgeViewManifest, WeakRef<PointIndex>>();
export async function readDisplayPoints(view: KnowledgeViewManifest, signal: AbortSignal, previous?: PointIndex, progress?: (rows: number) => void) {
  signal.throwIfAborted();
  const cached = !previous && displayedPoints.get(view)?.deref();
  if (cached) return cached;
  const points = await readPreviewPointIndex(view, signal, previous, progress);
  signal.throwIfAborted();
  if (typeof WeakRef === 'function') displayedPoints.set(view, new WeakRef(points));
  return points;
}

/** Commit a generation only after its complete point set and matching catalog validate. */
export function announceGraphRevision(next: GraphRevision) {
  if (current) {
    if (!isViewManifest(next) || !isNewerView(current, next)) return;
    current = Object.freeze(next);
  }
  generation++;
  for (const notify of subscribers) notify();
}
