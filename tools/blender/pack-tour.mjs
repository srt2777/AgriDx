// The campus is viewed at pedestrian distances. Reuse the reviewed inspection
// meshes and their baked visibility without loading 13 full GLBs in the tour.
// All decimation happens here, never in the user's render loop.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { digest, encodeStreams, topology } from './mesh-output.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = process.argv[2] || path.join(root, 'public/models/campus');
const types = ['finish', 'matte', 'glass'];
const finish = (metallicFactor, roughnessFactor, opacity = 1) => ({
  pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, opacity], metallicFactor, roughnessFactor },
  ...(opacity < 1 ? { alphaMode: 'BLEND', doubleSided: true } : {}),
});
const gltf = {
  asset: { version: '2.0', generator: 'AgriDx tour' }, scene: 0,
  scenes: [{ nodes: [] }], nodes: [], meshes: [], bufferViews: [], accessors: [],
  materials: [finish(.32, .265), finish(.08, .69), finish(.14, .12, .42)],
};
const streams = new Map();
function stream(array, count, type, componentType, limits, check) {
  const index = gltf.accessors.length;
  const faces = type === 'SCALAR';
  streams.set(index, { mode: faces ? 'TRIANGLES' : 'ATTRIBUTES',
    check, stride: array.byteLength / count, packedInput: Buffer.from(array.buffer, array.byteOffset, array.byteLength) });
  gltf.bufferViews.push({ target: faces ? 34963 : 34962 });
  gltf.accessors.push({ bufferView: index, count, type, componentType, normalized: !faces, ...limits });
  return index;
}

function primitive(group, type) {
  const indices = Uint32Array.from(group.triangles);
  const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const xyz = new Int16Array(count * 4);
  const normal = new Int8Array(count * 4);
  const colors = new Uint8Array(count * 4);
  const min = [32767, 32767, 32767], max = [-32767, -32767, -32767];
  for (let j = 0; j < remap.length; j++) {
    const i = remap[j];
    if (i >= count) continue;
    for (let c = 0; c < 3; c++) {
      const v = Math.round(group.positions[3 * j + c] * 32767 / 2);
      assert.ok(Math.abs(v) <= 32767);
      xyz[i * 4 + c] = v;
      min[c] = Math.min(v, min[c]);
      max[c] = Math.max(v, max[c]);
      normal[i * 4 + c] = Math.round(group.normals[3 * j + c] * 127);
      colors[i * 4 + c] = Math.min(255, Math.round(group.colors[3 * j + c] * 255));
    }
  }
  assert.ok(count < 65536);
  return { material: types.indexOf(type), indices: stream(Uint16Array.from(indices), indices.length, 'SCALAR', 5123, null,
    decoded => assert.deepEqual(topology(new Uint16Array(decoded.buffer, decoded.byteOffset, indices.length), count),
      topology(indices, count))),
    attributes: { POSITION: stream(xyz, count, 'VEC3', 5122, { min, max }),
      NORMAL: stream(normal, count, 'VEC3', 5120), COLOR_0: stream(colors, count, 'VEC3', 5121) } };
}

