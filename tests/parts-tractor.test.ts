import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { catalogByName, catalogParts, hoverLabel, partTitle, selectionForPart, type CatalogPart } from '../src/components/parts-tractor/parts-catalog';
import { faultList, partExample } from '../src/components/parts-tractor/part-faults';
import { studioGround } from '../src/components/parts-tractor/studio-rendering';
import { preparePartsRoot } from '../src/components/parts-tractor/load-parts-tractor';
import { DEFAULT_PARTS_MODEL, orderedParts, studioEntry } from '../src/components/parts-tractor/parts-models';
import { explodedPosition, partVisual, smoothstep, studioTransition, visualSets } from '../src/components/parts-tractor/parts-motion';

test('workshop routes keep the diesel selection and never apply an unknown model to the T70', () => {
  const request = (s: string) => studioEntry(new URLSearchParams(s));
  assert.deepEqual(request(''), { model: 't70', selection: null });
  assert.deepEqual(request('part=battery_box'), { model: 't70', selection: 'battery_box' });
  assert.deepEqual(request('part=engine'), { model: 't70', selection: null });
  assert.deepEqual(request('machine=diesel&part=battery_box'), { model: 'diesel', selection: null });
  assert.deepEqual(request('machine=unrelated&part=wheel_fl'), { model: 't70', selection: null });
  for (const model of ['diesel', 't70'] as const) {
    for (const part of catalogParts(model)) {
      const href = 'machine=' + model + '&part=';
      assert.deepEqual(request(href + part.name), { model, selection: selectionForPart(part.partId, model) });
      for (const child of part.children) assert.deepEqual(request(href + child.name), { model, selection: child.name });
    }
  }
});

test('focus and explosion finish on time after slow, paused or sparse frames', () => {
  assert.equal(studioTransition(5000, 4999, 740), 0);
  assert.equal(studioTransition(5000, 5000, 625), 0);
  assert.equal(studioTransition(5000, 5370, 740), .5);
  assert.equal(studioTransition(5000, 5625, 625), 1);
  assert.equal(studioTransition(5000, 11000, 740), 1);
});

test('部件表里的组和子件使用各自的爆炸方向', () => {
  assert.equal(catalogParts().length, 23);
  for (const name of ['fenders', 'headlights'] as const) {
    const group = catalogByName(name);
    assert.ok(group);
    assert.equal(group.node.group, true);
    assert.ok(group.node.children.length >= 2);
    for (const child of group.node.children) {
      assert.equal(child.partId, name);
      assert.equal(child.explodeDir.length, 3);
      assert.notDeepEqual(child.explodeDir, [0, 0, 0]);
    }
  }
  assert.equal(selectionForPart('fenders'), 'group:fenders');
  assert.equal(selectionForPart('engine'), 'engine');
});

test('爆炸位移在两端贴合，中间按平滑步进', () => {
  assert.deepEqual(explodedPosition([1, 2, 3], [0, 4, -1], 0), [1, 2, 3]);
  assert.deepEqual(explodedPosition([1, 2, 3], [0, 4, -1], 1), [1, 6, 2]);
  const quarter = explodedPosition([0, 0, 0], [1, 0, 0], 0.25);
  assert.equal(smoothstep(0.25), 0.15625);
  assert.ok(quarter[0] < 0.25);
  assert.equal(quarter[0], 0.15625);
});

test('故障模式让内部件脉冲，外壳变成淡透视', () => {
  const engine = partVisual({ partId: 'engine', selected: true, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'engine' });
  assert.equal(engine.pulse, true);
  assert.equal(engine.opacity, 1);
  const hood = partVisual({ partId: 'engine_hood', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'engine' });
  assert.equal(hood.opacity, 0.15);
  assert.equal(hood.depthWrite, false);
  const tyre = partVisual({ partId: 'wheel_rl', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'engine' });
  assert.equal(tyre.desaturate, 0.72);
  assert.equal(tyre.pulse, false);
  const xray = partVisual({ partId: 'cab', selected: false, hovered: false, hasSelection: true, presentation: 'xray', faultPartId: null });
  assert.equal(xray.opacity, 0.22);
});

