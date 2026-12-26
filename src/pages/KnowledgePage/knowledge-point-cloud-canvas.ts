import { Matrix4, type Object3D, type PerspectiveCamera } from 'three';
import { focusRadius, lensScale } from './cloud-lens';
import type { Focus } from './hand-focus';

export function createCanvasPointPainter(canvas: HTMLCanvasElement, positions: Float32Array, tints: Uint8Array, pointExtent: 0 | 1 = 1) {
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) throw new Error('Canvas 2D is unavailable');

  let radius = 1;
  let pixels: ImageData | undefined;
  const projection = new Matrix4();
  const total = positions.length / 3;
  const phases = new Float32Array(total * 4);

  for (let i = 0; i < total; i++) {
    const offset = i * 3;
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    const radiusPhase = 2 * Math.atan2(z, x) + Math.hypot(x, y, z) * 2.1 + y * 1.4;
    const sparklePhase = x * 87 + y * 151 + z * 59;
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
      radius = ratio * focusRadius(width, height);
      pixels = context.createImageData(canvas.width, canvas.height);
    },
    paint(camera: PerspectiveCamera, points: Object3D, time: number, selected: number, focus?: Focus) {
      if (!pixels) return;
      camera.updateMatrixWorld();
      points.updateMatrixWorld();
      const m = projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(points.matrixWorld).elements;
      const { width, height, data } = pixels;
      const cx = width * (focus?.x ?? .5), cy = height * (focus?.y ?? .5);
      const zoom = focus?.zoom ?? 1;
      const brightness = Math.min(1.4, Math.max(.77, Math.sqrt(width * height / (3 * total))));
      data.fill(0);
      const waveCos = Math.cos(time * 1.48), waveSin = Math.sin(time * 1.48);
      const glintCos = Math.cos(time * 1.3), glintSin = Math.sin(time * 1.3);
      for (let i = 0; i < total; i++) {
        const offset = i * 3;
        const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
        const depth = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (depth < camera.near || depth > camera.far) continue;
        const sx = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / depth) * width / 2;
        const sy = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth) * height / 2;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const dx = sx - cx, dy = sy - cy;
        const scale = zoom > 1 ? lensScale(dx * dx + dy * dy, radius, zoom) : 1;
        const px = Math.round(cx + dx * scale), py = Math.round(cy + dy * scale);
        const detail = (scale - 1) / Math.max(1, zoom - 1);
        const selectedPoint = i === selected;
        const phaseOffset = i * 4;
        // Only time changes per frame. The phase offsets belong to the points.
        const waveBase = .5 + .5 * (phases[phaseOffset] * waveCos + phases[phaseOffset + 1] * waveSin);
        const glintBase = .5 + .5 * (phases[phaseOffset + 2] * glintCos + phases[phaseOffset + 3] * glintSin);
        const waveCube = waveBase * waveBase * waveBase;
        const glintFourth = glintBase * glintBase * glintBase * glintBase;
        const wave = waveCube * waveCube * waveBase;
        const glint = glintFourth * glintFourth * glintFourth * glintBase * glintBase;
        const light = Math.min(.98, (.31 + .47 * wave + .32 * glint) * brightness *
          Math.min(1.55, 3.1 / depth) + .54 * detail);
        // A single write for ordinary samples keeps the fallback responsive
        // on a CPU. Small highlights only surround existing bright points.
        if (!selectedPoint && !pointExtent && detail < .18 && (total > 240_000 || light < .87)) {
          if (px >= 0 && px < width && py >= 0 && py < height) {
            const cell = (py * width + px) * 4;
            const opacity = Math.min(241, (light + .08) * 312);
            if (data[cell + 3] < opacity) {
              data[cell] = tints[offset];
              data[cell + 1] = tints[offset + 1];
              data[cell + 2] = tints[offset + 2];
              data[cell + 3] = opacity;
            }
          }
          continue;
        }
        const extent = selectedPoint ? 5 : detail > .59 ? 2 : 1;
        // Ease the halo in continuously, even for a large lens.
        const radiusSquared = selectedPoint ? 25 : 1 + Math.max(0, detail - .59) * 8;
        const halo = pointExtent || selectedPoint ? 1 : Math.min(1, Math.max(0, (detail - .18) * 2.4, (light - .87) * 7));
        const red = selectedPoint ? 255 : tints[offset];
        const green = selectedPoint ? 245 : tints[offset + 1];
        const blue = selectedPoint ? 219 : tints[offset + 2];
        for (let dy = -extent; dy <= extent; dy++) {
          const row = py + dy;
          if (row < 0 || row >= height) continue;
          for (let dx = -extent; dx <= extent; dx++) {
            const column = px + dx;
            if (column < 0 || column >= width) continue;
            const distance = (dx * dx + dy * dy) / radiusSquared;
            if (distance > 1) continue;
            const cell = (row * width + column) * 4;
            const alpha = (1 - distance * .85) * (selectedPoint ? 1 : light) * (distance ? halo : 1);
            if (alpha === 0) continue;
            const before = data[cell + 3] / 255;
            const opacity = before + alpha * (1 - before);
            data[cell] = (data[cell] * before * (1 - alpha) + red * alpha) / opacity;
            data[cell + 1] = (data[cell + 1] * before * (1 - alpha) + green * alpha) / opacity;
            data[cell + 2] = (data[cell + 2] * before * (1 - alpha) + blue * alpha) / opacity;
            data[cell + 3] = opacity * 255;
          }
        }
      }
      context.putImageData(pixels, 0, 0);
    },
  };
}
