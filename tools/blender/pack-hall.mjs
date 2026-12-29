// Convert the local Blender outputs to lazy, losslessly compressed GLBs.
// Keep triangle order, normals, named assemblies, and source coordinates.
// Only use the packages already resolved in this project's lockfile.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import sharp from 'sharp';

const source = process.argv[2];
if (!source) throw Error('Pass a local directory containing the Blender GLB and PNG outputs');
const root = fileURLToPath(new URL('../../', import.meta.url));
const target = path.join(root, 'public/models/campus');
const named = 'EXT_meshopt_compression';
const align = length => (length + 3) & ~3;
const u32 = value => { const buf = Buffer.alloc(4); buf.writeUInt32LE(value); return buf; };
const digest = data => createHash('sha256').update(data).digest('hex').slice(0, 12);

function compress(raw) {
  assert.equal(raw.readUInt32LE(0), 0x46546c67);
  assert.equal(raw.readUInt32LE(4), 2);
  assert.equal(raw.readUInt32LE(8), raw.length);
  const start = raw.readUInt32LE(12) + 20;
  const metadata = JSON.parse(raw.subarray(20, start));
  const bytes = raw.subarray(start + 8);
  assert.equal(metadata.buffers.length, 1);
  assert.equal(metadata.bufferViews.length, metadata.accessors.length);
  const parts = [];
  let size = 0;
  const accessors = new Map(metadata.accessors.map(a => [a.bufferView, a]));
  metadata.bufferViews.forEach((view, index) => {
    const attribute = accessors.get(index);
    assert.equal(attribute.byteOffset ?? 0, 0);
    const { count, componentType, type } = attribute;
    const vectors = type === 'VEC3' && componentType === 5126;
    const stride = vectors ? 12 : componentType === 5123 ? 2 : 4;
    assert.ok(vectors || (type === 'SCALAR' && [5123, 5125].includes(componentType)));
    assert.equal(view.byteLength, count * stride);
    const position = view.byteOffset || 0;
    const input = bytes.subarray(position, position + view.byteLength);
    const mode = vectors ? 'ATTRIBUTES' : 'INDICES';
    const packed = MeshoptEncoder.encodeGltfBuffer(input, count, stride, mode, 0);
    // Use exactly the browser's decoder. A lossy or incompatible file must
    // never replace the known-good public asset.
    const output = Buffer.alloc(view.byteLength);
    MeshoptDecoder.decodeGltfBuffer(output, count, stride, packed, mode, 'NONE');
    assert.ok(output.equals(input), 'geometry changed in buffer ' + index);
    view.buffer = 1;
    view.extensions = { [named]: { buffer: 0, byteOffset: size, byteLength: packed.length, byteStride: stride, count, mode } };
    parts.push(packed, Buffer.alloc(align(packed.length) - packed.length));
    size += align(packed.length);
  });
  metadata.buffers = [{ byteLength: size }, { byteLength: bytes.length, extensions: { [named]: { fallback: true } } }];
  for (const key of ['extensionsRequired', 'extensionsUsed']) metadata[key] = [...(metadata[key] || []), named];
  const text = Buffer.from(JSON.stringify(metadata));
  const length = align(text.length);
  const header = Buffer.concat([u32(0x46546c67), u32(2), u32(28 + length + size), u32(length), u32(0x4e4f534a)]);
  const result = Buffer.concat([header, text, Buffer.alloc(length - text.length, 32), u32(size), u32(0x004e4942), ...parts]);
  const assemblies = metadata.nodes.map(node => node.extras?.assembly);
  assert.ok(assemblies.every(key => typeof key === 'string' && key.length));
  assert.equal(new Set(assemblies).size, assemblies.length);
  const triangles = metadata.meshes.flatMap(mesh => mesh.primitives).reduce((n, p) => n + metadata.accessors[p.indices].count / 3, 0);
  return { result, triangles, assemblies };
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
await mkdir(target, { recursive: true });
const assets = {};
const ids = 'a1 a2 a3 b1 b2 b3 c1 c2 c3 d1 d2 d3'.split(' ');
for (const id of ids) {
  const raw = await readFile(path.join(source, id + '.glb'));
  const { result, triangles, assemblies } = compress(raw);
  const poster = await sharp(path.join(source, id + '.png')).resize(720).webp({ quality: 89, alphaQuality: 96 }).toBuffer();
  await writeFile(path.join(target, id + '.glb'), result);
  await writeFile(path.join(target, id + '.webp'), poster);
  assets[id] = { model: digest(result), poster: digest(poster), triangles, assemblies };
  console.log(id, triangles, raw.length, '->', result.length, '+', poster.length);
}
await writeFile(path.join(root, 'shared/hall-assets.json'), JSON.stringify(assets, null, 2) + '\n');
