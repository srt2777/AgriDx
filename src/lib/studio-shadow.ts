import * as T from 'three';

const resolution = 256;
const span = 5;
type Cloud = { xyz: Float32Array };

/** Separable running sums. The empty border is wider than the filter. */
function blur(source: Uint8Array, scratch: Uint8Array, radius: number) {
  const size = radius * 2 + 1;
  for (let pass = 0; pass < 2; pass++) {
    const input = pass ? scratch : source, output = pass ? source : scratch;
    const step = pass ? resolution : 1;
    for (let line = 0; line < resolution; line++) {
      let sum = 0, pos = line * (pass ? 1 : resolution);
      for (let i = 0; i < resolution; i++, pos += step) {
        sum += input[pos];
        if (i >= size) sum -= input[pos - size * step];
        if (i >= radius) output[pos - radius * step] = Math.round(sum / size);
      }
    }
  }
}

/** All gallery meshes are grounded at y=0 and uniformly fitted to 3 units.
 * Project once, directly from the inspection vertices. Three penumbras give
 * a crisp contact patch at a tyre and much softer shade beneath the cab.
 * The map is hidden for exploded or isolated parts. No per-frame blur.
 */
export function contactPixels(groups: readonly Cloud[]) {
  const pixels = new Uint8Array(resolution * resolution * 4);
  const field = new Uint8Array(resolution * resolution);
  const scratch = new Uint8Array(resolution * resolution);
  // Rasterise once. The lowest point on a ray drives all three layers.
  // A footprint covering another sample must not suppress its outer edge.
  const heights = new Float32Array(field.length).fill(Infinity);
  for (const { xyz } of groups) {
    for (let i = 0; i < xyz.length; i += 3) {
      const y = xyz[i + 1];
      if (y >= 1.1) continue;
      const x = Math.round(resolution * (.5 + (xyz[i] + .075 * y) / span));
      const z = Math.round(resolution * (.5 - (xyz[i + 2] - .13 * y) / span));
      const center = z * resolution + x;
      if (heights[center] > y) heights[center] = Math.max(0, y);
    }
  }
  for (const [height, radius, footprint, opacity] of [
    [.046, 1, 2, .78], [.247, 4, 3, .44], [1.1, 11, 6, .31],
  ]) {
    field.fill(0);
    scratch.fill(0);
    for (let center = 0; center < heights.length; center++) {
      const y = heights[center];
      if (y >= height) continue;
      const darkness = Math.round((1 - y / height) * 255);
      for (let r = -footprint; r <= footprint; r++) {
        const row = center + r * resolution;
        for (let j = row - footprint; j <= row + footprint; j++) {
          if (field[j] < darkness) field[j] = darkness;
        }
      }
    }
    blur(field, scratch, radius);
    blur(field, scratch, radius);
    for (let i = 0; i < field.length; i++) {
      const a = 4 * i + 3;
      pixels[a] += (255 - pixels[a]) * (Math.min(255, field[i] * 1.28) / 255) * opacity;
    }
  }
  return pixels;
}

export function studioShadow(groups: readonly Cloud[], radius?: number) {
  const map = new T.DataTexture(contactPixels(groups), resolution, resolution);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const material = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
  // A round turntable must not receive the tail of a neighbouring shadow.
  if (radius) {
    map.repeat.setScalar(2 * radius / span);
    map.offset.setScalar(.5 - radius / span);
  }
  const floor = new T.Mesh(radius ? new T.CircleGeometry(radius, 64) : new T.PlaneGeometry(span, span), material);
  floor.raycast = () => undefined;
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.001;
  floor.renderOrder = -1;
  return { floor, map };
}