test('示例故障按部件编号索引，并且都能在部件表里找到', () => {
  const ids = new Set(catalogParts().map(part => part.partId));
  assert.ok(faultList().includes('engine'));
  for (const id of faultList()) {
    assert.ok(ids.has(id), id);
    assert.ok(partExample(id).faults.length > 0);
  }
  assert.match(partExample('engine').faults[0].zh, /启动/);
});

test('部件表里的每个零件都能在模型里找到带缩放的网格', () => {
  const nodes = glbDocument().nodes as GltfNode[];
  const byName = new Map(nodes.map(node => [node.name, node]));
  const expectMesh = (part: CatalogPart) => {
    const node = byName.get(part.name);
    assert.ok(node, part.name);
    assert.equal(node.extras?.part_id, part.partId);
    assert.equal(node.extras?.label_zh, part.labelZh);
    if (part.group) {
      assert.equal(node.mesh, undefined);
      assert.ok((node.children?.length ?? 0) >= part.children.length);
      for (const child of part.children) expectMesh(child);
      return;
    }
    assert.equal(typeof node.mesh, 'number');
    assert.ok(Array.isArray(node.scale) && node.scale.length === 3 && node.scale.every(value => value > 0));
    assert.ok(Array.isArray(node.extras?.explode_dir) && node.extras.explode_dir.length === 3);
  };
  for (const part of catalogParts()) expectMesh(part);
  assert.equal(nodes.filter(node => typeof node.mesh === 'number').length, 26);
});

test('部件模型用 three 自带的 Meshopt 解码器', () => {
  assert.equal(MeshoptDecoder.supported, true);
  assert.equal(typeof MeshoptDecoder.decodeGltfBufferAsync, 'function');
});

test('鸿鹄 T70 是新版工坊的默认机型，14 个部件带中文名和爆炸方向', () => {
  assert.equal(DEFAULT_PARTS_MODEL, 't70');
  assert.equal(catalogParts('t70').length, 14);
  assert.deepEqual(orderedParts('t70').slice(0, 3).map(part => part.partId), ['body_shell', 'roof_cap', 'battery_box']);
  for (const part of catalogParts('t70')) {
    assert.equal(part.group, false);
    assert.notEqual(part.labelZh, '');
    assert.ok(part.explodeDir.some(value => value !== 0), part.partId);
  }
  const wheel = catalogByName('wheel_fl', 't70');
  const dieselWheel = catalogByName('wheel_fl');
  assert.ok(wheel && dieselWheel);
  assert.equal(partTitle(wheel.node, 'zh', 't70'), '左前轮');
  assert.equal(partTitle(dieselWheel.node, 'zh'), '轮胎 · 左前');
  assert.notDeepEqual(wheel.node.explodeDir, dieselWheel.node.explodeDir);
  assert.equal(hoverLabel('GPS天线', 'zh', 'gps_antenna', 't70'), 'GPS天线');
  assert.match(hoverLabel('GPS天线', 'en', 'gps_antenna', 't70'), /GPS antenna/);
  const ids = new Set(catalogParts('t70').map(part => part.partId));
  for (const id of faultList('t70')) {
    assert.ok(ids.has(id), id);
    assert.ok(partExample(id, 't70').faults.length > 0);
  }
  assert.ok(faultList('t70').includes('battery_box'));
  assert.match(partExample('battery_box', 't70').faults[0].zh, /电池舱/);
  assert.equal(partExample('engine', 't70').statusZh, '未标注');
});

test('鸿鹄 T70 故障示意点亮电池舱，并把车身外壳变成淡透视', () => {
  const sets = visualSets('t70');
  const battery = partVisual({ partId: 'battery_box', selected: true, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'battery_box', ...sets });
  assert.equal(battery.pulse, true);
  const shell = partVisual({ partId: 'body_shell', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'battery_box', ...sets });
  assert.equal(shell.opacity, 0.15);
  assert.equal(shell.depthWrite, false);
  const tyre = partVisual({ partId: 'wheel_fl', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'battery_box', ...sets });
  assert.equal(tyre.desaturate, 0.72);
  assert.equal(tyre.pulse, false);
  const closed = partVisual({ partId: 'body_shell', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'wheel_fl', ...sets });
  assert.equal(closed.opacity, 0.42);
  const dieselDefault = partVisual({ partId: 'body_shell', selected: false, hovered: false, hasSelection: true, presentation: 'solid', faultPartId: 'battery_box' });
  assert.notEqual(dieselDefault.opacity, 0.15);
});

