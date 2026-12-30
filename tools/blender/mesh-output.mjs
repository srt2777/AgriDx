// Optimise the Blender gallery for on-demand inspection. Preserve vertex
// positions exactly. Verify topology, winding, surface normals and colour
// precision with the same meshopt decoder used by the browser.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import sharp from 'sharp';

const named = 'EXT_meshopt_compression';
const align = length => (length + 3) & ~3;
const u32 = value => { const buf = Buffer.alloc(4); buf.writeUInt32LE(value); return buf; };
export const digest = data => createHash('sha256').update(data).digest('hex').slice(0, 12);

// Compare triangle multisets independent of cache order and cyclic rotation.
// Sorting the three indices themselves would miss reversed (culled) faces.
export function topology(indices, vertices, remap) {
  assert.equal(indices.length % 3, 0);
  assert.ok(Number.isSafeInteger(vertices ** 3));
  const faces = new Float64Array(indices.length / 3);
  for (let i = 0; i < indices.length; i += 3) {
    let a = indices[i], b = indices[i + 1], c = indices[i + 2];
    assert.ok(a < vertices && b < vertices && c < vertices);
    if (remap) { a = remap[a]; b = remap[b]; c = remap[c]; }
    if (b < a && b <= c) [a, b, c] = [b, c, a];
    else if (c < a && c < b) [a, b, c] = [c, a, b];
    faces[i / 3] = (a * vertices + b) * vertices + c;
  }
  return faces.sort();
}

