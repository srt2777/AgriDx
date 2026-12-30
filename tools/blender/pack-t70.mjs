// Use the same shadow fade and colour profile as the teaching tractor.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { productImages } from './mesh-output.mjs';

const source = process.argv[2];
if (!source) throw Error('Pass the Honghu stills folder');
const root = process.argv[3] || fileURLToPath(new URL('../../', import.meta.url));
const output = path.join(root, 'src/components/parts-tractor');
const frames = await Promise.all(['t70', 't70-expanded'].map(async stem => {
  const { poster, studio } = await productImages(path.join(source, stem + '.png'));
  return [
    [path.join(output, stem + '.webp'), poster],
    [path.join(output, stem + '-studio.webp'), studio],
  ];
}));
await mkdir(output, { recursive: true });
for (const [file, bytes] of frames.flat()) await writeFile(file, bytes);
