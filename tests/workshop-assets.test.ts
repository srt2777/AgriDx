import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Box3, Mesh, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildCutaway } from '../src/components/engine-demo/cutaway';
import { INTERNAL_PARTS } from '../src/components/parts-tractor/parts-motion';
import { assemblyFrame } from '../src/components/parts-tractor/assembly-frame';
import { fitEngineToPart } from '../src/components/parts-tractor/engine-fit';
import { dieselSystems, organizeDiesel, systemAnchor } from '../src/components/tractor-systems';
import { getComponentBounds, getComponentOwner, getComponentMeshes } from '../src/components/tractor-component-utils';
import { preparePartsRoot } from '../src/components/parts-tractor/load-parts-tractor';
import { catalogByName, dieselModelVersion } from '../src/components/parts-tractor/parts-catalog';
import { buildLeaders, placeLabels } from '../src/components/parts-tractor/part-callouts';
import { exteriorDirection, studioGround, studioPoseBounds } from '../src/components/parts-tractor/studio-rendering';

test('柴油机工坊解码后的车轮着地，分解到位时全部子件相互分开', async () => {
  const bytes = await readFile(new URL('../public/models/tractor-parts/tractor_parts.glb', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 12), dieselModelVersion);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const model = await loader.parseAsync(new Uint8Array(bytes).buffer, '');
  const parts = preparePartsRoot(model.scene);
  try {
    const { records } = parts;
    assert.equal(records.length, 26);
    const assembled = buildLeaders(records);
    const wheels = assembled.filter(({ record }) => record.name.startsWith('wheel_'));
    assert.equal(wheels.length, 4);
    for (const { record, point } of assembled) {
      const spec = catalogByName(record.name)?.node;
      assert.ok(spec);
      assert.equal(record.labelZh, spec.labelZh);
      assert.ok(record.dir.distanceTo(new Vector3(...spec.explodeDir)) < 1e-6);
      assert.ok(record.slots.length && record.slots.every(slot => slot.paint && slot.paint.vertexColors === !slot.paint.transparent), record.name);
      const box = new Box3().setFromObject(record.object, true);
      assert.ok(box.containsPoint(point), record.name);
      if (record.name.startsWith('wheel_')) {
        assert.ok(Math.abs(box.min.y) < .003, record.name);
        const outward = exteriorDirection(record);
        assert.ok(outward && outward.z * point.z > 0);
        assert.equal(Math.sign(point.z), record.name.endsWith('l') ? -1 : 1);
        assert.equal(Math.sign(point.x), record.name.startsWith('wheel_f') ? 1 : -1);
      }
    }
    const hood = records.find(r => r.partId === 'engine_hood')!;
    const engine = assembled.find(({ record }) => record.partId === 'engine')!;
    assert.ok(new Box3().setFromObject(hood.object).containsPoint(engine.point));
    checkFraming(engine.record);
    checkPartSightlines(records, model.scene);
    const floor = studioGround(records);
    for (const phase of [0, .1, .25, .5, .75, .9, 1]) {
      assert.ok(floor(phase) < studioPoseBounds(records, phase).min.y);
    }
    const expanded = records.map(record => studioPoseBounds([record], 1));
    for (const [i, box] of expanded.entries()) {
      for (let j = i + 1; j < expanded.length; j++) {
        assert.ok(!box.intersectsBox(expanded[j]), records[i].name + ' / ' + records[j].name);
      }
    }
  } finally {
    parts.dispose();
  }
});

// A camera may frame the right bounds while an entirely different wheel,
// bonnet or cab sits in front. Check the first opaque surface on actual rays.
function checkPartSightlines(records: ReturnType<typeof preparePartsRoot>['records'], scene: import('three').Group) {
  const ray = new Raycaster();
  const probes = [[0, 0], [0, .22], [0, .49], [.22, 0], [-.22, .22], [-.22, 0]];
  const inside = records.filter(record => INTERNAL_PARTS.has(record.partId));
  assert.deepEqual(inside.map(r => r.name).sort(),
    ['battery', 'clutch', 'engine', 'frame', 'front_axle', 'gearbox', 'radiator', 'rear_axle']);
  for (const record of records) {
    if (INTERNAL_PARTS.has(record.partId)) continue;
    const direction = exteriorDirection(record);
    assert.ok(direction, record.name);
    for (const aspect of [.7, 1.55]) {
      const pose = assemblyFrame([record], 0, direction, aspect, 27)!;
      const eye = new PerspectiveCamera(27, aspect, .01, 90);
      eye.position.copy(pose.target).addScaledVector(direction.clone().normalize(), Math.max(pose.orbit.radius, 1.2));
      eye.lookAt(pose.target);
      eye.updateMatrixWorld();
      const visible = probes.some(([x, y]) => {
        ray.setFromCamera(new Vector2(x, y), eye);
        const first = ray.intersectObject(scene).find(hit => {
          const mesh = hit.object;
          return mesh instanceof Mesh && !mesh.material.transparent;
        });
        return first && record.object.getObjectById(first.object.id);
      });
      assert.ok(visible, record.name + ' hidden at ' + aspect);
    }
  }
}

