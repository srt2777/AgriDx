import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fitEngineToPart } from '../src/components/parts-tractor/engine-fit';

test('engine fit stays inside its host and is independent of tractor position and quantization scale', () => {
  const tractor = new THREE.Group(), engine = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, .9, .7));
  engine.add(mesh); tractor.add(engine);
  const fit = fitEngineToPart(engine);
  assert.ok(fit.scale * 4.8 <= 1.2 && fit.scale * 2.6 <= .9 && fit.scale * 1.3 <= .7);
  tractor.position.set(3, 4, -2); tractor.rotation.y = .7;
  engine.position.set(1.1, 1.6, 0); engine.scale.setScalar(.537);
  const moved = fitEngineToPart(engine);
  assert.ok(Math.abs(moved.scale - fit.scale) < 1e-10);
  moved.position.forEach((v, i) => assert.ok(Math.abs(v - fit.position[i]) < 1e-10));
  const attached = new THREE.Group(); engine.add(attached);
  const before = attached.getWorldPosition(new THREE.Vector3());
  engine.position.y += .55;
  const after = attached.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(after.y - before.y - .55) < 1e-10);
  mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
});

test('inline six keeps the wrist pin, rod and crankpin connected through two full turns', async () => {
  const { crankRadius, rodLength, throws } = await import('../src/components/engine-demo/kinematics');
  const { buildCutaway } = await import('../src/components/engine-demo/cutaway');
  const drive = buildCutaway();
  try {
    assert.equal(throws.length, 6);
    assert.equal(drive.engine.length, 6);
    const end = new THREE.Vector3();
    for (let n = 0; n <= 144; n++) {
      drive.pose(n * Math.PI / 36, (1 - Math.cos(n * Math.PI / 72)) / 2);
      drive.group.updateMatrixWorld(true);
      for (const [i, { piston, rod, crank }] of drive.engine.entries()) {
        crank.localToWorld(end.set(0, crankRadius, 0));
        assert.ok(end.distanceTo(rod.position) < 1e-8);
        rod.localToWorld(end.set(0, rodLength, 0));
        assert.ok(end.distanceTo(piston.position) < 1e-8);
        assert.equal(piston.position.y, drive.engine[5 - i].piston.position.y);
        assert.equal(piston.position.x, i - 2.5);
        assert.equal(piston.position.z, 0);
      }
    }
    const bearings = drive.engine.slice(0, 3).map(p => p.crank.rotation.x);
    assert.ok(Math.abs(bearings.reduce((s, a) => s + Math.sin(a), 0)) < 1e-8);
    assert.ok(Math.abs(bearings.reduce((s, a) => s + Math.cos(a), 0)) < 1e-8);
    const links = drive.engine.map(p => p.rod.geometry);
    assert.equal(new Set(links).size, 1);
    assert.ok(drive.group.children.length <= 32);
  } finally {
    drive.dispose();
  }
});

test('assembled six-cylinder cutaway fits inside the illustrated engine at every crank angle', async () => {
  const { buildCutaway } = await import('../src/components/engine-demo/cutaway');
  const model = buildCutaway();
  const host = new THREE.Mesh(new THREE.BoxGeometry(1.23, .89, .64));
  try {
    const fit = fitEngineToPart(host);
    const group = model.group;
    group.scale.setScalar(fit.scale);
    group.position.fromArray(fit.position);
    const limits = new THREE.Box3().setFromObject(host);
    for (let n = 0; n < 12; n++) {
      model.pose(n * Math.PI / 6, 0);
      const cut = new THREE.Box3().setFromObject(group, true);
      assert.ok(limits.containsBox(cut), JSON.stringify(cut));
    }
  } finally {
    model.dispose();
    host.geometry.dispose();
    host.material.dispose();
  }
});