export function compress(raw, workshop = false) {
  assert.equal(raw.readUInt32LE(0), 0x46546c67);
  assert.equal(raw.readUInt32LE(4), 2);
  assert.equal(raw.readUInt32LE(8), raw.length);
  const start = raw.readUInt32LE(12) + 20;
  const metadata = JSON.parse(raw.subarray(20, start));
  const bytes = raw.subarray(start + 8);
  assert.equal(metadata.buffers.length, 1);
  assert.equal(metadata.bufferViews.length, metadata.accessors.length);
  const streams = new Map();
  const ordered = new Map();
  const data = i => {
    const a = metadata.accessors[i];
    const view = metadata.bufferViews[a.bufferView];
    assert.equal(a.byteOffset ?? 0, 0);
    assert.equal(view.byteStride, undefined);
    const start = view.byteOffset ?? 0;
    return bytes.subarray(start, start + view.byteLength);
  };
  // Blender can share an index buffer between primitives of different colours.
  // The corresponding attributes must all follow exactly the same permutation.
  for (const mesh of metadata.meshes) for (const primitive of mesh.primitives) {
    const { indices: index, attributes } = primitive;
    assert.equal(primitive.mode ?? 4, 4);
    const vertices = metadata.accessors[attributes.POSITION].count;
    if (!ordered.has(index)) {
      const a = metadata.accessors[index];
      assert.ok(a.type === 'SCALAR' && [5123, 5125].includes(a.componentType));
      const ArrayType = a.componentType === 5123 ? Uint16Array : Uint32Array;
      const input = data(index);
      const original = new ArrayType(input.buffer, input.byteOffset, a.count);
      const indices = Uint32Array.from(original);
      const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
      assert.equal(count, vertices);
      assert.equal(remap.length, vertices);
      const permutation = { vertices, remap };
      ordered.set(index, permutation);
      streams.set(index, { mode: 'TRIANGLES', stride: ArrayType.BYTES_PER_ELEMENT,
        packedInput: new Uint8Array(ArrayType.from(indices).buffer),
        check(decoded) {
          assert.deepEqual(topology(new ArrayType(decoded.buffer, decoded.byteOffset, a.count), vertices),
            topology(original, vertices, remap));
        } });
    }
    const permutation = ordered.get(index);
    assert.equal(permutation.vertices, vertices);
    for (const [name, i] of Object.entries(attributes)) {
      if (streams.has(i)) {
        assert.equal(streams.get(i).permutation, permutation);
        continue;
      }
      const a = metadata.accessors[i];
      assert.equal(a.count, vertices);
      const values = data(i);
      const { remap } = permutation;
      const common = { mode: 'ATTRIBUTES', permutation };
      if (name === 'COLOR_0') {
        // The source visibility is one greyscale value, no transparency.
        assert.ok(a.type === 'VEC4' && a.componentType === 5123 && a.normalized);
        const colors = new Uint16Array(values.buffer, values.byteOffset, vertices * 4);
        const rgba = Buffer.alloc(vertices * 4);
        for (let j = 0; j < vertices; j++) {
          const value = colors[4 * j];
          assert.ok(value === colors[4 * j + 1] && value === colors[4 * j + 2] && colors[4 * j + 3] === 65535);
          const level = Math.round(value / 257);
          assert.ok(Math.abs(257 * level - value) <= 128);
          rgba.fill(level, 4 * remap[j], 4 * remap[j] + 3);
          rgba[4 * remap[j] + 3] = 255;
        }
        a.componentType = 5121;
        streams.set(i, { ...common, stride: 4, packedInput: rgba });
      } else if (name === 'NORMAL') {
        assert.ok(a.type === 'VEC3' && a.componentType === 5126);
        const three = new Float32Array(values.buffer, values.byteOffset, vertices * 3);
        const four = new Float32Array(vertices * 4);
        for (let j = 0; j < vertices; j++) four.set(three.subarray(j * 3, j * 3 + 3), remap[j] * 4);
        // A signed short normal has a padding lane to align vertices on 4 bytes.
        a.componentType = 5122;
        a.normalized = true;
        streams.set(i, { ...common, stride: 8, filter: 'OCTAHEDRAL',
          packedInput: MeshoptEncoder.encodeFilterOct(four, vertices, 8, 15),
          check(decoded) {
            const result = new Int16Array(decoded.buffer, decoded.byteOffset, vertices * 4);
            for (let j = 0; j < result.length; j++) {
              assert.ok(Math.abs(result[j] / 32767 - four[j]) < .0003, 'normal outside tolerance');
            }
          } });
      } else {
        assert.ok(name === 'POSITION' && a.type === 'VEC3' && a.componentType === 5126);
        const positions = Buffer.alloc(vertices * 12);
        for (let j = 0; j < vertices; j++) values.copy(positions, remap[j] * 12, j * 12, j * 12 + 12);
        streams.set(i, { ...common, stride: 12, packedInput: positions });
      }
    }
  }
  assert.equal(streams.size, metadata.accessors.length);

  // Optional motion indices reference the same vertices, shading and
  // assemblies. Normal glTF clients and still frames use the original
  // topology. Never join separate materials, parts or UV seams by hand.
  const positions = metadata.meshes.flatMap(mesh => mesh.primitives.map(p => metadata.accessors[p.attributes.POSITION]));
  const extent = Math.max(...[0, 1, 2].map(axis =>
    Math.max(...positions.map(p => p.max[axis])) - Math.min(...positions.map(p => p.min[axis]))));
  const triangles = metadata.meshes.flatMap(mesh => mesh.primitives)
    .reduce((n, p) => n + metadata.accessors[p.indices].count / 3, 0);
  if (!workshop && triangles > 60000) for (const mesh of metadata.meshes) for (const primitive of mesh.primitives) {
    const { indices, attributes } = primitive;
    const { componentType, count } = metadata.accessors[indices];
    const finish = metadata.materials[primitive.material].name;
    // Never collapse a decal into its carrier, narrow grille slats into
    // the radiator, or the instrument graphics into the screen glass.
    if (count < 480 || ['decal', 'mesh', 'trim', 'glass'].includes(finish) ||
        mesh.name === 'guidance' || (mesh.name === 'hood' && ['paint', 'black', 'seal'].includes(finish))) continue;
    const coated = ['paint', 'shell', 'rim', 'mirror', 'darkChrome'].includes(finish);
    const tread = ['rubber', 'lug'].includes(finish);
    const tolerance = extent * (coated ? .00026 : tread ? .00066 : .00125);
    const weight = extent * (coated ? .002 : .001);
    const IndexType = componentType === 5123 ? Uint16Array : Uint32Array;
    const input = data(indices), p = data(attributes.POSITION), n = data(attributes.NORMAL);
    const { vertices, remap } = ordered.get(indices);
    // Read the original normal buffer before quantisation. Remap only the
    // final indices to the cache-friendly vertex order used above.
    const [motion] = MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(new IndexType(input.buffer, input.byteOffset, count)),
      new Float32Array(p.buffer, p.byteOffset, vertices * 3), 3,
      new Float32Array(n.buffer, n.byteOffset, vertices * 3), 3,
      [weight, weight, weight], null,
      Math.floor(count * .16 / 3) * 3, tolerance, ['Prune', 'Permissive', 'ErrorAbsolute']);
    if (!motion.length || motion.length >= count * .82) continue;
    const accessor = metadata.accessors.length;
    primitive.extras = { ...primitive.extras, motionIndices: accessor };
    metadata.accessors.push({ bufferView: metadata.bufferViews.length, count: motion.length, type: 'SCALAR', componentType });
    metadata.bufferViews.push({ target: 34963 });
    streams.set(accessor, {
      mode: 'TRIANGLES', stride: IndexType.BYTES_PER_ELEMENT,
      packedInput: new Uint8Array(IndexType.from(motion, index => remap[index]).buffer),
      check(decoded) {
        assert.deepEqual(topology(new IndexType(decoded.buffer, decoded.byteOffset, motion.length), vertices),
          topology(motion, vertices, remap));
      },
    });
  }
  if (workshop) {
    for (const node of metadata.nodes) {
      assert.ok(node.extras?.part_id);
      // Keep the catalogue's explicit transform contract when the Blender
      // exporter elides a unit scale.
      if (node.mesh !== undefined) node.scale ??= [1, 1, 1];
    }
  }
  const result = encodeStreams(metadata, streams);
  const assemblies = workshop ? metadata.nodes.map(node => node.name) :
    metadata.scenes[metadata.scene ?? 0].nodes.map(i => metadata.nodes[i].extras?.assembly);
  assert.ok(assemblies.every(key => typeof key === 'string' && key.length));
  assert.equal(new Set(assemblies).size, assemblies.length);
  return { result, triangles, assemblies, metadata };
}

