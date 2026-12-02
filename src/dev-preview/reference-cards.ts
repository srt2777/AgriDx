import { createCardArchive, type CardDocument } from '../../shared/card-reference';
const root = '/assets/tractor-cards-f8598d8/';
async function load(name: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(root + encodeURIComponent(name), {signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
  if (!response.ok) throw new Error('Cannot read the tractor card archive');
  return response;
}
export const previewTractorCards = createCardArchive(
  async () => {
    const bytes = new Uint8Array(await (await load('catalog.json.gz')).arrayBuffer());
    // Some static hosts deliver pre-decompressed bytes.
    const blob = new Blob([bytes]);
    const content = bytes[0] === 0x1f && bytes[1] === 0x8b
      ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))) : new Response(blob);
    const catalog: CardDocument[] = await content.json();
    if (!Array.isArray(catalog) || !catalog.length || !catalog.every(doc =>
      /^[a-z0-9-]+\.md$/.test(doc.filename) && typeof doc.title === 'string' && Array.isArray(doc.cards))) {
      throw new Error('Invalid tractor card catalog');
    }
    return catalog;
  },
  async (filename, signal) => (await load(filename, signal)).text(),
);
