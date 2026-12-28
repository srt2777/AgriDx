import type { KnowledgeCatalog } from '../../shared/knowledge-catalog';
import { catalogJsonParts } from '../../shared/catalog-json';

const encoder = new TextEncoder();
const encodedBrandTrees = new WeakMap<KnowledgeCatalog['brands'], Uint8Array>();
const CHUNK_BYTES = 1024 * 1024;

/** The immutable tree is shared. A consumer may mutate any returned byte,
 * so copy directly into a caller-owned BYOB view or return private slices.
 * Do not buffer the next selection or the whole entity in a Blob. */
export function catalogResponse(catalog: KnowledgeCatalog): Response {
  let tree = encodedBrandTrees.get(catalog.brands);
  if (!tree) {
    tree = encoder.encode(JSON.stringify(catalog.brands));
    encodedBrandTrees.set(catalog.brands, tree);
  }
  const parts = catalogJsonParts(catalog, tree);
  let pending: string | Uint8Array | undefined;
  let offset = 0;
  function pull(controller: ReadableByteStreamController | ReadableStreamDefaultController<Uint8Array>) {
    const request = 'byobRequest' in controller ? controller.byobRequest : null;
    const target = request?.view;
    while (pending === undefined || pending.length === offset) {
      const next = parts.next();
      if (next.done) {
        controller.close();
        request?.respond(0);
        return;
      }
      pending = next.value;
      offset = 0;
    }
    if (request && target) {
      const out = new Uint8Array(target.buffer, target.byteOffset, Math.min(CHUNK_BYTES, target.byteLength));
      if (typeof pending !== 'string') {
        const source = pending.subarray(offset, offset + out.length);
        out.set(source);
        offset += source.length;
        request.respond(source.length);
        return;
      }
      const { read, written } = encoder.encodeInto(pending.slice(offset), out);
      if (written) {
        offset += read;
        request.respond(written);
        return;
      }
      // A 1–3 byte read may not fit the next Unicode scalar. Let the
      // byte stream queue its remaining bytes for the following read.
      const length = pending.codePointAt(offset)! > 0xffff ? 2 : 1;
      controller.enqueue(encoder.encode(pending.slice(offset, offset + length)));
      offset += length;
      return;
    }
    if (typeof pending === 'string') {
      controller.enqueue(encoder.encode(pending.slice(offset)));
      offset = pending.length;
    } else {
      const bytes = pending.slice(offset, offset + CHUNK_BYTES);
      offset += bytes.length;
      controller.enqueue(bytes);
    }
  }
  const cancel = () => { pending = undefined; parts.return(undefined); };
  const body = typeof ReadableByteStreamController === 'undefined'
    ? new ReadableStream<Uint8Array>({ pull, cancel })
    : new ReadableStream({ type: 'bytes', pull, cancel });
  return new Response(body, { headers: { 'Content-Type': 'application/json' } });
}
