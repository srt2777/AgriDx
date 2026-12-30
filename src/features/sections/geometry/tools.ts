import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Point = [number, number, number];
export type Axis = 'x' | 'y' | 'z';
export type Bore = [number, number, number];
export type Angle = [number, number]; // start angle and angular span
export const tau = Math.PI * 2;
export const half = Math.PI / 2;

// Mapping of the cutter's local XY face into the model, normal to the spindle.
export function place(at: Point, axis: Axis, u: number, v: number, depth: number): Point {
  const [x, y, z] = at;
  if (axis === 'x') return [x + depth, y + v, z - u];
  if (axis === 'y') return [x + u, y + depth, z - v];
  return [x + u, y + v, z + depth];
}

export function polar(count: number, radius: number, phase = 0) {
  return Array.from({ length: count }, (_, i) => {
    const a = phase + tau * i / count;
    return { u: Math.cos(a) * radius, v: Math.sin(a) * radius, a, i };
  });
}

const finishes = {
  steel: [0xb8c2ce, .9, .25], turned: [0xe5e7e9, .94, .16], zinc: [0x939fab, .76, .36],
  iron: [0x45505a, .69, .46], alloy: [0xb0b9bd, .77, .42], black: [0x1b2127, .55, .4],
  rubber: [0x22272d, .02, .79], seal: [0x292c30, .1, .51], wire: [0x222933, .02, .42],
  brass: [0xe6af58, .75, .27], copper: [0xdb6e38, .75, .29], winding: [0xdb5d27, .55, .245],
  paint: [0x237345, .41, .255], green: [0x174d38, .38, .305], enamel: [0xeff0ed, .29, .29],
  charcoal: [0x323d48, .35, .305], edge: [0xf0a44e, .53, .29], cap: [0xefac27, .31, .31],
  red: [0xce3a31, .21, .35], blue: [0x338ac0, .24, .32], orange: [0xff671d, .19, .33],
  white: [0xe2e2d9, .11, .41], ink: [0x232629, .04, .56], pcb: [0x006344, .17, .34],
  trace: [0x299163, .48, .36], ceramic: [0xbda979, .1, .48], chip: [0x242528, .16, .73],
  paper: [0xe3c17c, .06, .78], lens: [0x143d51, .55, .106], glass: [0x90b9c5, .26, .09],
  cyan: [0x77d7fd, .19, .22], magnet: [0x5d7593, .68, .34], oil: [0xb57724, .08, .18],
} as const;
export type Finish = keyof typeof finishes;
export function paint(name: Finish) {
  const [color, metalness, roughness] = finishes[name];
  const glazing = name === 'glass';
  return new T.MeshStandardMaterial({
    name, color, metalness, roughness,
    transparent: glazing, depthWrite: !glazing, opacity: glazing ? .29 : 1,
    side: glazing ? T.DoubleSide : T.FrontSide,
  });
}

function align(geo: T.BufferGeometry, axis: Axis) {
  if (axis === 'x') geo.rotateY(half);
  if (axis === 'y') geo.rotateX(-half);
  return geo;
}

function drilled(shape: T.Shape, holes: Bore[], depth: number, edge: number) {
  for (const [x, y, r] of holes) {
    const path = new T.Path();
    path.absarc(x, y, r, 0, tau, true);
    shape.holes.push(path);
  }
  const result = new T.ExtrudeGeometry(shape, {
    depth: depth - edge * 2, curveSegments: 12, bevelEnabled: edge > 0,
    bevelThickness: edge, bevelSize: edge, bevelSegments: 1,
  });
  return result.translate(0, 0, -depth / 2 + edge);
}

export type Rotation = Point | Axis;
export type Profile = [number, number][];

// Surfaces of revolution. Keep the chamfers sharp, smooth only in the turning
// direction, and close the radial cut faces. Profiles run outwards at the left.
function turned(profile: Profile, segments: number, [start, sweep]: Angle) {
  const vertices: number[] = [], normals: number[] = [], indices: number[] = [];
  profile.forEach(([axial, r], n) => {
    const [end, s] = profile[(n + 1) % profile.length];
    const len = Math.hypot(end - axial, s - r);
    if (!len || (!r && !s)) return;
    const dr = (end - axial) / len, dz = (r - s) / len;
    for (let i = 0; i <= segments; i++) {
      const a = start + sweep * i / segments;
      const x = Math.cos(a), y = Math.sin(a), k = vertices.length / 3;
      vertices.push(x * r, y * r, axial, x * s, y * s, end);
      normals.push(x * dr, y * dr, dz, x * dr, y * dr, dz);
      if (i < segments) {
        if (r > 0) indices.push(k, k + 2, k + 1);
        if (s > 0) indices.push(k + 1, k + 2, k + 3);
      }
    }
  });
  return indexed(vertices, indices, normals);
}

function indexed(vertices: number[], indices: number[], normals?: number[]) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  if (normals) geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  else geometry.computeVertexNormals();
  return geometry;
}

