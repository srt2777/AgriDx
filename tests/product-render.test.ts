import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { hallAssets, type DeviceId } from '../src/features/campus-equipment/inspection';
import { followRenderCentre, productFit } from '../src/features/campus-equipment/render-frame';
import { startPinch } from '../src/features/campus-equipment/render-pinch';

test('fitting a product on a narrow phone leaves both edges of the machine in view', async () => {
  // Ignore the feathered shadow. Check the nearest solid pixel on every
  // row, including narrow parts like antennae and the tips of a header.
  const check = async (path: string, percent: number) => {
    const file = fileURLToPath(new URL(path, import.meta.url));
    const { data, info: { width } } = await sharp(file).extractChannel('alpha').raw()
      .toBuffer({ resolveWithObject: true });
    const full = path.includes('/studio/') || path.endsWith('-studio.webp');
    assert.equal(width, full ? 1920 : 720, path);
    let left = width, right = 0;
    for (let i = 0; i < data.length; i++) {
      if (data[i] < 148) continue;
      left = Math.min(left, i % width);
      right = Math.max(right, i % width + 1);
    }
    const coverage = (right - left) / width * percent;
    const inset = Math.min(left, width - right) / width;
    const margin = 50 - (.5 - inset) * percent;
    assert.ok(coverage >= 70, path + ' occupies ' + coverage + '%');
    assert.ok(margin >= 2, path + ' has ' + margin + '% clear at the edge');
  };
  for (const id of Object.keys(hallAssets) as DeviceId[]) {
    for (const dir of ['', 'studio/']) {
      await check('../public/models/campus/' + dir + id + '.webp', productFit(id));
    }
  }
  for (const id of ['diesel', 't70'] as const) {
    const base = '../src/components/parts-tractor/' + id;
    await check(base + (id === 't70' ? '' : '-preview') + '.webp', productFit(id));
    await check(base + '-expanded.webp', productFit(id, true));
    await check(base + '-studio.webp', productFit(id));
    await check(base + '-expanded-studio.webp', productFit(id, true));
  }
});

test('two fingers scale the same detail about their moving midpoint without stretching the photograph', () => {
  const frame = { width: 400, height: 740, left: 10, top: 60 };
  const image = { width: 440, height: 303.6, left: -10, top: 278.2 };
  const pinch = startPinch(frame, image, 110, { x: 254, y: 430, span: 64 }, 1920)!;
  const out = pinch({ x: 226, y: 444, span: 256 });
  assert.equal(out.scale, 4);
  assert.equal(out.detail.x, .6);
  assert.ok(Math.abs(out.detail.y - .5) < .001);
  assert.deepEqual(out.target, { x: 216, y: 384 });
  assert.equal(pinch({ x: 30, y: 40, span: 7 }).scale, 1);
  assert.equal(pinch({ x: 210, y: 430, span: 540 }).scale, 1920 / 440);
  assert.equal(startPinch(frame, image, 110, { x: 0, y: 0, span: 0 }, 1920), undefined);
  // The shorter side limits the image in landscape. Opening the gesture
  // on an already zoomed image must preserve its initial magnification.
  const wide = { ...frame, width: 830, height: 276 };
  const resume = startPinch(wide, { ...image, width: 800, height: 552 }, 110, { x: 210, y: 430, span: 60 }, 1280)!;
  assert.ok(Math.abs(resume({ x: 245, y: 413, span: 60 }).scale - 2) < 1e-6);
});

test('turning a phone after panning keeps the same part at the centre', () => {
  const area = {
    clientWidth: 390, clientHeight: 780, scrollLeft: 605, scrollTop: 162,
    scrollTo(options?: ScrollToOptions | number) {
      assert.ok(options && typeof options === 'object');
      this.scrollLeft = Math.max(0, options.left!);
      this.scrollTop = Math.max(0, options.top!);
    },
  };
  const image = { offsetWidth: 1600, offsetHeight: 1104 };
  const sync = followRenderCentre(area, image);
  // After the initial zoom the user pans to a different part.
  area.scrollLeft += 240;
  area.scrollTop -= 69;
  sync();
  Object.assign(area, { clientWidth: 820, clientHeight: 310, scrollLeft: 780 });
  Object.assign(image, { offsetWidth: 2000, offsetHeight: 1380 });
  sync();
  sync();
  assert.deepEqual([area.scrollLeft, area.scrollTop], [890, 448.75]);
  // A hidden dialog must not reset the remembered position.
  area.clientWidth = 0;
  sync();
  Object.assign(area, { clientWidth: 390, clientHeight: 780 });
  Object.assign(image, { offsetWidth: 1600, offsetHeight: 1104 });
  sync();
  assert.deepEqual([area.scrollLeft, area.scrollTop], [845, 93]);
});
