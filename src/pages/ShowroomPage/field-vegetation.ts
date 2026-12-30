import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { terrainHeight } from './showroom-data';

function generator(seed: number) {
  return () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  };
}

/** Carve out the gaps between sprays. The alpha test keeps nearer foliage
 * in the depth buffer without having to sort thousands of overlapping leaves. */
export function twigTexture() {
  const random = generator(3377);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, radius = 42 + random() * 67;
    const x = Math.sin(a) * radius, z = Math.cos(a) * radius;
    ctx.strokeStyle = '#6d623d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(128, 127);
    ctx.quadraticCurveTo(126 + .52 * x, 114 + .4 * z, 128 + x, 128 + z);
    ctx.stroke();
    for (let j = 0; j < 30; j++) {
      const t = random();
      const c = Math.floor(140 + 49 * t + random() * 66);
      ctx.fillStyle = 'rgb(' + c + ',' + c + ',' + Math.round(c * .88) + ')';
      ctx.beginPath();
      ctx.ellipse(128 + t * x + random() * 35 - 17, 120 + t * z + random() * 35 - 17,
        4 + 8 * random(), 2 + 4 * random(), Math.PI * random(), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

/** A tapered trunk, diverging boughs and a crown of small, independently
 * oriented sprays. Two draw calls cover the whole windbreak. */
export function windbreak() {
  const random = generator(2777);
  const trunk: T.BufferGeometry[] = [];
  const crown: T.BufferGeometry[] = [];
  const up = new T.Vector3(0, 1, 0);
  const fork = (start: T.Vector3, end: T.Vector3, bottom: number, top: number) => {
    const direction = end.clone().sub(start);
    const geometry = new T.CylinderGeometry(top, bottom, direction.length(), 6, 1, true);
    geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, direction.normalize()));
    const midpoint = start.clone().lerp(end, .5);
    geometry.translate(midpoint.x, midpoint.y, midpoint.z);
    trunk.push(geometry);
  };
  fork(new T.Vector3(0, -.3, 0), new T.Vector3(.038, 3.8, -.02), .154, .034);
  for (let i = 0; i < 14; i++) {
    const height = 2.15 + .175 * i;
    const angle = i * 2.399;
    const r = Math.sqrt(1 - ((height - 2.85) / 2.25) ** 2) * (1.55 - random() * .64);
    const tip = new T.Vector3(Math.sin(angle) * r, height, Math.cos(angle) * r);
    const source = new T.Vector3(0, Math.min(3.6, height - .8 - random() * .75), 0);
    fork(source, tip, .06, .018);
    for (let j = 0; j < 9; j++) {
      const size = 1.35 + random() * .95;
      const x = tip.x + random() * 1.35 - .675;
      const y = tip.y + random() * 1.38 - .54;
      const z = tip.z + random() * 1.35 - .675;
      const tuft = new T.PlaneGeometry(size, size * .93)
        .rotateZ(random() * Math.PI).rotateX(-1.45 + random() * 2).rotateY(random() * 6.28).translate(x, y, z);
      // Weight the light reaching the lower and inward-facing sprays.
      const colour = new T.Color('#b7ce7d').multiplyScalar(.25 + .65 * (y / 5) + random() * .23);
      const tints = new Float32Array(12);
      for (let k = 0; k < 4; k++) colour.toArray(tints, k * 3);
      tuft.setAttribute('color', new T.BufferAttribute(tints, 3));
      crown.push(tuft);
    }
  }
  const bark = mergeGeometries(trunk);
  const leaves = mergeGeometries(crown);
  [...trunk, ...crown].forEach(mesh => mesh.dispose());
  const trees = Array.from({ length: 69 }, (_, i) => {
    const angle = (i + random() * .79) * 2 * Math.PI / 69;
    const radius = 44 + random() * 12;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius * .76;
    const width = .74 + random() * .8;
    const matrix = new T.Matrix4().compose(new T.Vector3(x, terrainHeight(x, z), z),
      new T.Quaternion().setFromAxisAngle(up, random() * 6.28), new T.Vector3(width, .77 + random() * 1.18, width));
    const color = new T.Color(['#779962', '#699962', '#919c59', '#65966f', '#989e65'][i % 5]);
    return { matrix, color };
  });
  return { bark, leaves, trees };
}

/** Two uneven ridgelines skirt the ground plane, with a low apron below it
 * to hide its outer edge from shallow ground-level camera angles. */
export function ridges() {
  const count = 256, bands = 16;
  const geometry = new T.PlaneGeometry(1, 1, count, bands);
  const pos = geometry.attributes.position;
  const tint = new Float32Array(pos.count * 3);
  const forest = new T.Color('#495f55'), field = new T.Color('#799349');
  const random = generator(3009);
  for (let j = 0; j <= bands; j++) {
    const t = j / bands;
    for (let i = 0; i <= count; i++) {
      const a = -i * 2 * Math.PI / count, k = j * (count + 1) + i;
      const r = 47 + 100 * t;
      const roll = 5 + Math.sin(5 * a + t * 7) * 2.4 + 1.8 * Math.cos(9 * a + t * 2) + .6 * Math.sin(28 * a);
      const rise = -1 + (1 + .54 * Math.sin(t * 11 - 2.6)) * roll * t * 1.97;
      const y = rise + t * .36 * Math.sin(61 * a);
      pos.setXYZ(k, r * Math.cos(a), y, r * Math.sin(a));
      field.clone().lerp(forest, Math.min(1, t * 2.5)).multiplyScalar(.65 + random() * .36).toArray(tint, k * 3);
    }
  }
  geometry.setAttribute('color', new T.BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}
