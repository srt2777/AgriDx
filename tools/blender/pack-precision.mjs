// Pack the two interactive exhibits. A clean rebuild requires no render
// engine, external services or changes to the lightweight catalogue.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { t70Atlas } from './t70-atlas.mjs';
import { compress, digest } from './mesh-output.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const [input, destination, only] = process.argv.slice(2);
if (!input || (only && (!destination || !['6m', 't70'].includes(only)))) {
  throw Error('Pass the directory with a2.glb and t70.glb. Use a different destination for partial builds.');
}
const target = destination ? resolve(destination) : join(root, 'public/models/inspection');
const manifest = destination ? join(target, 'inspection.json') : join(root, 'shared/inspection-models.json');
const expected = JSON.parse(await readFile(join(root, 'shared/hall-assets.json'), 'utf8')).a2.assemblies;
const parts = JSON.parse(await readFile(join(root, 'public/models/t70-parts/parts.json'), 'utf8')).parts;
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready, MeshoptDecoder.ready]);

const results = {}, files = [];
for (const [model, source, file] of [['6m', 'a2.glb', '6m-2104.glb'], ['t70', 't70.glb', 't70.glb']]) {
  if (only && model !== only) continue;
  const electric = model === 't70';
  const raw = await readFile(resolve(input, source));
  const { result, triangles, assemblies, metadata } = compress(raw, electric, electric ? await t70Atlas() : undefined);
  const ids = electric ? parts.map(p => p.part_id) : [...expected, 'engine', 'radiator'];
  assert.deepEqual([...assemblies].sort(), ids.sort());
  if (electric) for (const part of parts) {
    const node = metadata.nodes.find(n => n.name === part.name);
    assert.equal(node.extras.part_id, part.part_id);
    assert.deepEqual(node.extras.explode_dir.map(n => +n.toFixed(5)), part.explode_dir);
    assert.equal(node.extras.surface_visibility, true);
    assert.ok(node.translation && node.scale?.length === 3);
  }
  const uri = 'models/inspection/' + file;
  results[model] = { uri, version: digest(result), triangles, assemblies };
  files.push([join(target, file), result]);
  console.log(model, triangles, 'triangles', assemblies.length, 'assemblies', raw.length, '->', result.length);
}
await mkdir(target, { recursive: true });
for (const [file, data] of files) await writeFile(file, data);
await writeFile(manifest, JSON.stringify(results, null, 2) + '\n');
