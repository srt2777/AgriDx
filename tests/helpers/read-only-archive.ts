import { deserialize, serialize } from 'node:v8';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { loadArchive } from '../../server/knowledge/archive';

type Chunk = ReturnType<typeof loadArchive>['chunks'][number];
type Selection = (key: Pick<Chunk, 'entryId' | 'sourceId'>) => boolean;

// The historical tests need an independent read, including validation of
// every document. Keep the selectors resident, not a second live object graph
// alongside the retriever. v8 preserves optional fields (including undefined).
export function packArchive(chunks: Chunk[]) {
  const size = 128;
  const keys = chunks.map(({ entryId, sourceId }) => Object.freeze({ entryId, sourceId }));
  const blocks: Buffer[] = [];
  for (let i = 0; i < chunks.length; i += size) {
    blocks.push(deflateRawSync(serialize(chunks.slice(i, i + size)), { level: 1 }));
  }
  let current = -1;
  let rows: Chunk[];
  function read(i: number) {
    const block = Math.floor(i / size);
    if (block !== current) {
      rows = deserialize(inflateRawSync(blocks[block]));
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
  return entries ??= packArchive(loadArchive().chunks);
}
