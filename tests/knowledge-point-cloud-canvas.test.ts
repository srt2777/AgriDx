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
  const canvas = { width: 0, height: 0, getContext: () => context,
    getBoundingClientRect: () => ({ width: 900, height: 460 }) } as unknown as HTMLCanvasElement;
  const button = { dataset: { group: '1' }, hidden: true, style: { transform: '' } };
  const labels = { querySelectorAll: () => [button] } as unknown as HTMLElement;
  class Observer { observe() {} disconnect() {} }
  const browser = {
    devicePixelRatio: 1.25, ResizeObserver: Observer, IntersectionObserver: Observer,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: (callback: FrameRequestCallback) => { queued = callback; return ++frame; },
    cancelAnimationFrame: () => { queued = undefined; },
  };
  const originals = new Map(Object.keys(browser).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const paint = () => {
    const callback = queued;
    queued = undefined;
    assert.ok(callback);
    const initial = paints;
    callback(performance.now());
    assert.equal(paints, initial + 1);
    assert.equal(button.hidden, false);
    return button.style.transform;
  };
  try {
    Object.assign(globalThis, browser);
    const groups = ['约翰迪尔', '久保田'].map((label, i) => ({ label, ids: i ? ['K'] : ['A', 'B'], titles: [],
      uppercaseIds: true, collection: 'archive' as const }));
    for (const playing of [false, true]) {
      const cloud = createKnowledgePointCloud(canvas, groups, () => playing, 'canvas', undefined, labels);
      try {
        const start = paint();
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
      } finally { cloud.dispose(); }
    }
  } finally {
    for (const [key, value] of originals) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