// Frame the actual moving geometry, not just the outside of the engine
// housing. The part can still be travelling when the user changes aspect.
function checkFraming(record: ReturnType<typeof preparePartsRoot>['records'][number]) {
  const drive = buildCutaway();
  const { object, base, dir } = record;
  const direction = new Vector3(.38, .29, 1);
  const fit = fitEngineToPart(object);
  drive.group.scale.setScalar(fit.scale);
  drive.group.position.fromArray(fit.position);
  drive.group.userData.integratedEngine = true;
  object.add(drive.group);
  try {
    assert.equal(assemblyFrame([], 0, direction, 1, 27, true), null);
    for (const aspect of [320 / 460, 1, 940 / 460]) {
      for (const spread of [0, .45, 1]) {
        object.position.copy(base).addScaledVector(dir, 1 - spread);
        const pose = assemblyFrame([record], spread, direction, aspect, 27, true)!;
        const camera = new PerspectiveCamera(27, aspect, .01, 100);
        camera.position.setFromSpherical(pose.orbit).add(pose.target);
        camera.lookAt(pose.target);
        camera.updateMatrixWorld();
        object.position.copy(base).addScaledVector(dir, spread);
        let extent = 0;
        const vertex = new Vector3();
        for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
          drive.pose(angle, spread);
          drive.group.updateWorldMatrix(true, true);
          drive.group.traverse(node => {
            if (!(node instanceof Mesh)) return;
            const positions = node.geometry.getAttribute('position');
            for (let i = 0; i < positions.count; i++) {
              vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).project(camera);
              extent = Math.max(extent, Math.abs(vertex.x), Math.abs(vertex.y));
              if (Math.abs(vertex.z) >= 1) assert.fail('cutaway clipped by camera');
            }
          });
        }
        assert.ok(extent > .7 && extent < .94, JSON.stringify({ aspect, spread, extent }));
      }
    }
  } finally {
    object.position.copy(base);
    object.remove(drive.group);
    object.updateWorldMatrix(true, true);
    drive.dispose();
  }
}

test('小屏和宽屏的部件标注有行距、避开工具栏，并优先保留关键部件', () => {
  for (const [w, h] of [[320, 460], [1080, 620]]) {
    const anchors = Array.from({ length: 30 }, (_, index) => ({
      x: index % 2 ? w * .39 : w * .61, y: h * .5 + index, priority: index >= 26, index, width: 72,
    }));
    const labels = placeLabels([...anchors, { ...anchors[0], x: 6, index: 32, priority: true }], w, h);
    for (const anchor of anchors.filter(a => a.priority)) assert.ok(labels.some(row => row.index === anchor.index));
    for (const side of [true, false]) {
      const rows = labels.filter(label => label.left === side);
      assert.ok(rows.length >= 2 && rows.length <= (w < 520 ? 4 : 7));
      for (const [i, row] of rows.entries()) {
        assert.ok(row.row >= 80 && row.row <= h - 90);
        assert.ok(Math.min(row.x, w - row.x) > row.width + 26);
        if (i > 0) assert.ok(row.row >= rows[i - 1].row + 32);
      }
    }
    assert.deepEqual(placeLabels(anchors, w, 160), []);
  }
});

test('定位页与拆解页共用柴油机，七个系统覆盖每个网格，展开后相互分离', async () => {
  const bytes = await readFile(new URL('../public/models/tractor-parts/tractor_parts.glb', import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '');
  const model = scene.clone(true);
  const original = getComponentBounds(scene, 'all');
  organizeDiesel(model);
  assert.equal(model.children.length, 7);
  assert.equal(scene.children.length, 23);
  assert.ok(getComponentBounds(model, 'all').equals(original));
  const meshes = getComponentMeshes(model, 'all');
  for (const mesh of meshes) assert.ok(getComponentOwner(mesh));
  const expanded: Box3[] = [];
  const systems = Object.keys(dieselSystems) as (keyof typeof dieselSystems)[];
  let total = 0;
  for (const key of systems) {
    const group = model.getObjectByName('system_' + key)!;
    const point = group.localToWorld(systemAnchor(group, key));
    assert.ok(getComponentBounds(model, key).expandByScalar(.0001).containsPoint(point), key);
    total += getComponentMeshes(model, key).length;
    group.position.set(...dieselSystems[key].offset);
    const box = getComponentBounds(model, key);
    assert.ok(!box.isEmpty() && expanded.every(b => !box.intersectsBox(b)), key);
    expanded.push(box);
  }
  assert.equal(total, meshes.length);
  assert.ok(getComponentBounds(scene, 'all').equals(original));
});
