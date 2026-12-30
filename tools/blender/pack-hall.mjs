import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compress, digest, productImages } from './mesh-output.mjs';

const source = process.argv[2];
if (!source) throw Error('Pass a local directory containing the Blender GLB and PNG outputs');
const root = fileURLToPath(new URL('../../', import.meta.url));
const target = path.join(root, 'public/models/campus');
const ids = 'a1 a2 a3 b1 b2 b3 c1 c2 c3 d1 d2 d3'.split(' ');
const assets = {};
const files = new Map();
for (const id of ids) {
  const raw = await readFile(path.join(source, id + '.glb'));
  const { result, triangles, assemblies } = compress(raw);
  const { poster, studio } = await productImages(path.join(source, id + '.png'));
  files.set(id + '.glb', result);
  files.set(id + '.webp', poster);
  files.set('studio/' + id + '.webp', studio);
  assets[id] = { model: digest(result), poster: digest(poster), studio: digest(studio), triangles, assemblies };
  console.log(id, triangles, raw.length, '->', result.length, '+', poster.length, '+', studio.length);
}
// Finish validating the entire collection before replacing any public file.
await mkdir(path.join(target, 'studio'), { recursive: true });
for (const [name, contents] of files) await writeFile(path.join(target, name), contents);
await writeFile(path.join(root, 'shared/hall-assets.json'), JSON.stringify(assets, null, 2) + '\n');