test('鸿鹄 T70 的 Meshopt 节点保留量化缩放，爆炸方向与部件表一致', () => {
  const nodes = glbDocument('../public/models/t70-parts/t70_parts_meshopt.glb').nodes;
  const meshes = nodes.filter(node => typeof node.mesh === 'number');
  assert.equal(meshes.length, 14);
  const byName = new Map(nodes.map(node => [node.name, node]));
  for (const part of catalogParts('t70')) {
    const node = byName.get(part.name);
    assert.ok(node, part.name);
    assert.equal(node.extras?.part_id, part.partId);
    assert.equal(node.extras?.label_zh, part.labelZh);
    assert.deepEqual(node.extras?.explode_dir, [...part.explodeDir]);
    assert.ok(Array.isArray(node.scale) && node.scale.length === 3);
    assert.ok(node.scale.every(value => value > 0));
    assert.ok(node.scale.some(value => Math.abs(value - 1) > 1e-3), part.name);
    assert.ok(Array.isArray(node.translation) && node.translation.length === 3);
  }
});

test('部件材质克隆关闭顶点色，贴图不会被 COLOR_0 盖住', () => {
  const root = new THREE.Group();
  const source = new THREE.MeshStandardMaterial({ color: 0xffffff });
  source.vertexColors = true;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), source);
  mesh.name = 'body_shell';
  mesh.userData = { part_id: 'body_shell', label_zh: '车身外壳', explode_dir: [0, 0.4, 0] };
  const count = mesh.geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  colors.fill(0.2);
  mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  root.add(mesh);
  const prepared = preparePartsRoot(root, name => catalogByName(name, 't70'));
  const paint = prepared.records[0]?.slots[0]?.paint;
  assert.ok(paint);
  assert.equal(paint.vertexColors, false);
  assert.equal(source.vertexColors, true);
  const json = glbDocument('../public/models/t70-parts/t70_parts_meshopt.glb');
  for (const meshDef of json.meshes) {
    for (const primitive of meshDef.primitives) {
      assert.equal(primitive.attributes.COLOR_0, undefined);
    }
  }
  prepared.dispose();
});

test('only a highlighted part allocates outlines, retains their geometry on hover and disposes them on exit', () => {
  const root = new THREE.Group();
  const parts = ['battery_box', 'body_shell'].map(name => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    mesh.name = name;
    mesh.userData = { part_id: name };
    return mesh;
  });
  root.add(...parts);
  const prepared = preparePartsRoot(root, () => null);
  const [record] = prepared.records;
  record.setOutline(false);
  assert.deepEqual(parts.map(part => part.children.length), [0, 0]);
  record.setOutline(true);
  const [line] = parts[0].children;
  assert.ok(line instanceof THREE.LineSegments);
  assert.equal(line.visible, true);
  assert.equal(parts[0].material.onBeforeCompile, prepared.lighting.bind);
  assert.equal(parts[0].geometry.getAttribute('position').count, 24);
  record.setOutline(false);
  assert.equal(line.visible, false);
  record.setOutline(true);
  assert.equal(parts[0].children[0], line);
  assert.deepEqual(parts.map(part => part.children.length), [1, 0]);
  let freed = 0;
  line.geometry.addEventListener('dispose', () => freed++);
  prepared.dispose();
  assert.equal(freed, 1);
});

