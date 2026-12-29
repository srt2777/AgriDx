import type { PointIndex } from './point-index';
import type { KnowledgeCatalog } from '../../../shared/knowledge-catalog';
import { requestJson } from '../../lib/api-client';
import { knowledgeGeneration, previewManifest, publishedCatalog, subscribeKnowledgeGeneration } from './view-assets';
import { parseKnowledgeCatalog } from './catalog-validation';

export { parseKnowledgeCatalog };

const CACHE_TTL = 5 * 60_000;
const CACHE_LIMIT = 8;
const MACHINE_ROWS_LIMIT = 5_000;
const catalogCache = new Map<string, { catalog: WeakRef<KnowledgeCatalog>; expires: number }>();

subscribeKnowledgeGeneration(() => catalogCache.clear());

function cacheKey(query: string): string {
  const params = new URLSearchParams(query);
  params.sort();
  return params.toString();
}

/** Tab-local, short-lived evidence cache; each full filter selection has its own key. */
export function getCachedKnowledgeCatalog(query: string): KnowledgeCatalog | null {
  const key = cacheKey(query);
  const cached = catalogCache.get(key);
  if (!cached) return null;
  const catalog = cached.catalog.deref();
  if (!catalog || cached.expires <= Date.now()) {
    catalogCache.delete(key);
    return null;
  }
  catalogCache.delete(key);
  catalogCache.set(key, cached);
  return catalog;
}

export function clearCachedKnowledgeCatalog(query: string): void {
  catalogCache.delete(cacheKey(query));
}

export async function requestKnowledgeCatalog(query: string, signal: AbortSignal, graph?: PointIndex): Promise<KnowledgeCatalog> {
  signal.throwIfAborted();
  const cached = getCachedKnowledgeCatalog(query);
  if (cached) return cached;
  const generation = knowledgeGeneration();
  const view = previewManifest();
  const compact = view && await publishedCatalog(query, signal, view, graph);
  const catalog = parseKnowledgeCatalog(compact ?? await requestJson(`/api/knowledge/catalog${query ? `?${query}` : ''}`, { signal }));
  if (knowledgeGeneration() !== generation) return requestKnowledgeCatalog(query, signal);
  signal.throwIfAborted();
  const key = cacheKey(query);
  catalogCache.delete(key);
  catalogCache.set(key, { catalog: new WeakRef(catalog), expires: Date.now() + CACHE_TTL });
  // One large model can contain several thousand full evidence texts. Keep the
  // most recent selection, but do not retain dozens of other large selections.
  let rows = 0;
  for (const [cachedKey, item] of [...catalogCache].reverse()) {
    const value = item.catalog.deref();
    if (!value || item.expires <= Date.now()) {
      catalogCache.delete(cachedKey);
      continue;
    }
    const length = value.selected?.entries.length ?? 0;
    if (length && cachedKey !== key && rows + length > MACHINE_ROWS_LIMIT) catalogCache.delete(cachedKey);
    else rows += length;
  }
  if (catalogCache.size > CACHE_LIMIT) catalogCache.delete(catalogCache.keys().next().value!);
  return catalog;
}