// Reuse the same interleaved alignment, decoder check and GLB container for the tour.
export function encodeStreams(metadata, streams) {
  const parts = [];
  let size = 0, expanded = 0;
  metadata.accessors.forEach(({ count, bufferView }, index) => {
    const view = metadata.bufferViews[bufferView];
    const { mode, stride, filter, packedInput, check } = streams.get(index);
    assert.equal(packedInput.length, count * stride);
    const packed = MeshoptEncoder.encodeGltfBuffer(packedInput, count, stride, mode, 0);
    const output = Buffer.alloc(count * stride);
    MeshoptDecoder.decodeGltfBuffer(output, count, stride, packed, mode, filter ?? 'NONE');
    if (check) check(output);
    else assert.ok(output.equals(packedInput), 'stream changed in buffer ' + index);
    view.buffer = 1;
    view.byteOffset = expanded;
    view.byteLength = count * stride;
    if (mode === 'ATTRIBUTES') view.byteStride = stride;
    expanded += align(view.byteLength);
    view.extensions = { [named]: { buffer: 0, byteOffset: size, byteLength: packed.length, byteStride: stride, count, mode, filter } };
    parts.push(packed, Buffer.alloc(align(packed.length) - packed.length));
    size += align(packed.length);
  });
  metadata.buffers = [{ byteLength: size }, { byteLength: expanded, extensions: { [named]: { fallback: true } } }];
  for (const key of ['extensionsRequired', 'extensionsUsed']) {
    metadata[key] = [...(metadata[key] || []), 'KHR_mesh_quantization', named];
  }
  const text = Buffer.from(JSON.stringify(metadata));
  const length = align(text.length);
  const header = Buffer.concat([u32(0x46546c67), u32(2), u32(28 + length + size), u32(length), u32(0x4e4f534a)]);
  const result = Buffer.concat([header, text, Buffer.alloc(length - text.length, 32), u32(size), u32(0x004e4942), ...parts]);
  return result;
}

// The infinite virtual floor has a black, partially transparent shadow pass.
// Compress the faint tail so that it dissolves into the gallery's own floor.
// Preserve all solid surfaces, lens and window colours, and dark tyre edges.
export async function productImages(file) {
  const { data, info: { width, height, channels } } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(channels, 4);
  const ramp = t => t >= 1 ? 1 : t * t * (3 - 2 * t);
  for (let y = 0; y < height; y++) {
    const bottom = ramp((height - 1 - y) / (height * .215));
    for (let x = 0; x < width; x++) {
      const a = 4 * (y * width + x) + 3;
      if (!data[a] || data[a] === 255 || Math.max(data[a - 1], data[a - 2], data[a - 3]) > 2) continue;
      const edge = ramp(Math.min(x, width - x - 1) / (width * .221));
      const coverage = data[a] / 255;
      data[a] = Math.round(255 * coverage ** 2.16 * (bottom * edge) ** (1 - coverage ** 4));
    }
  }
  const image = sharp(data, { raw: { width, height, channels } });
  const poster = await image.clone().resize({ width: 720, withoutEnlargement: true })
    .webp({ quality: 88, alphaQuality: 91, effort: 5 }).toBuffer();
  const studio = await image.webp({ quality: 94, alphaQuality: 97, effort: 5 }).toBuffer();
  return { poster, studio };
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
