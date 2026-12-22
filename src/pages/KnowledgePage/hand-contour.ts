import type { HandSample, XY } from './hand-focus';

const bins = 128;
const binAngle = 2 * Math.PI / bins;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Silhouette tracking for a single hand against a stationary background.
 * Keep the working set bounded and reuse the scratch arrays on every frame.
 * No skin-colour classification. The caller owns (and discards) camera frames. */
export function createContourTracker(width: number, height: number) {
  const area = width * height;
  const small = Math.min(width, height);
  const background = new Uint8ClampedArray(area * 4);
  const difference = new Uint8Array(area);
  const mask = new Uint8Array(area);
  const queue = new Uint32Array(area);
  const labels = new Uint32Array(area);
  const distance = new Uint16Array(area);
  const rays = new Float32Array(bins);
  const profile = new Float32Array(bins);
  const peaks = new Uint32Array(bins);
  const shifts = new Uint16Array(511);
  let samples = 0;
  let previous: XY | undefined;
  let misses = 0;

  function calibrate(rgba: Uint8ClampedArray) {
    if (!samples) background.set(rgba);
    else for (let i = 0; i < rgba.length; i++) background[i] += (rgba[i] - background[i]) / (samples + 1);
    samples++;
  }
  function segment(rgba: Uint8ClampedArray) {
    // Compensate camera exposure changes using the median signed luma
    // difference. A hand should occupy only a minority of the frame.
    shifts.fill(0);
    let count = 0;
    for (let p = 0; p < area; p += 13) {
      const j = p * 4;
      shifts[255 + rgba[j + 1] - background[j + 1]]++;
      count++;
    }
    let median = 0;
    for (let votes = 0; median < 510; median++) {
      votes += shifts[median];
      if (votes * 2 >= count) break;
    }
    const offset = median - 255;
    if (Math.abs(offset) > 48) return false;
    let active = 0;
    for (let p = 0; p < area; p++) {
      const j = p * 4;
      const r = rgba[j] - background[j] - offset;
      const g = rgba[j + 1] - background[j + 1] - offset;
      const b = rgba[j + 2] - background[j + 2] - offset;
      difference[p] = r * r + g * g + b * b > 2150 ? 1 : 0;
      active += difference[p];
    }
    if (active < area * .009 || active > area * .47) return false;
    // One-pixel rim of zeros makes all four-neighbour reads below safe.
    mask.fill(0);
    for (let y = 1; y < height - 1; y++) {
      for (let p = y * width + 1; p < (y + 1) * width - 1; p++) {
        const a = p - width, b = p + width;
        mask[p] = difference[p - 1] + difference[p] + difference[p + 1] +
          difference[a - 1] + difference[a] + difference[a + 1] +
          difference[b - 1] + difference[b] + difference[b + 1] >= 5 ? 1 : 0;
      }
    }
    return true;
  }

  function detect(): HandSample | undefined {
    labels.fill(0);
    distance.fill(0);
    // Two-pass 3/4 chamfer distance for the largest inscribed palm disk.
    for (let p = width; p < area - width; p++) {
      if (mask[p]) distance[p] = Math.min(distance[p - 1] + 3, distance[p - width] + 3,
        distance[p - width - 1] + 4, distance[p - width + 1] + 4);
    }
    for (let p = area - width - 1; p >= width; p--) {
      if (mask[p]) distance[p] = Math.min(distance[p], distance[p + 1] + 3, distance[p + width] + 3,
        distance[p + width - 1] + 4, distance[p + width + 1] + 4);
    }
    let best = 0, center = 0, strength = 0, coverage = 0;
    for (let root = width; root < area - width; root++) {
      if (!mask[root] || labels[root]) continue;
      let end = 1;
      let deepest = root;
      queue[0] = root;
      labels[root] = root;
      for (let k = 0; k < end; k++) {
        const p = queue[k];
        if (distance[p] > distance[deepest]) deepest = p;
        for (let j = 0; j < 4; j++) {
          const q = p + (j < 2 ? (j ? 1 : -1) : (j === 2 ? -width : width));
          if (mask[q] && !labels[q]) {
            labels[q] = root;
            queue[end++] = q;
          }
        }
      }
      const radius = distance[deepest] / 3;
      if (end < area * .01 || radius < small * .046 || radius > small * .196 ||
          end < 3 * radius * radius || end > 18 * radius * radius) continue;
      const x = deepest % width, y = Math.floor(deepest / width);
      if (x < radius + 1 || x >= width - radius - 1 || y < radius + 1 || y >= height - radius - 1) continue;
      const near = previous ? Math.hypot(x / width - previous.x, y / height - previous.y) : 0;
      const score = radius / (1 + 3 * near);
      if (score > strength) {
        center = deepest; best = root; strength = score; coverage = end;
      }
    }
    if (!best) return;
    // Average neighbouring maxima to avoid flicker on a flat palm ridge.
    const radius = distance[center] / 3;
    const cx = center % width, cy = Math.floor(center / width);
    const reach = Math.floor(radius * .65);
    let px = 0, py = 0, weight = 0;
    for (let y = cy - reach; y <= cy + reach; y++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        const w = Math.max(0, distance[y * width + x] - distance[center] * .74);
        px += x * w; py += y * w; weight += w;
      }
    }
    px /= weight;
    py /= weight;
    const palm = { x: px / width, y: py / height };
    rays.fill(0);
    let wristX = 0, wristY = 0, edge = 0;
    for (let i = width; i < area - width; i++) {
      if (labels[i] !== best || distance[i] > 4) continue;
      const x = i % width, y = Math.floor(i / width);
      const dx = x - px, dy = y - py;
      const d = dx * dx + dy * dy;
      const k = (Math.round(Math.atan2(dy, dx) / binAngle) + bins) % bins;
      if (d > rays[k]) { rays[k] = d; peaks[k] = i; }
      if (x <= 1 || x >= width - 2 || y <= 1 || y >= height - 2) {
        wristX += dx; wristY += dy; edge++;
      }
    }
    // A wrist crossing a frame edge is never a fingertip. Disconnected
    // fingers are not extrapolated, nor is a clipped tip promoted.
    const wristLength = Math.hypot(wristX, wristY);
    for (let i = 0; i < bins; i++) {
      const left = rays[(i + bins - 1) % bins], right = rays[(i + 1) % bins];
      profile[i] = Math.sqrt((left + 2 * rays[i] + right) / 4) / radius;
    }
    const tips: { x: number; y: number; angle: number; length: number }[] = [];
    for (let k = 0; k < bins; k++) {
      const value = profile[k];
      if (value < 1.49 || value > 3.65 || value < profile[(k + bins - 1) % bins] ||
          value <= profile[(k + 1) % bins]) continue;
      let low = value, high = value, pk = k;
      for (let j = 1; j <= 7; j++) {
        const a = (k + bins - j) % bins, b = (k + j) % bins;
        low = Math.min(low, profile[a]); high = Math.min(high, profile[b]);
        if (j <= 2) pk = rays[a] > rays[pk] ? a : rays[b] > rays[pk] ? b : pk;
      }
      if (value - Math.max(low, high) < .28) continue;
      const raw = peaks[pk];
      const x = raw % width, y = Math.floor(raw / width);
      if (x <= 2 || x >= width - 3 || y <= 2 || y >= height - 3) continue;
      const length = Math.sqrt(rays[pk]);
      if (edge > radius * .5 && wristLength > 0 &&
          ((x - px) * wristX + (y - py) * wristY) / (wristLength * length) > .72) continue;
      const angle = Math.atan2(y - py, x - px);
      if (tips.some(t => Math.cos(t.angle - angle) > .976)) continue;
      tips.push({ x, y, angle, length: length / radius });
    }
    if (tips.length > 5 || edge > 5 * radius) return;
    // A single extreme pixel slides from side to side on a rounded tip.
    // Estimate the centre of the distal cap, then project it to the contour.
    for (const tip of tips) {
      const ux = Math.cos(tip.angle), uy = Math.sin(tip.angle);
      const size = Math.ceil(radius * .42);
      let sx = 0, sy = 0, mass = 0;
      for (let y = Math.max(1, tip.y - size); y <= Math.min(height - 2, tip.y + size); y++) {
        for (let x = Math.max(1, tip.x - size); x <= Math.min(width - 2, tip.x + size); x++) {
          if (labels[y * width + x] !== best) continue;
          const ax = x - tip.x, ay = y - tip.y;
          const along = ax * ux + ay * uy;
          const across = Math.abs(ay * ux - ax * uy);
          const w = Math.max(0, 1 + along / (.34 * radius)) * clamp(4 - 10 * across / radius);
          sx += w * x; sy += w * y; mass += w;
        }
      }
      if (mass) {
        tip.x = sx / mass + ux * radius * .135;
        tip.y = sy / mass + uy * radius * .135;
        tip.length = Math.hypot(tip.x - px, tip.y - py) / radius;
      }
    }
    tips.sort((a, b) => b.length - a.length);
    const lead = tips[0];
    let span = 0;
    for (const a of tips) for (const b of tips) {
      span = Math.max(span, Math.hypot(a.x - b.x, a.y - b.y) / radius);
    }
    // Spread is geometric and continuous. Counting alone would turn a
    // temporarily occluded finger into a large zoom step.
    const openness = clamp((span - .45) / 3.35);
    const tip = lead && { x: lead.x / width, y: lead.y / height };
    const fill = coverage / (radius * radius);
    if (!lead && (fill < 3.4 || fill > 10)) return;
    previous = palm;
    misses = 0;
    return { palm, tip, fingers: tips.length, openness, quality: clamp(1 - Math.max(0, fill - 10) * .07) };
  }
  function read(frame: Uint8ClampedArray): HandSample | undefined {
    if (!samples || frame.length !== background.length) return;
    const result = segment(frame) ? detect() : undefined;
    if (!result && ++misses > 5) previous = undefined;
    return result;
  }
  function reset() {
    samples = misses = 0;
    previous = undefined;
    background.fill(0);
  }
  return { calibrate, read, reset };
}
