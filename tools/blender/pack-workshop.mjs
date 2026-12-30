// Rebuild the workshop catalogue and both fallbacks from the same geometry.
// An optional output root allows isolated review before committing assets.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compress, digest, productImages } from './mesh-output.mjs';

const source = process.argv[2];
if (!source) throw Error('Pass the Blender workshop output directory');
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = process.argv[3] || root;
const location = 'public/models/tractor-parts';
const spec = JSON.parse(await readFile(path.join(root, location, 'parts.json')));
const { result, metadata, triangles } = compress(await readFile(path.join(source, 'tractor_parts.glb')), true);
const nodes = new Map(metadata.nodes.map(node => [node.name, node]));
function verify(part) {
  const node = nodes.get(part.name);
  assert.equal(node.extras.part_id, part.part_id);
  assert.equal(node.extras.label_zh, part.label_zh);
  nodes.delete(part.name);
  if (part.is_group) {
    assert.deepEqual(node.children.map(i => metadata.nodes[i].name).sort(), part.children.map(p => p.name).sort());
    part.triangles = part.children.reduce((sum, child) => sum + verify(child), 0);
  } else {
    assert.ok(node.extras.surface_visibility);
    assert.deepEqual(node.scale, [1, 1, 1]);
    assert.equal(node.rotation, undefined);
    assert.equal(node.extras.explode_dir.length, 3);
    assert.ok(part.explode_dir.every((value, i) => Math.abs(node.extras.explode_dir[i] - value) < 1e-6));
    part.origin = node.translation.map(n => +n.toFixed(7));
    const mesh = metadata.meshes[node.mesh];
    part.materials = mesh.primitives.map(p => metadata.materials[p.material].name);
    part.triangles = mesh.primitives.reduce((sum, p) => sum + metadata.accessors[p.indices].count / 3, 0);
  }
  return part.triangles;
}
assert.equal(spec.parts.reduce((sum, part) => sum + verify(part), 0), triangles);
assert.equal(nodes.size, 0);
spec.total_triangles = triangles;
spec.model = digest(result);
const files = new Map([
  [location + '/parts.json', JSON.stringify(spec, null, 2) + '\n'],
  [location + '/tractor_parts.glb', result],
]);
for (const [stem, name] of [['diesel', 'diesel-preview'], ['diesel-expanded', 'diesel-expanded']]) {
  const { poster, studio } = await productImages(path.join(source, stem + '.png'));
  files.set('src/components/parts-tractor/' + name + '.webp', poster);
  files.set('src/components/parts-tractor/' + stem + '-studio.webp', studio);
}
for (const [file, bytes] of files) {
  await mkdir(path.dirname(path.join(output, file)), { recursive: true });
  await writeFile(path.join(output, file), bytes);
}
console.log('Sijia diesel', spec.model, spec.parts.length, 'assemblies,', triangles, 'triangles');
