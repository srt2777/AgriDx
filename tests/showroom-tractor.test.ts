import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { fieldDistance, fieldTractor, slewCamera } from '../src/pages/ShowroomPage/showroom-tractor';
import { terrainHeight } from '../src/pages/ShowroomPage/showroom-data';

test('展场 T70 使用原车部件，轮毂和车胎同转，转向不改变源模型', async () => {
  const bytes = await readFile(new URL('../public/models/t70-parts/t70_parts_meshopt.glb', import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Keep the real mesh buffers and physical materials. Only substitute the
  // image decoder on Node, which has no browser ImageBitmap.
  loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new T.Texture() }));
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '');
  const original = scene.getObjectByName('wheel_fl') as T.Mesh;
  const base = original.position.clone();
  const machine = fieldTractor(scene);
  try {
    const { wheels, model, parts, floor } = machine;
    assert.equal(parts.size, 14);
    const box = new T.Box3().setFromObject(model, true);
    assert.ok(Math.abs(box.max.x - box.min.x - 2.8) < 1e-5);
    assert.ok(Math.abs(box.min.y) < 1e-4);
    const tyre = parts.get('wheel_fl') as T.Mesh;
    assert.ok(tyre.material !== original.material);
    assert.equal(tyre.material.map, original.material.map);
    assert.equal(tyre.material.metalness, 0);
    assert.ok(tyre.material.color.r < original.material.color.r);
    assert.equal(wheels.length, 4);
    machine.roll(2, .4);
    model.updateMatrixWorld(true);
    let steered = 0;
    for (const { front, radius, pivot, axle } of wheels) {
      assert.equal(axle.children.length, 2);
      const [t, h] = axle.children;
      assert.equal(t.name.replace('wheel_', 'hub_'), h.name);
      assert.ok(radius > .35 && radius < .6);
      assert.ok(Math.abs(radius * axle.rotation.z + 2) < 1e-5);
      assert.equal(pivot.rotation.y, front ? -.4 : 0);
      if (front) steered++;
    }
    assert.equal(steered, 2);
    assert.ok(original.position.equals(base));
    assert.equal(original.parent, scene);

    const point = new T.Vector3();
    for (const [x, z, yaw] of [[0, 0, 0], [4, 5, 1.2], [12, -10, -.8]]) {
      machine.placeShadow(x, z, yaw);
      floor.updateWorldMatrix(true, false);
      const vertices = floor.geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(floor.matrixWorld);
        assert.ok(Math.abs(point.y - terrainHeight(point.x, point.z) - .032) < .0001);
      }
    }
  } finally {
    machine.dispose();
  }
});

test('展场环视按屏幕宽高留边，切换至跟车时绕开车身', () => {
  for (const [w, h] of [[320, 749], [390, 844], [960, 630], [1920, 1080]]) {
    const distance = fieldDistance(w, h);
    const half = Math.tan(T.MathUtils.degToRad(33 / 2)) * distance;
    assert.ok(half > 1.5 && half * w / h > 1.9);
  }
  const centre = new T.Vector3(14, 1, -32);
  const goal = centre.clone().add(new T.Vector3(0, 2, -7));
  const current = centre.clone().add(new T.Vector3(0, 1, 6));
  for (let i = 0; i < 80; i++) {
    slewCamera(current, goal, centre, .25);
    assert.ok(current.distanceTo(centre) >= 6);
  }
  assert.ok(current.distanceTo(goal) < 1e-5);
});
