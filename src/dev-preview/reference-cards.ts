import { createCardArchive, type CardDocument, type CardRow } from '../../shared/card-reference';
import release from '../../shared/card-archive-release.json';

async function load(name: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch('/' + release.assets + '/' + encodeURIComponent(name) + '.gz',
    {signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
  if (!response.ok) throw new Error('Cannot read the tractor card archive');
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Some static hosts deliver pre-decompressed bytes for a .gz resource.
  const blob = new Blob([bytes]);
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))) : new Response(blob);
}
// Cache successful reads only. An aborted query cannot cancel another one's read.
type Part = Record<string, CardRow[]>;
const recent = new Map<number, Part>();
async function titles(doc: CardDocument, signal?: AbortSignal) {
  const part = doc.part;
  if (part === undefined) return doc.cards;
  let data = recent.get(part);
  if (!data) {
    data = await (await load('titles-' + part + '.json', signal)).json() as Part;
    signal?.throwIfAborted();
  }
  const rows = data?.[doc.filename];
  if (!Array.isArray(rows) || rows.length !== doc.count ||
    !rows.every(row => Array.isArray(row) && /^KB-[a-z0-9_.-]+$/i.test(row[0]) && typeof row[1] === 'string' &&
      Number.isSafeInteger(row[2]) && row[2] > 0)) throw new Error('Invalid tractor card titles');
  recent.delete(part);
  recent.set(part, data);
  if (recent.size > 2) recent.delete(recent.keys().next().value!);
  return rows;
}
export const previewTractorCards = createCardArchive(
  async () => {
    const catalog: CardDocument[] = await (await load('catalog.json')).json();
    if (!Array.isArray(catalog) || !catalog.length || !catalog.every(doc =>
      /^[a-z0-9-]+\.md$/.test(doc.filename) && typeof doc.title === 'string' && Array.isArray(doc.cards) &&
      (doc.part === undefined || (Number.isSafeInteger(doc.part) && doc.part >= 0 && doc.cards.length === 0 &&
        typeof doc.count === 'number' && doc.count > 0 && typeof doc.first === 'string' && typeof doc.last === 'string')))) {
      throw new Error('Invalid tractor card catalog');
    }
    return catalog;
  },
  async (filename, signal) => (await load(filename, signal)).text(),
  titles,
);
