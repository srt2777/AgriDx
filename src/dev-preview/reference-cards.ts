import { createCardArchive, type CardDocument } from '../../shared/card-reference';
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
export const previewTractorCards = createCardArchive(
  async () => {
    const catalog: CardDocument[] = await (await load('catalog.json')).json();
    if (!Array.isArray(catalog) || !catalog.length || !catalog.every(doc =>
      /^[a-z0-9-]+\.md$/.test(doc.filename) && typeof doc.title === 'string' && Array.isArray(doc.cards))) {
      throw new Error('Invalid tractor card catalog');
    }
    return catalog;
  },
  async (filename, signal) => (await load(filename, signal)).text(),
);