function closeCuts(profile: Profile, [start, sweep]: Angle) {
  const vertices: number[] = [], indices: number[] = [];
  const faces = T.ShapeUtils.triangulateShape(profile.map(([z, r]) => new T.Vector2(r, z)), []);
  for (const a of [start, start + sweep]) {
    const offset = vertices.length / 3;
    for (const [z, r] of profile) vertices.push(r * Math.cos(a), r * Math.sin(a), z);
    for (const [x, y, z] of faces) {
      indices.push(offset + x, offset + (offset ? z : y), offset + (offset ? y : z));
    }
  }
  return indexed(vertices, indices);
}

// A narrow trapezoidal helical ridge. Negative depth cuts the profile into a
// bore. The root is slightly buried to prevent a visible gap under magnification.
// A single-start helical flank with a narrow crest. A section cuts each
// pass independently so there is no floating thread over a removed wall.
function helical(radius: number, length: number, pitch: number, height: number, arc?: Angle) {
  const vertices: number[] = [], indices: number[] = [];
  const profile = [[-.39, -.16], [-.105, 1], [.105, 1], [.39, -.16]];
  function run(from: number, to: number) {
    if (to - from < 1e-7) return;
    const count = Math.max(3, Math.ceil((to - from) / pitch * (arc ? 44 : 23)));
    const start = vertices.length / 3;
    for (let i = 0; i <= count; i++) {
      const d = from + (to - from) * i / count;
      const a = tau * d / pitch, c = Math.cos(a), s = Math.sin(a);
      for (const [along, h] of profile) {
        const r = radius + height * h;
        vertices.push(r * c, r * s, d + pitch * along);
      }
      for (let j = 0; j < 3 && i < count; j++) {
        const k = start + i * 4 + j;
        if (height > 0) indices.push(k, k + 4, k + 1, k + 1, k + 4, k + 5);
        else indices.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      }
    }
    const end = start + count * 4;
    const cap = [start, start + 1, start + 2, start, start + 2, start + 3,
      end, end + 2, end + 1, end, end + 3, end + 2];
    indices.push(...(height > 0 ? cap : cap.reverse()));
  }
  if (!arc) run(-length / 2, length / 2);
  else {
    const step = pitch / tau;
    const first = Math.floor(-length / (2 * pitch) - arc[0] / tau);
    for (let at = first * pitch + arc[0] * step; at < length / 2; at += pitch) {
      run(Math.max(at, -length / 2), Math.min(at + arc[1] * step, length / 2));
    }
  }
  return indexed(vertices, indices);
}

/** All dimensions are drawing units. A builder owns just one selectable part.
 * Batch rigid pieces by finish so even individual pins and traces stay cheap. */
export class Tools {
  readonly cut: boolean;
  private buckets = new Map<Finish, T.BufferGeometry[]>();

  constructor(cut: boolean) { this.cut = cut; }

