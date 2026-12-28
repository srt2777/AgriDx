import type { KnowledgeCatalog } from '../../shared/knowledge-catalog';
import { catalogJsonParts } from '../../shared/catalog-json';

const encoder = new TextEncoder();
const encodedBrandTrees = new WeakMap<KnowledgeCatalog['brands'], Uint8Array>();
const CHUNK_BYTES = 1024 * 1024;

/** A Blob of the whole selection retained native buffers across many large
 * requests. Backpressure here bounds the work to the reader's next chunk.
 * Return private slices: mutating a response must not poison the cached tree. */
export function catalogResponse(catalog: KnowledgeCatalog): Response {
  let tree = encodedBrandTrees.get(catalog.brands);
  if (!tree) {
    tree = encoder.encode(JSON.stringify(catalog.brands));
    encodedBrandTrees.set(catalog.brands, tree);
  }
  const parts = catalogJsonParts(catalog, tree);
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset) {
        controller.enqueue(tree.slice(offset, offset + CHUNK_BYTES));
        offset += CHUNK_BYTES;
        if (offset >= tree.byteLength) offset = 0;
        return;
      }
      const next = parts.next();
      if (next.done) controller.close();
      else if (typeof next.value === 'string') controller.enqueue(encoder.encode(next.value));
      else {
        controller.enqueue(next.value.slice(0, CHUNK_BYTES));
        if (next.value.byteLength > CHUNK_BYTES) offset = CHUNK_BYTES;
      }
    },
    cancel() { parts.return(undefined); },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/json' } });
}