test('爆炸位移加在节点平移上，量化缩放保持不动', () => {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  mesh.name = 'battery_box';
  mesh.position.set(-0.0183, 0.2898, 0.0006);
  mesh.scale.setScalar(0.2548);
  mesh.userData = { part_id: 'battery_box', label_zh: '电池舱', explode_dir: [0.1, 0.2, 0.3] };
  root.add(mesh);
  const prepared = preparePartsRoot(root, name => catalogByName(name, 't70'));
  const record = prepared.records.find(item => item.partId === 'battery_box');
  assert.ok(record);
  assert.equal(record.labelZh, '电池舱');
  assert.deepEqual([record.dir.x, record.dir.y, record.dir.z], [0.1, 0.2, 0.3]);
  assert.equal(record.object.scale.x, 0.2548);
  const moved = explodedPosition([record.base.x, record.base.y, record.base.z], [record.dir.x, record.dir.y, record.dir.z], 1);
  record.object.position.set(moved[0], moved[1], moved[2]);
  assert.ok(Math.abs(record.object.position.x - (-0.0183 + 0.1)) < 1e-4);
  assert.ok(Math.abs(record.object.position.y - (0.2898 + 0.2)) < 1e-4);
  assert.equal(record.object.scale.x, 0.2548);
  assert.equal(record.object.scale.y, 0.2548);
  assert.equal(record.object.scale.z, 0.2548);
  prepared.dispose();
});

test('展示地面随真实 GLB 的电池舱和变速箱下沉，装配和拆解都不截断部件', () => {
  for (const [path, name] of [['../public/models/t70-parts/t70_parts_meshopt.glb', 'battery_box'],
    ['../public/models/tractor-parts/tractor_parts.glb', 'gearbox']]) {
    const node = glbDocument(path).nodes.find(row => row.name === name);
    assert.ok(node?.translation && node.extras?.explode_dir);
    const base = new THREE.Vector3().fromArray(node.translation);
    const dir = new THREE.Vector3().fromArray(node.extras.explode_dir);
    assert.ok(base.y + dir.y < 0);
    const object = new THREE.Mesh(new THREE.BoxGeometry(.2, .1, .2), new THREE.MeshBasicMaterial());
    object.position.copy(base);
    const ground = studioGround([{ object, base, dir }]);
    for (const amount of [0, .25, .5, .75, 1, .5, 0]) {
      const eased = smoothstep(amount);
      object.position.copy(base).addScaledVector(dir, eased);
      const bottom = new THREE.Box3().setFromObject(object).min.y;
      assert.ok(ground(eased) < bottom && ground(eased) <= 0);
    }
    assert.ok(ground(0) > -.001 && ground(1) < -.1);
    object.geometry.dispose();
    object.material.dispose();
  }
});

type GltfNode = {
  name?: string;
  mesh?: number;
  children?: number[];
  scale?: number[];
  translation?: number[];
  extras?: { part_id?: string; label_zh?: string; explode_dir?: number[] };
};

type GltfPrimitive = { attributes: { COLOR_0?: number } };

function glbDocument(relative = '../public/models/tractor-parts/tractor_parts.glb'): { nodes: GltfNode[]; meshes: { primitives: GltfPrimitive[] }[] } {
  const bytes = readFileSync(new URL(relative, import.meta.url));
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as { nodes: GltfNode[]; meshes: { primitives: GltfPrimitive[] }[] };
}

test('柴油部件模型的三角面数与目录一致，机罩仍可作为独立部件', () => {
  const bytes = readFileSync(new URL('../public/models/tractor-parts/tractor_parts.glb', import.meta.url));
  const size = bytes.readUInt32LE(12);
  const model = JSON.parse(bytes.subarray(20, 20 + size).toString('utf8')) as {
    nodes: GltfNode[];
    meshes: { primitives: { indices: number }[] }[];
    accessors: { count: number }[];
  };
  const manifest = JSON.parse(readFileSync(new URL('../public/models/tractor-parts/parts.json', import.meta.url), 'utf8')) as {
    total_triangles: number;
    parts: { name: string; triangles?: number }[];
  };
  const triangles = (mesh: number) => model.meshes[mesh].primitives.reduce((sum, primitive) => sum + model.accessors[primitive.indices].count / 3, 0);
  const hood = model.nodes.find(node => node.name === 'engine_hood');
  assert.equal(hood?.extras?.part_id, 'engine_hood');
  assert.notEqual(hood?.mesh, undefined);
  assert.equal(triangles(hood!.mesh!), manifest.parts.find(part => part.name === 'engine_hood')?.triangles);
  assert.equal(model.nodes.reduce((sum, node) => sum + (node.mesh === undefined ? 0 : triangles(node.mesh)), 0), manifest.total_triangles);
});
