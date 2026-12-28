import type { CatalogComponent, KnowledgeCatalog } from '../../../shared/knowledge-catalog';
import { assertCatalogGeneration, type KnowledgeViewManifest, type PublishedCatalog } from '../../../shared/knowledge-view';
import { parseKnowledgeCatalog } from './catalog-validation';
import { readPointStream } from './point-stream';

export interface DecodeJob {
  kind: 'catalog' | 'points' | 'verify-catalog';
  view: KnowledgeViewManifest;
  bytes: ArrayBuffer;
}

/** Called only on verified compressed bytes. Feed gzip bounded blocks. */
export function inflateView(bytes: ArrayBuffer, signal: AbortSignal) {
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

/** This catalog is immutable. Models keep their own component lists. Only
 * identical JSON subtrees within this particular snapshot can share storage. */
export function shareComponentData(brands: KnowledgeCatalog['brands']) {
  const seen = new Map<string, CatalogComponent>();
  for (const brand of brands) for (const { components } of brand.models) {
    for (let i = 0; i < components.length; i++) {
      const key = JSON.stringify(components[i]);
      const same = seen.get(key);
      if (same) components[i] = same;
      else seen.set(key, components[i]);
    }
  }
}

export async function decodeView({ kind, bytes, view }: DecodeJob, signal: AbortSignal, progress?: (rows: number) => void) {
  const response = inflateView(bytes, signal);
  if (kind === 'points') return readPointStream(response, view, signal, undefined, progress);
  const data = await response.json() as PublishedCatalog;
  signal.throwIfAborted();
  assertCatalogGeneration(data, view);
  parseKnowledgeCatalog(data.catalog);
  // A graph only needs the integrity check. Do not clone an entire
  // machine directory back into the page just to discard it there.
  if (kind === 'verify-catalog') return true as const;
  shareComponentData(data.catalog.brands);
  return data;
}