  add(name: Finish, geo: T.BufferGeometry, center: Point, turn: Rotation = 'z') {
    if (typeof turn === 'string') align(geo, turn);
    else geo.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...turn)));
    geo.translate(...center);
    geo.deleteAttribute('uv');
    const bucket = this.buckets.get(name) ?? [];
    this.buckets.set(name, bucket);
    if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
    bucket.push(geo);
  }

  box(name: Finish, center: Point, size: Point, round = 0, rotation: Rotation = 'z') {
    this.add(name, round ? new RoundedBoxGeometry(...size, 1, round) : new T.BoxGeometry(...size), center, rotation);
  }

  plate(name: Finish, center: Point, [w, h, depth]: Point, round: number, holes: Bore[] = [], axis: Axis = 'z', bevel = 0) {
    const x = w / 2, y = h / 2, r = Math.min(x, y, round);
    const s = new T.Shape();
    s.moveTo(x - r, y);
    s.lineTo(-x + r, y);
    s.quadraticCurveTo(-x, y, -x, y - r);
    s.lineTo(-x, -y + r);
    s.quadraticCurveTo(-x, -y, -x + r, -y);
    s.lineTo(x - r, -y);
    s.quadraticCurveTo(x, -y, x, -y + r);
    s.lineTo(x, y - r);
    s.quadraticCurveTo(x, y, x - r, y);
    this.add(name, drilled(s, holes, depth, bevel), center, axis);
  }

  flange(name: Finish, center: Point, radius: number, depth: number, holes: Bore[], axis: Axis = 'z', bevel = 0, count = 72) {
    const s = new T.Shape();
    for (const { u, v, i } of polar(count, radius)) {
      if (i) s.lineTo(u, v);
      else s.moveTo(u, v);
    }
    s.closePath();
    this.add(name, drilled(s, holes, depth, bevel), center, axis);
  }

  arcPlate(name: Finish, center: Point, outer: number, inner: number, depth: number,
    holes: Bore[], axis: Axis, [start, sweep]: Angle) {
    const s = new T.Shape();
    const end = start + sweep;
    s.absarc(0, 0, outer, start, end, false);
    s.absarc(0, 0, inner, end, start, true);
    s.closePath();
    const geo = drilled(s, holes, depth, .006);
    this.add(name, geo, center, axis);
    for (const angle of [start, end]) {
      const r = (inner + outer) / 2;
      const point = place(center, axis, Math.cos(angle) * r, Math.sin(angle) * r, 0);
      const edge = new T.BoxGeometry(outer - inner, .015, depth - .012).rotateZ(angle);
      this.add('edge', edge, point, axis);
    }
  }

  lathe(name: Finish, center: Point, line: Profile, axis: Axis = 'z', count = 56, arc: Angle = [0, tau], face: Finish = 'edge') {
    const geometry = turned(line, count, arc);
    // Polygonal heads and sockets have planar flats. Interpolating the
    // spindle normals across them makes a hex bolt look like a cylinder.
    if (count <= 8) {
      const faceted = geometry.toNonIndexed();
      geometry.dispose();
      faceted.computeVertexNormals();
      this.add(name, faceted, center, axis);
    } else this.add(name, geometry, center, axis);
    if (arc[1] < tau) this.add(face, closeCuts(line, arc), center, axis);
  }

  ring(name: Finish, center: Point, r: number, bore: number, length: number,
    axis: Axis = 'z', bevel = 0, arc?: Angle, segments = 48) {
    const b = Math.min(length * .35, (r - bore) * .32, bevel);
    const z = length / 2;
    const body: Profile = b ? [[-z, r - b], [-z + b, r], [z - b, r], [z, r - b]] : [[-z, r], [z, r]];
    this.lathe(name, center, [[-z, bore], ...body, [z, bore]], axis, segments, arc);
  }

  rod(name: Finish, center: Point, r: number, length: number, axis: Axis = 'z', bevel = 0, sides = 32) {
    if (bevel > 0) this.ring(name, center, r, 0, length, axis, bevel, undefined, sides);
    else if (sides <= 8) this.ring(name, center, r, 0, length, axis, 0, undefined, sides);
    else this.add(name, new T.CylinderGeometry(r, r, length, sides).rotateX(half), center, axis);
  }

  thread(name: Finish, center: Point, radius: number, length: number, pitch: number, height: number, axis: Axis = 'z', arc?: Angle) {
    this.add(name, helical(radius, length, pitch, height, arc), center, axis);
  }

  band(name: Finish, center: Point, radius: number, section: number, axis: Axis = 'z', segments = 46) {
    this.add(name, new T.TorusGeometry(radius, section, 9, segments), center, axis);
  }

  ball(name: Finish, center: Point, radius: number, scale: Point = [1, 1, 1]) {
    this.add(name, new T.SphereGeometry(radius, 20, 14).scale(...scale), center);
  }

  bar(name: Finish, a: Point, b: Point, radius: number, sides = 16) {
    const start = new T.Vector3(...a);
    const end = new T.Vector3(...b);
    const length = start.distanceTo(end);
    if (length < 1e-6) return;
    const center = start.clone().lerp(end, .5);
    const rot = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize());
    const tube = new T.CylinderGeometry(radius, radius, length, sides).applyQuaternion(rot);
    this.add(name, tube, [center.x, center.y, center.z]);
  }

  hose(name: Finish, points: Point[], radius: number, divisions = points.length * 5, sides = 10, closed = false) {
    const curve = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)), closed);
    this.add(name, new T.TubeGeometry(curve, divisions, radius, sides, closed), [0, 0, 0]);
  }

  // A solid, swept blade with changing pitch. Each section follows an oval
  // around its chord, with more camber on the pressure side near the root.
  blade(name: Finish, angle: number, root: number, tip: number, z = 0) {
    const rows = 14, cols = 18;
    const vertices: number[] = [], indices: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const pitch = .587 - .303 * t;
      const a = angle + .247 * t * t;
      const width = (.107 + t * .192) * (j === rows ? .93 : 1);
      for (let i = 0; i < cols; i++) {
        const u = Math.cos(tau * i / cols);
        const v = Math.sin(tau * i / cols);
        const r = root + (tip - root) * t - t ** 4 * .046 * u * u;
        const c = width * u;
        const h = (.045 - .02 * t) * v + .047 * (1 - u * u);
        const s = c * Math.cos(pitch) - h * Math.sin(pitch);
        vertices.push(r * Math.cos(a) - s * Math.sin(a), r * Math.sin(a) + s * Math.cos(a),
          c * Math.sin(pitch) + h * Math.cos(pitch));
        if (j === rows) continue;
        const k = j * cols + i, next = j * cols + (i + 1) % cols;
        indices.push(k, next, k + cols, next, next + cols, k + cols);
      }
    }
    const end = rows * cols;
    for (let k = 1; k < cols - 1; k++) indices.push(0, k + 1, k, end, end + k, end + k + 1);
    this.add(name, indexed(vertices, indices), [0, 0, z]);
  }

  finish() {
    const group = new T.Group();
    for (const [name, bucket] of this.buckets) {
      const packed = bucket.length > 1 ? mergeGeometries(bucket, false) : bucket[0];
      if (bucket.length > 1) bucket.forEach(it => it.dispose());
      const mesh = new T.Mesh(packed, paint(name));
      mesh.name = name;
      mesh.castShadow = name !== 'glass';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
}
