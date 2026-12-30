// Stock glTF 2.0: float positions, original PNG textures, no Meshopt or
// WebP extension required. The website controls these poses in real time.
// node --import tsx tools/blender/export-exhibits.mjs source-dir output-dir
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Object3D, Vector3 } from 'three';
import { assemblies } from '../../shared/equipment-reference.ts';
import { bonnetHinge } from '../../src/features/inspection/bonnet.ts';
import { encodeGlb } from './mesh-output.mjs';
import { t70Atlas } from './t70-atlas.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output || resolve(input) === resolve(output)) throw Error('Provide separate source and output directories');
await mkdir(output, { recursive: true });

function appendTo(doc, chunks) {
  return bytes => {
    const id = doc.bufferViews.length;
    const pad = Buffer.alloc((4 - bytes.length % 4) % 4);
    const target = doc.buffers[0];
    doc.bufferViews.push({ buffer: 0, byteOffset: target.byteLength, byteLength: bytes.length });
    target.byteLength += bytes.length + pad.length;
    chunks.push(bytes, pad);
    return id;
  };
}

function addMotion(doc, append, electric) {
  // Share the root offsets and the exact bonnet pivot with the viewer.
  const clip = { name: 'Assembly study', channels: [], samplers: [] };
  function data(type, values, extra = {}) {
    const index = doc.accessors.length;
    const bufferView = append(Buffer.from(Float32Array.from(values.flat()).buffer));
    doc.accessors.push({ bufferView, type, componentType: 5126, count: values.length, ...extra });
    return index;
  }
  const duration = electric ? 6 : 11;
  const times = Array.from({ length: duration * 30 + 1 }, (_, i) => i / 30);
  const input = data('SCALAR', times, { min: [0], max: [duration] });
  function animate(node, path, values) {
    const output = data(path === 'translation' ? 'VEC3' : 'VEC4', values);
    clip.channels.push({ target: { node, path }, sampler: clip.samplers.length });
    clip.samplers.push({ input, output, interpolation: 'LINEAR' });
  }
  function smooth(t) {
    const s = Math.min(1, Math.max(0, t));
    return s * s * (3 - 2 * s);
  }
  for (const id of doc.scenes[doc.scene].nodes) {
    const node = doc.nodes[id];
    const origin = new Object3D();
    if (node.translation) origin.position.fromArray(node.translation);
    const start = origin.position.clone();
    const offset = electric ? new Vector3(...(node.extras.inspection_offset ?? node.extras.explode_dir)) :
      new Vector3(...assemblies[node.name].offset).multiplyScalar(5.58);
    const travel = [], turns = [];
    let hinge;
    if (node.name === 'hood') {
      assert.ok(!electric && !node.rotation && !node.scale);
      const box = doc.meshes[node.mesh].primitives.flatMap(p => {
        const { min, max } = doc.accessors[p.attributes.POSITION];
        return [...min, ...max];
      });
      hinge = bonnetHinge(Float32Array.from(box), 1, origin);
    }
    for (const time of times) {
      const t = time - (electric ? 0 : 5);
      const split = smooth((t - .4) / 1.9) - smooth((t - 3.7) / 1.9);
      if (hinge) {
        const open = smooth((time - .3) / 1.55) - smooth((time - 3.2) / 1.55);
        hinge.move(open, split, offset);
        turns.push(origin.quaternion.toArray());
      } else origin.position.copy(start).addScaledVector(offset, split);
      travel.push(origin.position.toArray());
    }
    if (turns.length) animate(id, 'rotation', turns);
    if (turns.length || offset.lengthSq()) animate(id, 'translation', travel);
  }
  doc.animations = [clip];
}

for (const [file, label] of [['a2', '6M-2104'], ['t70', 'T70']]) {
  const raw = await readFile(resolve(input, file + '.glb'));
  const end = raw.readUInt32LE(12) + 20;
  const doc = JSON.parse(raw.subarray(20, end));
  assert.equal(doc.buffers.length, 1);
  const chunks = [raw.subarray(end + 8)];
  doc.buffers[0].byteLength = chunks[0].length;
  const append = appendTo(doc, chunks);
  const electric = file === 't70';
  if (electric) {
    const apply = await t70Atlas(true);
    for (const [i, bytes] of apply(doc).entries()) doc.images[i].bufferView = append(bytes);
  }
  doc.asset.extras = { exhibit: label, purpose: '结构展示。各总成的展开方向仅为便于观察，不能据此拆装。',
    scope: 'Assembly illustration. Not a repair, wiring or dimension reference.' };
  addMotion(doc, append, electric);
  const glb = encodeGlb(doc, chunks);
  const path = resolve(output, label + '.glb');
  await writeFile(path, glb);
  console.log(label, glb.length, 'bytes,', doc.animations[0].channels.length, 'motion channels');
}
