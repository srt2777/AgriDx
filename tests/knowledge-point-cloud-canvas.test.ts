import assert from 'node:assert/strict';
import test from 'node:test';
import { Object3D, PerspectiveCamera } from 'three';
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
