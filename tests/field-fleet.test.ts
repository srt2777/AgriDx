import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Box3, Group, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { canDrive, fieldInspection, fieldLink, fieldParts, fieldTitle, fieldTractors } from '../src/pages/ShowroomPage/field-fleet';
import { fieldTractor } from '../src/pages/ShowroomPage/showroom-tractor';
import { motionDetail } from '../src/features/campus-equipment/motion-detail';
import { exhibitDimensions, hallAssets } from '../shared/equipment-reference';

const close = (a: number, b: number, tolerance = .0001) => assert.ok(Math.abs(a - b) <= tolerance, a + ' ≠ ' + b);

test('field selection only accepts the five driving exhibits and retains the weather and viewpoint', () => {
  assert.deepEqual(fieldTractors, ['t70', 'a1', 'a2', 'a3', 'b2']);
  for (const value of [null, '', 'a1:front', 'b3', 'd3', '../c2', '__proto__']) assert.equal(canDrive(value), false);
  for (const id of fieldTractors) {
    assert.ok(canDrive(id));
    assert.ok(fieldTitle(id, true) && fieldTitle(id, false));
    const url = new URL(fieldLink(id, '?at=field&weather=rain&machine=old'), 'https://example.test');
    assert.equal(url.pathname, '/showroom');
    assert.equal(url.searchParams.get('weather'), 'rain');
    assert.equal(url.searchParams.get('at'), 'field');
    assert.equal(url.searchParams.get('machine'), id === 't70' ? null : id);
    const labels = fieldParts(id);
    assert.equal(labels.length, 4);
    assert.equal(fieldInspection(id, '__proto__'), fieldInspection(id));
    assert.equal(fieldInspection(id, 'other&part=hood'), fieldInspection(id));
    for (const part of labels) {
      assert.ok(part.zh && part.en && part.detailZh && part.detailEn);
      const href = new URL(fieldInspection(id, part.id), 'https://example.test');
      assert.equal(href.pathname, id === 't70' ? '/models' : '/');
      assert.equal(href.searchParams.get('equipment'), id === 't70' ? null : id);
      assert.equal(href.searchParams.get('part'), part.id);
      if (id !== 't70') assert.ok(hallAssets[id].assemblies.includes(part.id));
    }
    assert.equal(labels.some(part => part.id === 'gps_antenna'), id === 't70');
  }
});

for (const id of fieldTractors) {
  if (id === 't70') continue;
  test(id + ' · field view retains axle geometry and steers fenders without rolling them', async () => {
    const raw = await readFile(new URL('../public/models/campus/' + id + '.glb', import.meta.url));
    const asset = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(raw).buffer, '');
    const detail = await motionDetail(asset);
    const { scene } = asset;
    const sourceSize = new Box3().setFromObject(scene, true).getSize(new Vector3());
    const machine = fieldTractor(scene, id);
    const { model, parts, geometry, wheels } = machine;
    try {
      const size = new Box3().setFromObject(model, true);
      const factor = 2.8 / sourceSize.z;
      close(size.min.y, 0);
      close(size.max.x - size.min.x, 2.8);
      close(size.max.z - size.min.z, sourceSize.x * factor);
      close(size.max.y, sourceSize.y * factor);
      const wheelBase = exhibitDimensions[id]!.measurements.find(m => m.key === 'wheelbase')!;
      close(geometry.span, wheelBase.mm / 1000 * factor);
      const [fl, fr, rl, rr] = geometry.offsets;
      close(fl[0], -fr[0], .005); close(rl[0], -rr[0], .005);
      close(fl[1], fr[1]); close(rl[1], rr[1]);
      assert.ok(fl[0] < 0 && rl[0] < 0 && fl[1] < 0 && rl[1] > 0);
      for (const { id: key } of fieldParts(id)) assert.ok(parts.has(key));
      assert.equal(wheels.length, 4);
      assert.ok(wheels[0].radius < wheels[2].radius);
      for (const { radius, pivot, axle } of wheels) {
        close(pivot.getWorldPosition(new Vector3()).y, radius);
        assert.ok(axle.children.length === 1 && axle.children[0].name.startsWith('wheel_'));
      }
      // The label follows the nearer rim instead of the centre of the
      // axle. Head-on views suppress the pair hidden by the chassis.
      const dot = new Group();
      for (const side of [-1, 1]) {
        for (const key of ['front', 'rear']) {
          const i = (key === 'front' ? 0 : 2) + (side > 0 ? 1 : 0);
          machine.alignLabel(key, new Vector3(2.3, 1.7, 4 * side), dot);
          assert.ok(dot.visible);
          const [z, back] = geometry.offsets[i];
          close(dot.position.x, -back);
          close(dot.position.y, wheels[i].radius);
          assert.ok(side * (dot.position.z - z) > 0);
          const leading = key === 'front' ? 1 : -1;
          machine.alignLabel(key, new Vector3(5 * leading, 1, -.01 * side), dot);
          assert.ok(dot.visible && side * dot.position.z > 0);
          machine.alignLabel(key, new Vector3(-5 * leading, 1, 0), dot);
          assert.ok(!dot.visible);
        }
      }
      machine.alignLabel('hood', new Vector3(-5, 1.4, 0), dot);
      assert.ok(!dot.visible);
      machine.alignLabel('hood', new Vector3(-3, 6, 0), dot);
      assert.ok(dot.visible);
      const guard = parts.get('fender_l')!;
      assert.equal(guard.parent, wheels[0].pivot);
      const wheel = scene.getObjectByName('wheel_fl')!;
      assert.equal(wheel.parent, scene.getObjectByName('front'));
      assert.equal(wheel.rotation.z, 0);
      machine.roll(3, 0);
      for (const { radius, axle } of wheels) close(radius * axle.rotation.z, -3);
      machine.roll(3, .32);
      assert.ok(wheels[1].pivot.rotation.y < wheels[0].pivot.rotation.y);
      const guardPose = guard.matrixWorld.clone();
      model.updateMatrixWorld(true);
      assert.ok(!guard.matrixWorld.equals(guardPose));
      guardPose.copy(guard.matrixWorld);
      machine.roll(6, .32);
      model.updateMatrixWorld(true);
      assert.ok(guard.matrixWorld.equals(guardPose));
      assert.ok(wheels[3].axle.rotation.z > wheels[2].axle.rotation.z);
      machine.roll(3, .32);
      for (const { radius, axle } of wheels) close(radius * axle.rotation.z, -3);
      // Orbit, export and idle must recover all the triangles after driving.
      const count = () => {
        let n = 0;
        model.traverse(object => {
          if (object instanceof Mesh) n += Math.min(object.geometry.drawRange.count, object.geometry.index!.count);
        });
        return n / 3;
      };
      const full = count();
      assert.equal(full, hallAssets[id].triangles);
      detail(true); assert.ok(count() < .8 * full);
      detail(false); assert.equal(count(), full);
    } finally {
      machine.dispose();
    }
  });
}
