import * as THREE from 'three';
import { GROUND_WIDTH, GROUND_DEPTH } from './showroom-farm-meshes';

/** One repeating height/diffuse detail map for five metres of ground.
 * All octaves use wrapping indices, including the small embedded stones. */
export function soilRelief() {
  const n = 512;
  const shift = (x: number) => x & (n - 1);
  const values = new Float32Array(n * n);
  let state = 94513;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (const [cells, gain] of [[8, 26], [32, 22], [64, 23], [128, 29], [256, 38]]) {
    const noise = Float32Array.from({ length: cells * cells }, () => (random() * 2 - 1) * gain);
    const mask = cells - 1;
    for (let y = 0; y < n; y++) {
      const v = y * cells / n, j = Math.floor(v), fy = v - j;
      const row = j * cells, next = ((j + 1) & mask) * cells;
      for (let x = 0; x < n; x++) {
        const u = x * cells / n, i = Math.floor(u), fx = u - i, k = (i + 1) & mask;
        values[y * n + x] += (1 - fy) * ((1 - fx) * noise[row + i] + fx * noise[row + k])
          + fy * ((1 - fx) * noise[next + i] + fx * noise[next + k]);
      }
    }
  }
  for (let i = 0; i < 3900; i++) {
    const x = Math.floor(random() * n), y = Math.floor(random() * n);
    const r = .8 + random() ** 3 * 3.8, stretch = 1 + random() * .75, lean = random() - .5;
    const gain = 40 + random() * 75;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const d = ((dx + dy * lean) ** 2 + (dy * stretch) ** 2) / (r * r);
      if (d < 1) values[shift(y + dy) * n + shift(x + dx)] += (Math.sqrt(1 - d) - .35) * gain;
    }
  }
  const pixels = Uint8Array.from(values, v => Math.min(255, Math.max(0, v + 123 + (random() - .5) * 65)));
  const map = new THREE.DataTexture(pixels, n, n, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(GROUND_WIDTH / 5, GROUND_DEPTH / 5);
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Carry grain all the way to the tyres. The old tracks run along the
 * lane in world space so they stay put as the machine or camera turns. */
export const finishGround: THREE.MeshStandardMaterial['onBeforeCompile'] = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    float grain = texture2D(bumpMap, vBumpMapUv).r;
    vec2 metres = (vMapUv - vec2(.5)) * vec2(${GROUND_WIDTH}., ${GROUND_DEPTH}.);
    float rut = abs(metres.y + .045 * sin(metres.x * .63)) - .94 + (grain - .5) * .072;
    float track = 1. - smoothstep(.13, .235, abs(rut));
    float bend = abs(rut) * .8 + smoothstep(-.03, .03, rut) * .065;
    float tread = 1. - smoothstep(.055, .22, abs(fract((metres.x + bend) * 4.8) - .5));
    float soil = mix(.39, 1.61, grain) * (1. + track * (.09 - .35 * tread));
    diffuseColor.rgb *= max(vec3(.15), vec3(soil));
  `);
};
