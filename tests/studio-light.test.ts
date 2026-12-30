import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { CubeUVReflectionMapping, HalfFloatType, type WebGLRenderer } from 'three';
import { reflectionCards } from '../src/lib/studio-environment';
import { contactPixels } from '../src/lib/studio-shadow';
import { orbitDamping } from '../src/lib/motion-tokens';
import { inspectionRatios, motionBudget } from '../src/features/campus-equipment/motion-detail';

test('the photographic environment has the expected finite HDR pixels and independent texture lifetimes', async () => {
  const packed = await readFile(new URL('../src/lib/studio-reflections.bin', import.meta.url));
  const data = gunzipSync(packed);
  assert.equal(data.length, 384 * 512 * 8);
  const pixels = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
  assert.equal(pixels.some(n => (n & 0x7c00) === 0x7c00), false);
  assert.ok(pixels.some(n => n > 0x3c00 && n < 0x7c00));
  const gl = {} as WebGLRenderer;
  const first = reflectionCards(gl, pixels)!;
  const second = reflectionCards(gl, pixels)!;
  assert.equal(first.texture.mapping, CubeUVReflectionMapping);
  assert.equal(first.texture.type, HalfFloatType);
  assert.notEqual(first.texture, second.texture);
  let closed = 0;
  for (const cards of [first, second]) cards.texture.addEventListener('dispose', () => { closed++; });
  first.dispose();
  assert.equal(closed, 1);
  second.dispose();
  assert.equal(closed, 2);
  assert.equal(reflectionCards({ extensions: { has: () => false } } as unknown as WebGLRenderer, null), null);
});

test('a tyre contact is denser than a high part and independent of mesh order, with transparent edges', () => {
  const tyre = { xyz: new Float32Array([0, 0, 0, -1.5, 0, 0, 1.5, 0, 0]) };
  const chassis = { xyz: new Float32Array([0, .12, 0]) };
  const contact = contactPixels([tyre, chassis]);
  const lighter = contactPixels([chassis]);
  assert.deepEqual(contact, contactPixels([chassis, tyre]));
  const side = Math.sqrt(contact.length / 4);
  const centre = (side / 2 * side + side / 2) * 4 + 3;
  assert.ok(contact[centre] > lighter[centre] && lighter[centre] > 0);
  for (let i = 0; i < side; i++) {
    for (const edge of [i, side * (side - 1) + i, i * side, (i + 1) * side - 1]) {
      assert.equal(contact[edge * 4 + 3], 0);
    }
  }
});

test('the same elapsed time leaves the same manual orbit at 30, 60 and 120 Hz', () => {
  const remaining = (hz: number) => (1 - orbitDamping(1 / hz)) ** (hz / 10);
  assert.ok(Math.abs(remaining(30) - remaining(60)) < 1e-12);
  assert.ok(Math.abs(remaining(60) - remaining(120)) < 1e-12);
  assert.ok(remaining(60) > .3 && remaining(60) < .4);
  assert.equal(orbitDamping(0), orbitDamping());
  assert.ok(orbitDamping(3) < 1 && orbitDamping(3) > .9);
});

test('quality adapts only to sustained motion and always restores full detail at rest', () => {
  const adapt = motionBudget();
  assert.equal(adapt(100, true), false);
  assert.equal(adapt(185, true), false);
  assert.equal(adapt(201, true), false);
  assert.equal(adapt(259, true), false);
  assert.equal(adapt(275, false), false);
  assert.equal(adapt(1000, true), false);
  assert.equal(adapt(1016, true, true), false);
  assert.equal(adapt(1032, true, true), true);
  assert.equal(adapt(1048, false, true), false);
  assert.equal(adapt(1064, false), false);
  assert.equal(adapt(1280, true), true);
  assert.equal(motionBudget()(1280, true), false);
});

test('only the settled frame takes extra samples on a small inspection canvas', () => {
  const desktop = inspectionRatios(722, 498, 1);
  assert.equal(desktop.still, 1.5);
  assert.equal(desktop.moving, 1);
  assert.ok(desktop.coarse < desktop.moving);
  assert.equal(inspectionRatios(358, 380, 3).still, 2);
  for (const [w, h] of [[320, 410], [816, 575], [1920, 1080], [3840, 2160]]) {
    for (const density of [.8, 1, 1.25, 2, 3]) {
      const { moving, coarse, still } = inspectionRatios(w, h, density);
      assert.ok(coarse <= moving && moving <= still);
      assert.ok(moving <= density && still <= 2);
      assert.ok(coarse ** 2 * w * h <= 300001);
      assert.ok(still ** 2 * w * h <= (still > moving ? 840001 : 2200001));
    }
  }
});
