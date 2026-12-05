import { Matrix4, type Object3D, type PerspectiveCamera } from 'three';

export function createCanvasPointPainter(canvas: HTMLCanvasElement, positions: Float32Array, tints: Float32Array, pointExtent: 0 | 1 = 1) {
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) throw new Error('Canvas 2D is unavailable');

  let pixels: ImageData | undefined;
  const projection = new Matrix4();
  const total = positions.length / 3;
  const phases = new Float32Array(total * 4);

  for (let i = 0; i < total; i++) {
    const offset = i * 3;
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    const radiusPhase = Math.hypot(x, y, z) * 12;
    const sparklePhase = x * 43 + y * 69 + z * 31;
    const phaseOffset = i * 4;
    phases[phaseOffset] = Math.cos(radiusPhase);
    phases[phaseOffset + 1] = Math.sin(radiusPhase);
    phases[phaseOffset + 2] = Math.sin(sparklePhase);
    phases[phaseOffset + 3] = Math.cos(sparklePhase);
  }

  return {
    resize(width: number, height: number, ratio: number) {
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      pixels = context.createImageData(canvas.width, canvas.height);
    },
    paint(camera: PerspectiveCamera, points: Object3D, time: number, selected: number) {
      if (!pixels) return;
      camera.updateMatrixWorld();
      points.updateMatrixWorld();
      const m = projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(points.matrixWorld).elements;
      const { width, height, data } = pixels;
      data.fill(0);
      const waveCos = Math.cos(time * 2.4), waveSin = Math.sin(time * 2.4);
      const glintCos = Math.cos(time), glintSin = Math.sin(time);
      for (let i = 0; i < total; i++) {
        const offset = i * 3;
        const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
        const depth = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (depth < camera.near || depth > camera.far) continue;
        const px = Math.round((1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / depth) * width / 2);
        const py = Math.round((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth) * height / 2);
        const selectedPoint = i === selected;
        const phaseOffset = i * 4;
        // Only time changes per frame. The phase offsets belong to the points.
        const waveBase = .5 + .5 * (phases[phaseOffset] * waveCos + phases[phaseOffset + 1] * waveSin);
        const glintBase = .5 + .5 * (phases[phaseOffset + 2] * glintCos + phases[phaseOffset + 3] * glintSin);
        const waveCube = waveBase * waveBase * waveBase;
        const glintFourth = glintBase * glintBase * glintBase * glintBase;
        const wave = waveCube * waveCube * waveCube * waveCube;
        const glint = glintFourth * glintFourth * glintBase * glintBase;
        const light = .18 + .45 * wave + .22 * glint;
        const extent = selectedPoint ? 4 : pointExtent;
        const radiusSquared = selectedPoint ? 16 : 1;
        const red = selectedPoint ? 255 : tints[offset] * 255;
        const green = selectedPoint ? 245 : tints[offset + 1] * 255;
        const blue = selectedPoint ? 219 : tints[offset + 2] * 255;
        for (let dy = -extent; dy <= extent; dy++) {
          const row = py + dy;
          if (row < 0 || row >= height) continue;
          for (let dx = -extent; dx <= extent; dx++) {
            const column = px + dx;
            if (column < 0 || column >= width) continue;
            const distance = (dx * dx + dy * dy) / radiusSquared;
            if (distance > 1) continue;
            const cell = (row * width + column) * 4;
            const alpha = (1 - distance * .85) * (selectedPoint ? .9 : light);
            const before = data[cell + 3] / 255;
            const opacity = before + alpha * (1 - before);
            data[cell] = (data[cell] * before + red * alpha) / opacity;
            data[cell + 1] = (data[cell + 1] * before + green * alpha) / opacity;
            data[cell + 2] = (data[cell + 2] * before + blue * alpha) / opacity;
            data[cell + 3] = opacity * 255;
          }
        }
      }
      context.putImageData(pixels, 0, 0);
    },
  };
}
