import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { Box3, Mesh, PerspectiveCamera, Vector3, type WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import inspection from '../shared/inspection-models.json' with { type: 'json' };
import { assemblies, hallAssets, exhibitQuestion } from '../shared/equipment-reference';
import { exhibitInquiry } from '../server/diagnosis/exhibit-inquiry';
import { catalogParts } from '../src/components/parts-tractor/parts-catalog';
import { detailPass } from '../src/components/parts-tractor/adaptive-parts';
import { motionDetail } from '../src/features/campus-equipment/motion-detail';
import { bonnetHinge } from '../src/features/inspection/bonnet';
import { defaultDetail, inspectionPath, insideBonnet } from '../src/features/inspection/detail';
import { sectionForPart } from '../src/features/sections/route';
import { decodeStudioModel, disposeStudioModel } from '../src/lib/studio-model';

test('one model level per visit, including constrained connections', () => {
  assert.equal(defaultDetail({}), 'fine');
  assert.equal(defaultDetail({ deviceMemory: 4, hardwareConcurrency: 4 }), 'fine');
  assert.equal(defaultDetail({ hardwareConcurrency: 2 }), 'light');
  assert.equal(defaultDetail({ deviceMemory: 2 }), 'light');
  for (const connection of [{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }]) {
    assert.equal(defaultDetail({ connection }), 'light');
  }
  assert.equal(defaultDetail({ connection: { effectiveType: '4g' } }), 'fine');
});

async function model(machine: keyof typeof inspection) {
  const { triangles, assemblies: ids, version, uri } = inspection[machine];
  const bytes = await readFile(new URL('../public/' + uri, import.meta.url));
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.ok(bytes.length < 10_000_000);
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 12), version);
  assert.equal(inspectionPath(machine), uri + '?v=' + version);
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, end).toString());
  assert.ok(doc.extensionsRequired.includes('EXT_meshopt_compression'));
  assert.equal(doc.animations, undefined);
  assert.equal(doc.cameras, undefined);
  assert.deepEqual(doc.scenes[doc.scene].nodes.map((i: number) => doc.nodes[i].name), ids);
  assert.equal(new Set(ids).size, ids.length);
  for (const resource of [...doc.buffers, ...doc.images ?? []]) assert.ok(!('uri' in resource));
  let total = 0, moving = 0;
  await MeshoptDecoder.ready;
  for (const mesh of doc.meshes) {
    for (const primitive of mesh.primitives) {
      const { attributes, indices } = primitive;
      const count = doc.accessors[attributes.POSITION].count;
      assert.equal(doc.accessors[attributes.NORMAL].count, count);
      assert.equal(doc.accessors[attributes.COLOR_0].count, count);
      if (doc.materials[primitive.material].name.startsWith('scan_')) {
        assert.equal(doc.accessors[attributes.TEXCOORD_0].count, count);
        assert.ok(doc.materials[primitive.material].normalTexture);
      }
      total += doc.accessors[indices].count / 3;
      moving += doc.accessors[primitive.extras?.motionIndices ?? indices].count / 3;
      for (const key of [indices, primitive.extras?.motionIndices]) {
        if (key === undefined) continue;
        const list = doc.accessors[key];
        const ext = doc.bufferViews[list.bufferView].extensions.EXT_meshopt_compression;
        const first = end + 8 + ext.byteOffset;
        assert.equal(ext.count, list.count);
        assert.equal(ext.mode, 'TRIANGLES');
        const array = ext.byteStride === 2 ? new Uint16Array(ext.count) : new Uint32Array(ext.count);
        MeshoptDecoder.decodeGltfBuffer(new Uint8Array(array.buffer), ext.count, ext.byteStride,
          bytes.subarray(first, first + ext.byteLength), ext.mode, ext.filter);
        assert.ok(array.every(index => index < count));
      }
    }
  }
  assert.equal(total, triangles);
  assert.ok(moving > 0 && moving < total * .6);
  return { bytes, end, doc };
}

test('6M fine geometry retains tyre contact, calibrated size, independent components and working hinge', async () => {
  const { bytes } = await model('6m');
  const data = await decodeStudioModel(Uint8Array.from(bytes).buffer);
  const root = data.scene;
  try {
    root.updateMatrixWorld(true);
    assert.ok(inspection['6m'].triangles > hallAssets.a2.triangles * 2);
    assert.deepEqual(inspection['6m'].assemblies, [...hallAssets.a2.assemblies, 'engine', 'radiator']);
    for (const node of root.children) {
      assert.equal(node.userData.assembly, node.name);
      assert.ok(assemblies[node.name]);
    }
    const box = new Box3().setFromObject(root, true);
    assert.deepEqual(box.getSize(new Vector3()).toArray().map(n => Math.round(n * 1000)), [2806, 3050, 5580]);
    const wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map(name => {
      const wheel = new Box3().setFromObject(root.getObjectByName(name)!, true);
      assert.ok(Math.abs(wheel.min.y) < .0001);
      return wheel.getCenter(new Vector3());
    });
    assert.ok(Math.abs(wheels[0].z - wheels[2].z - 2.8) < .006);
    const cover = root.getObjectByName('hood')!;
    const scale = 3 / 5.58;
    const xyz: number[] = [];
    const point = new Vector3();
    cover.traverse(part => {
      if (!(part instanceof Mesh)) return;
      const position = part.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).multiplyScalar(scale);
        xyz.push(point.x, point.y, point.z);
      }
    });
    const hinge = bonnetHinge(Float32Array.from(xyz), scale, cover);
    const origin = cover.position.clone();
    const delta = new Vector3(...assemblies.hood.offset);
    hinge.move(.38, 0, delta);
    hinge.move(1, 0, delta);
    root.updateMatrixWorld(true);
    const exposed = new Box3().setFromObject(cover, true);
    const lifted = new Box3().setFromArray(hinge.raised);
    assert.ok(exposed.max.y > 3.6);
    assert.ok(exposed.min.z >= -.2);
    for (const k of ['min', 'max'] as const) {
      assert.ok(exposed[k].multiplyScalar(scale).distanceTo(lifted[k]) < .0001);
    }
    hinge.move(0, 1, delta);
    assert.ok(cover.position.distanceTo(origin.clone().addScaledVector(delta, 1 / scale)) < .0001);
    hinge.move(0, 0, delta);
    assert.ok(cover.position.equals(origin));
    assert.equal(cover.rotation.x, 0);
    const lod = await motionDetail(data);
    const count = () => {
      let elements = 0;
      root.traverse(part => {
        if (part instanceof Mesh) elements += Math.min(part.geometry.getIndex()!.count, part.geometry.drawRange.count);
      });
      return elements / 3;
    };
    lod(true);
    assert.ok(count() < inspection['6m'].triangles * .76);
    lod(false);
    assert.equal(count(), inspection['6m'].triangles);
  } finally { disposeStudioModel(root); }
});

