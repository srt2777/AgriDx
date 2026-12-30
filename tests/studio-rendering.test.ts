import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scopeFiberFrame } from '../scripts/lib/fiber-frame';
import * as THREE from 'three';
import { preparePartsRoot } from '../src/components/parts-tractor/load-parts-tractor';
import { finishT70, motionFrames, partsFootprint, studioBackdrop, studioPoseBounds, studioQuality, studioShadowVolume } from '../src/components/parts-tractor/studio-rendering';

test('the pinned Fiber render loop keeps the viewer and subscriptions local to each frame', () => {
  const bundle = readFileSync(new URL('../node_modules/@react-three/fiber/dist/events-9ce18a08.esm.js', import.meta.url), 'utf8');
  const scoped = scopeFiberFrame(bundle);
  assert.ok(scoped, 'When upgrading Fiber, check whether upstream already releases the last frame');
  assert.doesNotMatch(scoped, /^let (?:state|subscribers|subscription);$/m);
  assert.match(scoped, /const subscribers = state\.internal\.subscribers;/);
  assert.match(scoped, /const subscription = subscribers\[i\];/);
  assert.match(scoped, /const state = root\.store\.getState\(\);/);
  assert.equal(scopeFiberFrame(scoped), null);
  assert.equal(scopeFiberFrame(bundle + '\n// another build'), null);
});

test('shadow frustum scales with the actual machine and covers exploded endpoints', () => {
  for (const scale of [.1, 1, 10]) {
    const box = new THREE.Box3(new THREE.Vector3(-2, 0, -1).multiplyScalar(scale), new THREE.Vector3(2, 3, 1).multiplyScalar(scale));
    const offset = new THREE.Vector3(0, 2, 1).multiplyScalar(scale);
    const volume = studioShadowVolume(box, [offset]);
    const corner = box.max.clone().add(offset);
    assert.ok(corner.distanceTo(volume.center) < volume.radius);
    assert.ok(volume.extent > volume.radius);
    assert.ok(volume.near > 0 && volume.far > volume.radius * 5);
    assert.ok(Math.abs(volume.normalBias / volume.radius - .0015) < 1e-10);
  }
});
test('mobile quality lowers pixel and shadow cost while retaining texture filtering', () => {
  const mobile = studioQuality(true), desktop = studioQuality(false);
  assert.ok(mobile.dpr[1] < desktop.dpr[1]);
  assert.ok(mobile.shadowSize < desktop.shadowSize);
  assert.ok(mobile.reflectionSize < desktop.reflectionSize && mobile.reflectionSize >= 64);
  assert.ok(mobile.anisotropy >= 1 && mobile.anisotropy < desktop.anisotropy);
});

test('end-pose framing follows a split part in parent space without moving the current scene', () => {
  const parent = new THREE.Group();
  parent.rotation.z = Math.PI / 2;
  parent.position.set(10, 0, 0);
  parent.scale.set(2, 2, 2);
  const object = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  object.scale.setScalar(.002);
  object.position.set(1.5, 0, 0);
  parent.add(object);
  const part = { object, base: new THREE.Vector3(1, 0, 0), dir: new THREE.Vector3(2, 0, 0) };
  for (const [eased, expectedY] of [[0, 2], [.5, 4], [1, 6]]) {
    const box = studioPoseBounds([part], eased);
    assert.ok(box.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(10, expectedY, 0)) < 1e-6);
    assert.ok(box.getSize(new THREE.Vector3()).x < .009);
    assert.equal(object.position.x, 1.5);
  }
  assert.equal(studioPoseBounds([], 1).isEmpty(), true);
  object.geometry.dispose();
  object.material.dispose();
});

test('studio motion retries busy frames and releases the last fence on exit', () => {
  let busy = true, submitted = 0, rendered = 0, released = 0;
  const context = {
    TIMEOUT_EXPIRED: 1,
    SYNC_GPU_COMMANDS_COMPLETE: 2,
    fenceSync: () => ({ id: ++submitted }),
    clientWaitSync: (_sync: unknown, _flags: number, timeout: number) => {
      assert.equal(timeout, 0);
      return busy ? 1 : 0;
    },
    deleteSync: () => released++,
  };
  const frames = motionFrames(context as unknown as WebGL2RenderingContext);
  const draw = () => frames.draw(() => { rendered++; });
  assert.equal(draw(), true);
  for (let n = 0; n < 100; n++) assert.equal(draw(), false);
  assert.deepEqual([rendered, submitted, released], [1, 1, 0]);
  busy = false;
  assert.equal(draw(), true);
  assert.deepEqual([rendered, submitted, released], [2, 2, 1]);
  frames.release();
  frames.release();
  assert.equal(released, 2);
});

test('unmounted canvases stop forwarding context-loss events to the next machine', async () => {
  const { bindContextLoss } = await import('../src/lib/webgl');
  const canvas = new EventTarget(); let losses = 0;
  const unbind = bindContextLoss(canvas as unknown as HTMLCanvasElement, () => losses++);
  const activeLoss = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(activeLoss);
  assert.equal(losses, 1); assert.equal(activeLoss.defaultPrevented, true);
  unbind(); canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  assert.equal(losses, 1);
});

test('T70 tyres and paint keep the supplied texture with independent reflectance and matching reset colours', () => {
  const root = new THREE.Group();
  const texture = new THREE.Texture();
  const atlas = new THREE.MeshPhysicalMaterial({ map: texture });
  for (const part_id of ['wheel_fl', 'body_shell', 'hub_fl']) {
    const object = new THREE.Mesh(new THREE.BoxGeometry(), atlas);
    object.userData = { part_id };
    root.add(object);
  }
  const prepared = preparePartsRoot(root, () => null);
  finishT70(prepared.records);
  const [tyre, shell, hub] = prepared.records.map(record => {
    const { paint, color } = record.slots[0];
    assert.ok(paint instanceof THREE.MeshPhysicalMaterial && color);
    assert.equal(paint.map, texture);
    assert.notEqual(paint, atlas);
    assert.ok(paint.color.equals(color));
    return paint;
  });
  assert.ok(tyre.color.r < hub.color.r && tyre.roughness > shell.roughness);
  assert.equal(tyre.metalness, 0);
  assert.ok(shell.clearcoat > 0);
  assert.equal(atlas.clearcoat, 0);
  assert.equal(atlas.color.r, 1);
  prepared.dispose();
});

test('workshop contact follows an off-centre scaled model without moving its vertices or receiving picks', () => {
  const root = new THREE.Group();
  root.position.set(5, 1, 3);
  root.scale.setScalar(2);
  const block = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 2), new THREE.MeshStandardMaterial());
  root.add(block);
  const footprint = partsFootprint(root);
  const { floor } = footprint;
  assert.deepEqual(floor.position.toArray(), [5, 0, 3]);
  assert.equal(floor.scale.x, 4 / 3);
  assert.equal(floor.material.map!.image.width, 256);
  assert.equal(new THREE.Raycaster().intersectObject(floor).length, 0);
  assert.deepEqual(root.position.toArray(), [5, 1, 3]);
  let disposed = 0;
  for (const resource of [floor.geometry, floor.material, floor.material.map!]) {
    resource.addEventListener('dispose', () => { disposed++; });
  }
  footprint.dispose();
  assert.equal(disposed, 3);
  block.geometry.dispose();
  block.material.dispose();
  const ramp = studioBackdrop('#ffffff', '#333333');
  assert.equal(ramp.image.data?.[0], 255);
  assert.equal(ramp.image.data?.[255 * 4], 51);
  ramp.dispose();
});
