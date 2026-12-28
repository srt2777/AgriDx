import { deserialize, serialize } from 'node:v8';
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { scanArchive } from '../../server/knowledge/archive';
import type { KnowledgeChunk as Chunk } from '../../server/knowledge/types';

type Selection = (key: Pick<Chunk, 'entryId' | 'sourceId'>) => boolean;

// The historical tests need an independent read, including validation of
// every document. Keep the selectors resident, not a second live object graph
// alongside the retriever. v8 preserves optional fields (including undefined).
export function packArchive(chunks: Chunk[]) {
  return pack(consume => chunks.forEach(consume));
}

function pack(scan: (consume: (row: Chunk) => void) => void) {
  const size = 128;
  const keys: Pick<Chunk, 'entryId' | 'sourceId'>[] = [];
  const blocks: Buffer[] = [];
  let block: Chunk[] = [];
  function flush() {
    if (block.length) blocks.push(zstdCompressSync(serialize(block), {
      params: { [constants.ZSTD_c_compressionLevel]: 1 },
    }));
    block = [];
  }
  scan(row => {
    keys.push(Object.freeze({ entryId: row.entryId, sourceId: row.sourceId }));
    block.push(row);
    if (block.length === size) flush();
  });
  flush();
  let current = -1;
  let rows: Chunk[];
  function read(i: number) {
    const block = Math.floor(i / size);
    if (block !== current) {
      rows = deserialize(zstdDecompressSync(blocks[block]));
      current = block;
    }
    return Object.freeze(rows[i % size]);
  }
  return Object.freeze({
    length: keys.length,
    *[Symbol.iterator]() {
      for (let i = 0; i < keys.length; i++) yield read(i);
    },
    some: (matches: Selection) => keys.some(matches),
    find(matches: Selection) {
      const i = keys.findIndex(matches);
      return i < 0 ? undefined : read(i);
    },
    filter(matches: Selection) {
      const result: Chunk[] = [];
      keys.forEach((key, i) => { if (matches(key)) result.push(read(i)); });
      return result;
    },
  });
}

let entries: ReturnType<typeof packArchive> | undefined;
export function readOnlyArchive() {
  return entries ??= pack(scanArchive);
}
