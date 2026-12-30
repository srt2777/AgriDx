import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { dieselModelPath } from '../src/components/parts-tractor/parts-catalog';
import { disposeStudioModel, readStudioModel } from '../src/lib/studio-model';

test('工坊与部件定位使用同一份带版本的柴油机，出错后能重新读取', async t => {
  const bytes = await readFile(new URL('../public/' + dieselModelPath.split('?')[0], import.meta.url));
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(++requests === 1 ? bytes.subarray(0, 65) : bytes));
  const controller = new AbortController();
  await assert.rejects(readStudioModel(dieselModelPath, controller.signal), /Incomplete/);
  const { scene } = await readStudioModel(dieselModelPath, controller.signal);
  let meshes = 0;
  scene.traverse(child => { if (child instanceof Mesh) meshes++; });
  assert.ok(meshes > 20);
  disposeStudioModel(scene);
  controller.abort();
  await assert.rejects(readStudioModel(dieselModelPath, controller.signal), { name: 'AbortError' });
  assert.equal(requests, 2);
});

test('同一视图内共用的轮胎几何、贴图与底图只释放一次', t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'ImageBitmap');
  class Bitmap {
    released = 0;
    close() { this.released++; }
  }
  Object.defineProperty(globalThis, 'ImageBitmap', { value: Bitmap, configurable: true });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'ImageBitmap', prior);
    else Reflect.deleteProperty(globalThis, 'ImageBitmap');
  });
  const image = new Bitmap();
  const map = new Texture(image as unknown as ImageBitmap);
  const roughnessMap = new Texture(image as unknown as ImageBitmap);
  const geometry = new BoxGeometry();
  const rubber = new MeshStandardMaterial({ map, roughnessMap });
  const original = rubber.clone();
  const root = new Group();
  root.add(new Mesh(geometry, rubber), new Mesh(geometry, [rubber, rubber]));
  const released = new Map<string, number>();
  const objects = [map, roughnessMap, geometry, rubber, original];
  for (const object of objects) {
    object.addEventListener('dispose', () => released.set(object.uuid, (released.get(object.uuid) ?? 0) + 1));
  }
  disposeStudioModel(root, [original, original]);
  assert.deepEqual(objects.map(object => released.get(object.uuid)), [1, 1, 1, 1, 1]);
  assert.equal(image.released, 1);
});