// Preserve parts of different colours independently. In particular a small
// rim must not be collapsed into the sidewall, or windows into the cab frame.
function simplify(mesh, target, offset, scale, reel) {
  const { position, normal, color } = mesh.geometry.attributes;
  const n = position.count;
  const coords = new Float32Array(n * 3), directions = new Float32Array(n * 3);
  const pt = new Vector3();
  for (let i = 0; i < n; i++) {
    pt.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(offset).multiplyScalar(scale).toArray(coords, i * 3);
    pt.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld).toArray(directions, i * 3);
  }
  const faces = Uint32Array.from(mesh.geometry.index.array);
  const trim = ['decal', 'sidewall', 'trim'].includes(mesh.material.name);
  const weight = trim ? .001 : .003;
  const [triangles] = MeshoptSimplifier.simplifyWithAttributes(faces, coords, 3, directions, 3,
    [weight, weight, weight], null, Math.floor(faces.length * (trim ? .01 : .047) / 3) * 3,
    reel ? .006 : trim ? .014 : .008, ['Prune', 'Permissive', 'ErrorAbsolute']);
  if (!triangles.length) return;
  const [remap] = MeshoptSimplifier.compactMesh(triangles);
  const start = target.positions.length / 3;
  const { r, g, b } = mesh.material.color;
  for (let j = 0; j < remap.length; j++) {
    if (remap[j] === 0xffffffff) continue;
    const i = (start + remap[j]) * 3;
    const v = mesh.material.transparent ? 1 : color.getX(j);
    target.colors[i] = v * r;
    target.colors[i + 1] = v * g;
    target.colors[i + 2] = v * b;
    for (let c = 0; c < 3; c++) {
      target.positions[i + c] = coords[j * 3 + c];
      target.normals[i + c] = directions[j * 3 + c];
    }
  }
  for (const t of triangles) target.triangles.push(t + start);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const names = 'a1 a2 a3 b1 b2 b3 c1 c2 c3 d1 d2 d3 diesel'.split(' ');
for (const id of names) {
  const bytes = await readFile(id === 'diesel' ? path.join(root, 'public/models/tractor-parts/tractor_parts.glb')
    : path.join(folder, id + '.glb'));
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '');
  const box = new Box3().setFromObject(scene, true);
  const base = box.getCenter(new Vector3());
  base.y = box.min.y;
  const reel = scene.getObjectByName('reel');
  const shaft = new Box3();
  if (reel) {
    // Centre the pivot on the bearings, not on the asymmetric tine tips.
    reel.traverse(obj => {
      if (obj.isMesh && obj.material.name === (id === 'c2' ? 'satin' : 'rim')) shaft.expandByObject(obj, true);
    });
    assert.ok(!shaft.isEmpty());
  }
  const pivot = shaft.getCenter(new Vector3());
  let radius = 0;
  const point = new Vector3();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const attr = mesh.geometry.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      point.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld).sub(base);
      radius = Math.max(radius, Math.hypot(point.x, point.z));
    }
  });
  const scale = Math.min(1.235 / radius, 1.44 / (box.max.y - base.y));
  gltf.scenes[0].nodes.push(gltf.nodes.length);
  const node = { name: id, children: [], extras: { source: digest(bytes), base: base.toArray(), scale } };
  gltf.nodes.push(node);
  let triangles = 0;
  for (const rotating of (reel ? [false, true] : [false])) {
    const bins = new Map();
    scene.traverse(mesh => {
      if (!mesh.isMesh || Boolean(reel?.getObjectById(mesh.id)) !== rotating) return;
      const type = mesh.material.transparent ? 'glass' : mesh.material.roughness >= .5 ? 'matte' : 'finish';
      if (!bins.has(type)) bins.set(type, { positions: [], normals: [], colors: [], triangles: [] });
      simplify(mesh, bins.get(type), rotating ? pivot : base, scale, rotating);
    });
    const primitives = [];
    for (const [type, group] of bins) {
      if (!group.triangles.length) continue;
      triangles += group.triangles.length / 3;
      primitives.push(primitive(group, type));
    }
    assert.ok(primitives.length);
    node.children.push(gltf.nodes.length);
    gltf.nodes.push({ name: id + (rotating ? '_reel' : '_static'), mesh: gltf.meshes.length, scale: [2, 2, 2],
      ...(rotating ? { translation: pivot.clone().sub(base).multiplyScalar(scale).toArray(), extras: { reel: true } } : {}) });
    gltf.meshes.push({ primitives });
  }
  console.log(id, triangles, 'triangles');
}
const result = encodeStreams(gltf, streams);
await writeFile(path.join(folder, 'tour.glb'), result);
const version = JSON.stringify({ model: digest(result) }, null, 2) + '\n';
await writeFile(path.join(process.argv[2] ? folder : path.join(root, 'shared'), 'tour-asset.json'), version);
console.log('Tour', digest(result), result.length);
