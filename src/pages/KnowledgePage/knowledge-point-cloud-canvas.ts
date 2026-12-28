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
  // Phase addresses, never coordinates. Tabulate the two periodic light
  // curves once per frame, then reuse them at every projected point.
  const phases = new Uint8Array(total * 2);
  const radial = new Float32Array(256);
  const sparkle = new Float32Array(256);
  const steps = 128 / Math.PI;
  const dense = !pointExtent && total > 240_000;

  for (let i = 0; i < total; i++) {
    const offset = i * 3;
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    const radiusPhase = 2 * Math.atan2(y, x) - 7.1 * Math.sqrt(Math.hypot(x, y, z)) + z * 2;
    const sparklePhase = x * 87 + y * 151 + z * 59;
    phases[i * 2] = Math.round(radiusPhase * steps);
    phases[i * 2 + 1] = Math.round(sparklePhase * steps);
  }

  // At archive scale every point still receives the exact screen and
  // lens transform. One pixel per sample avoids reblending the same
  // neighbours hundreds of times in the core. Draw the selected halo last.
  function denseFrame(image: ImageData, m: number[], near: number, far: number, brightness: number,
    cx: number, cy: number, zoom: number, selected: number) {
    const { width, height, data } = image;
    const w = width * .5, h = height * .5;
    const radius2 = radius * radius;
    const lens = zoom > 1;
    const edge = .39 + Math.min(.46, .085 * (zoom - 1));
    const strength = Math.min(1, zoom - 1);
    const inv = lens ? 1 / (zoom - 1) : 0;
    const [xx, yx, , zx, xy, yy, , zy, xz, yz, , zz, x0, y0, , z0] = m;
    for (let i = 0; i < total; i++) {
      if (selected === i) continue;
      const p = 3 * i, x = positions[p], y = positions[p + 1], z = positions[p + 2];
      const depth = zx * x + zy * y + zz * z + z0;
      if (depth < near || depth > far) continue;
      const scale = 1 / depth;
      let sx = w * (1 + (xx * x + xy * y + xz * z + x0) * scale);
      let sy = h * (1 - (yx * x + yy * y + yz * z + y0) * scale);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const wave = radial[phases[i * 2]];
      let light = (.31 + .47 * wave + .32 * sparkle[phases[i * 2 + 1]]) * brightness * Math.min(1.55, 3.1 * scale);
      if (lens) {
        const dx = sx - cx, dy = sy - cy, d2 = dx * dx + dy * dy;
        if (d2 < radius2) {
          const k = lensScale(d2, radius, zoom);
          sx = cx + dx * k;
          sy = cy + dy * k;
          if (sx < 0 || sy < 0) continue;
          const inward = (k - 1) * inv;
          const rim = Math.max(0, 1 - Math.abs(1 - inward - edge) * 11) * strength;
          light += .54 * inward * strength + .47 * rim * rim * (.45 + .55 * wave);
        }
      }
      const px = (sx + .5) | 0, py = (sy + .5) | 0;
      if (px >= width || py >= height) continue;
      const cell = (py * width + px) * 4;
      const alpha = Math.min(241, (light + .08) * 312);
      if (data[cell + 3] < alpha) {
        data[cell] = tints[p];
        data[cell + 1] = tints[p + 1];
        data[cell + 2] = tints[p + 2];
        data[cell + 3] = alpha;
      }
    }
  }

  return {
    resize(width: number, height: number, ratio: number) {
      radius = ratio * focusRadius(width, height);
      const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
      if (pixels?.width === w && pixels.height === h) return;
      canvas.width = w;
      canvas.height = h;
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
      // Screen-space radius after magnification. Match the shader without
      // another square root per point or a separate overlay canvas.
      const edge = .39 + Math.min(.46, .085 * (zoom - 1));
      const inverseSpan = zoom > 1 ? 1 / (zoom - 1) : 0;
      const strength = Math.min(1, zoom - 1);
      const brightness = Math.min(1.4, Math.max(.77, Math.sqrt(width * height / (3 * total))));
      data.fill(0);
      for (let phase = 0; phase < 256; phase++) {
        const angle = phase / steps;
        radial[phase] = (.5 + .5 * Math.cos(angle - time * 1.48)) ** 7;
        sparkle[phase] = (.5 + .5 * Math.sin(angle + time * 1.3)) ** 14;
      }
      if (dense) denseFrame(pixels, m, camera.near, camera.far, brightness, cx, cy, zoom, selected);
      const first = dense ? Math.max(0, selected) : 0;
      const stop = dense ? Math.min(total, selected + 1) : total;
      for (let i = first; i < stop; i++) {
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
        const inward = (scale - 1) * inverseSpan;
        const detail = inward * strength;
        const rim = scale > 1 ? Math.max(0, 1 - Math.abs(1 - inward - edge) * 11) * strength : 0;
        const selectedPoint = i === selected;
        const wave = radial[phases[i * 2]];
        const glint = sparkle[phases[i * 2 + 1]];
        const sweep = rim * rim * (.45 + .55 * wave);
        const light = Math.min(.98, (.31 + .47 * wave + .32 * glint) * brightness *
          Math.min(1.55, 3.1 / depth) + .54 * detail + .47 * sweep);
        // A single write for ordinary samples keeps the fallback responsive
        // on a CPU. Small highlights only surround existing bright points.
        if (!selectedPoint && !pointExtent && detail < .18 && light < .87) {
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
        const red = selectedPoint ? 255 : Math.min(255, tints[offset] + sweep * 97);
        const green = selectedPoint ? 245 : Math.min(255, tints[offset + 1] + sweep * 54);
        const blue = selectedPoint ? 219 : Math.min(255, tints[offset + 2] + sweep * 26);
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
