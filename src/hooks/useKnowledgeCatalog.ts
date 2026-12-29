import type { PointIndex } from '../features/knowledge/point-index';
import { knowledgeGeneration, subscribeKnowledgeGeneration } from '../features/knowledge/view-assets';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { KnowledgeCatalog } from '@shared/knowledge-catalog';
import { clearCachedKnowledgeCatalog, getCachedKnowledgeCatalog, requestKnowledgeCatalog } from '@/features/knowledge/catalog-api';

interface CatalogResult {
  query: string;
  revision: number;
  catalog: KnowledgeCatalog | null;
  loading: boolean;
  failed: boolean;
}

function initialResult(query: string, revision: number): CatalogResult {
  const catalog = getCachedKnowledgeCatalog(query);
  return { query, revision, catalog, loading: !catalog, failed: false };
}

export function useKnowledgeCatalog(query = '', enabled = true, graph?: PointIndex) {
  const generation = useSyncExternalStore(subscribeKnowledgeGeneration, knowledgeGeneration, knowledgeGeneration);
  const [attempt, setRevision] = useState(0);
  const revision = generation + attempt;
  const [result, setResult] = useState<CatalogResult | null>(() => enabled ? initialResult(query, 0) : null);
  useEffect(() => {
    if (!enabled) {
      setResult(null);
      return;
    }
    const cached = initialResult(query, revision);
    setResult(cached);
    if (cached.catalog) return;
    const controller = new AbortController();
    let active = true;
    const preview = typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__;
    const timeout = window.setTimeout(() => controller.abort(), preview ? 45_000 : 12_000);
    const load = async () => {
      try {
        const data = await requestKnowledgeCatalog(query, controller.signal, graph);
        if (active) setResult({ query, revision, catalog: data, loading: false, failed: false });
      } catch {
        if (active) setResult({ query, revision, catalog: null, loading: false, failed: true });
      } finally {
        window.clearTimeout(timeout);
      }
    };
    void load();
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [query, revision, enabled, graph]);
  // A changed URL must never display the preceding model's evidence, even for one render.
  const current = !enabled ? { catalog: null, loading: false, failed: false }
    : result?.query === query && result.revision === revision ? result : initialResult(query, revision);
  return { catalog: current.catalog, loading: current.loading, failed: current.failed, retry: () => {
    clearCachedKnowledgeCatalog(query);
    setRevision(value => value + 1);
  } };
}