test('T70 retains the original component identities, UV textures, wheel centres and explode directions', async () => {
  const { bytes, end, doc } = await model('t70');
  assert.ok(inspection.t70.triangles > 248990 * 2);
  const parts = catalogParts('t70');
  assert.equal(parts.length, 14);
  assert.equal(doc.nodes.length, parts.length);
  for (const part of parts) {
    const node = doc.nodes.find((n: { name: string }) => n.name === part.name);
    assert.equal(node.extras.part_id, part.partId);
    assert.equal(node.extras.label_zh, part.labelZh);
    assert.equal(node.extras.surface_visibility, true);
    assert.ok(node.extras.source_part);
    assert.deepEqual(node.extras.explode_dir.map((v: number) => +v.toFixed(5)), part.explodeDir);
    if (part.name.startsWith('hub_')) {
      const wheel = doc.nodes.find((n: { name: string }) => n.name === part.name.replace('hub_', 'wheel_'));
      const [x, y, z] = wheel.extras.explode_dir;
      assert.deepEqual(node.extras.inspection_offset, [x, y, z + Math.sign(z) * .267]);
    }
    if (part.name.startsWith('wheel_') || part.name.startsWith('hub_')) {
      assert.equal(Math.sign(node.translation[0]), part.name.at(-2) === 'f' ? 1 : -1);
      assert.equal(Math.sign(node.translation[2]), part.name.endsWith('l') ? -1 : 1);
      assert.ok(Math.abs(node.translation[1] - .189) < .003);
    }
  }
  assert.equal(doc.images.length, 3);
  for (const map of doc.images) {
    assert.equal(map.mimeType, 'image/webp');
    const { buffer, byteOffset, byteLength } = doc.bufferViews[map.bufferView];
    assert.equal(buffer, 0);
    const start = end + 8 + byteOffset;
    const info = await sharp(bytes.subarray(start, start + byteLength)).metadata();
    assert.deepEqual([info.width, info.height], [2048, 2048]);
  }
});

test('both components under the bonnet open the right diagram and the agent explains their scope', () => {
  for (const key of ['engine', 'radiator']) {
    assert.ok(insideBonnet(key));
    assert.equal(sectionForPart('6m', key), key === 'engine' ? 'engine' : 'cooling');
    for (const zh of [true, false]) {
      const reply = exhibitInquiry(exhibitQuestion('a2', zh, key));
      assert.ok(reply?.understanding.includes(assemblies[key][zh ? 'zh' : 'en'][0]));
    }
  }
  for (const key of [null, 'hood', 'cab', 'toString']) assert.equal(insideBonnet(key), false);
});

test('T70 recovers full topology and shadows after dropped GPU frames, including the last split pose', () => {
  let ratio = 1, coarse = false;
  const camera = new PerspectiveCamera();
  const shadowMap = { needsUpdate: false };
  const gl = {
    domElement: { ownerDocument: { defaultView: { devicePixelRatio: 1 } } },
    shadowMap, getPixelRatio: () => ratio, setPixelRatio: (value: number) => { ratio = value; },
  } as unknown as WebGLRenderer;
  const pass = detailPass(next => { coarse = next; });
  assert.equal(pass.moved(camera, 0), false);
  pass.paint(gl, camera, 800, 600, 0, 1, false);
  assert.ok(shadowMap.needsUpdate);
  assert.equal(ratio, 2);
  shadowMap.needsUpdate = false;
  camera.rotateY(.2);
  assert.ok(pass.moved(camera, 0));
  pass.paint(gl, camera, 800, 600, 0, 100, true);
  assert.equal(shadowMap.needsUpdate, false);
  pass.missed(135, true);
  pass.missed(150, true);
  assert.ok(pass.moved(camera, .4));
  pass.paint(gl, camera, 800, 600, .4, 180, true);
  assert.ok(coarse && ratio <= 1 && shadowMap.needsUpdate);
  shadowMap.needsUpdate = false;
  assert.equal(pass.moved(camera, .4), false);
  pass.paint(gl, camera, 800, 600, .4, 220, false);
  assert.equal(coarse, false);
  assert.equal(ratio, 2);
  assert.ok(shadowMap.needsUpdate);
  camera.position.x = 1;
  assert.ok(pass.moved(camera, .4));
});
