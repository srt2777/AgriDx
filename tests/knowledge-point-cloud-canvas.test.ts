import assert from 'node:assert/strict';
import test from 'node:test';
import { Object3D, PerspectiveCamera } from 'three';
import { createKnowledgePointCloud } from '../src/pages/KnowledgePage/knowledge-point-cloud';
import { createCanvasPointPainter } from '../src/pages/KnowledgePage/knowledge-point-cloud-canvas';

test('the compatibility renderer paints all visible knowledge points on one canvas', () => {
  let frame: ImageData | undefined;
  const context = {
    createImageData: (width: number, height: number) => ({
      width, height, data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: (image: ImageData) => { frame = image; },
  };
  const canvas = { width: 0, height: 0, getContext: () => context };
  const positions = new Float32Array([-.6, 0, 0, 0, 0, 0, .6, 0, 0]);
  const colors = new Uint8Array([255, 102, 0, 255, 102, 0, 0, 255, 128]);
  const camera = new PerspectiveCamera(48, 1, .1, 30);
  camera.position.z = 3.1;
  for (const extent of [1, 0] as const) {
    const painter = createCanvasPointPainter(canvas as unknown as HTMLCanvasElement, positions, colors, extent);
    painter.resize(100, 100, 1);
    painter.paint(camera, new Object3D(), 0, -1);
    assert.ok(frame);
    const alpha = (column: number) => frame!.data[(50 * frame!.width + column) * 4 + 3];
    for (const column of [28, 50, 72]) assert.ok(alpha(column), 'point at pixel ' + column);
    const channel = (x: number, c: number) => frame!.data[(50 * frame!.width + x) * 4 + c];
    assert.equal(channel(50, 0), 255);
    assert.equal(channel(50, 1), 102);
    assert.equal(channel(72, 1), 255);
    assert.equal(channel(72, 2), 128);
    const initialCenter = alpha(50);
    painter.paint(camera, new Object3D(), 0, 1);
    assert.ok(alpha(50) > initialCenter);
    assert.ok(alpha(53), 'the selected point has a wider glow');
  }
});

test('放大光带复用像素，光效跟随焦点而不改变拾取位置', () => {
  let writes = 0;
  const image = { width: 100, height: 100, data: new Uint8ClampedArray(40_000) };
  const canvas = { width: 0, height: 0, getContext: () => ({
    createImageData: () => { writes++; return image; },
    putImageData: (value: ImageData) => assert.equal(value, image),
  }) };
  const camera = new PerspectiveCamera(48, 1, .1, 30);
  camera.position.z = 3.1;
  const group = new Object3D();
  const position = new Float32Array([.44, 0, 0]);
  const painter = createCanvasPointPainter(canvas as unknown as HTMLCanvasElement, position, new Uint8Array([50, 100, 255]), 0);
  painter.resize(100, 100, 1);
  const focus = { x: .5, y: .5, zoom: 2 };
  const red = (column: number) => image.data[(50 * 100 + column) * 4];
  painter.paint(camera, group, 0, -1);
  assert.equal(red(66), 50);
  painter.paint(camera, group, 0, -1, focus);
  assert.ok(red(73) > 50);
  assert.equal(red(66), 0);
  painter.paint(camera, group, 1, -1, focus);
  assert.ok(red(73) > 50);
  painter.paint(camera, group, 1, -1);
  assert.equal(red(66), 50);
  assert.equal(red(73), 0);
  assert.equal(writes, 1);
});

test('按住旋转时，久保田标注在每次绘制时跟随星团，暂停动效也不等松手', () => {
  let queued: FrameRequestCallback | undefined;
  let frame = 0;
  let paints = 0;
  const context = {
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: () => { paints++; },
  };
  const attributes = new Map<string, string>();
  const canvas = { width: 0, height: 0, getContext: () => context,
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    removeAttribute: (key: string) => attributes.delete(key),
    getBoundingClientRect: () => ({ width: 900, height: 460 }) } as unknown as HTMLCanvasElement;
  const button = { dataset: { group: '1' }, hidden: true, style: { transform: '' } };
  const pin = { hidden: true, style: { transform: '' } };
  const labels = { querySelectorAll: () => [button], querySelector: (selector: string) => selector === '.cloud-pin' ? pin : null } as unknown as HTMLElement;
  class Observer { observe() {} disconnect() {} }
  const browser = {
    devicePixelRatio: 1.25, ResizeObserver: Observer, IntersectionObserver: Observer,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: (callback: FrameRequestCallback) => { queued = callback; return ++frame; },
    cancelAnimationFrame: () => { queued = undefined; },
  };
  const originals = new Map(Object.keys(browser).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const paint = (expectBrand = true, delay = 0) => {
    const callback = queued;
    queued = undefined;
    assert.ok(callback);
    const initial = paints;
    callback(performance.now() + delay);
    assert.equal(paints, initial + 1);
    if (expectBrand) assert.equal(button.hidden, false);
    return button.style.transform;
  };
  try {
    Object.assign(globalThis, browser);
    const groups = ['约翰迪尔', '久保田'].map((label, i) => ({ label, ids: i ? ['K'] : ['A', 'B'], titles: [],
      uppercaseIds: true, collection: 'archive' as const }));
    for (const playing of [false, true]) {
      const cloud = createKnowledgePointCloud(canvas, groups, () => playing, 'canvas', undefined, labels);
      try {
        assert.equal(attributes.has('data-painted'), false);
        const start = paint();
        assert.equal(attributes.has('data-painted'), true);
        cloud.control(true);
        cloud.rotate(.24, .11);
        const held = paint();
        assert.notEqual(held, start);
        cloud.rotate(.17, -.12);
        const moved = paint();
        assert.notEqual(moved, held);
        cloud.control(false);
        cloud.wake();
        assert.equal(paint(), moved, 'letting go must not jump to a different position');
        cloud.highlight(2);
        cloud.locate();
        paint(false, playing ? 700 : 0);
        assert.equal(pin.hidden, false);
        assert.match(pin.style.transform, /^translate\(450\.00px,230\.00px\)/);
        const center = pin.style.transform;
        cloud.control(true);
        cloud.rotate(.1, .04);
        paint(false, 750);
        assert.notEqual(pin.style.transform, center, 'selection follows the projected particle while held');
        cloud.highlight(-1);
        paint(false, 800);
        assert.equal(pin.hidden, true);
      } finally { cloud.dispose(); }
      assert.equal(attributes.has('data-painted'), false);
    }
  } finally {
    for (const [key, value] of originals) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('全库软件绘制不抽点，首、中、尾记录随镜头重投影且最后一条可以高亮', () => {
  const image = { width: 100, height: 100, data: new Uint8ClampedArray(40_000) };
  const canvas = { width: 0, height: 0, getContext: () => ({
    createImageData: () => image, putImageData: (value: ImageData) => assert.equal(value, image),
  }) } as unknown as HTMLCanvasElement;
  const size = 240_003;
  const positions = new Float32Array(3 * size);
  const colors = new Uint8Array(3 * size);
  for (let i = 0; i < size; i++) positions[i * 3 + 2] = 4; // occluded by the near plane
  const ids = [0, size >> 1, size - 1];
  ids.forEach((id, channel) => {
    positions.set([(channel - 1) * .44, 0, 0], id * 3);
    colors[id * 3 + channel] = 255;
  });
  const camera = new PerspectiveCamera(48, 1, .1, 30);
  camera.position.z = 3.1;
  const group = new Object3D();
  const painter = createCanvasPointPainter(canvas, positions, colors, 0);
  const pixel = (column: number, channel = 3) => image.data[(50 * 100 + column) * 4 + channel];
  painter.resize(100, 100, 1);
  painter.paint(camera, group, 0, -1);
  [34, 50, 66].forEach((x, c) => assert.equal(pixel(x, c), 255));
  const focus = { x: .5, y: .5, zoom: 2 };
  painter.paint(camera, group, 1, -1, focus);
  [27, 50, 73].forEach((x, c) => assert.equal(pixel(x, c), 255));
  assert.equal(pixel(66), 0);
  assert.equal(pixel(76), 0);
  painter.paint(camera, group, 1, size - 1, focus);
  assert.ok(pixel(76) > 0);
  assert.deepEqual([0, 1, 2].map(channel => pixel(73, channel)), [255, 245, 219]);
});
