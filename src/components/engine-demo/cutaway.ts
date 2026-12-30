import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { crankRadius, cylinderPose, rodLength, throws } from './kinematics';

const TAU = 2 * Math.PI;
const steel = 0xb9c6d0, cast = 0x56626d, bronze = 0xd29d58, bright = 0xebeff1, dark = 0x303c46;
type Piece = [T.BufferGeometry, number];

/** Merge the fixtures on each rigid part once, then animate only their pivots. */
function forge(pieces: Piece[]) {
  const shapes = pieces.map(([geometry, tint]) => {
    const rgb = new T.Color(tint);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) rgb.toArray(colors, i * 3);
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    return geometry.index ? geometry.toNonIndexed() : geometry;
  });
  return mergeGeometries(shapes);
}

function journal(x: number, y: number, radius: number, length: number, sides = 40) {
  return new T.CylinderGeometry(radius, radius, length, sides).rotateZ(-Math.PI / 2).translate(x, y, 0);
}

function collar(x: number, y: number, radius: number, section: number) {
  return new T.TorusGeometry(radius, section, 8, 40).rotateY(Math.PI / 2).translate(x, y, 0);
}

function turned(profile: [number, number][], sides = 48) {
  return new T.LatheGeometry(profile.map(([radius, height]) => new T.Vector2(radius, height)), sides);
}

function forging(shape: T.Shape, depth: number, edge: number) {
  return new T.ExtrudeGeometry(shape, { depth, bevelSize: edge, bevelThickness: edge, bevelSegments: 3, curveSegments: 10 })
    .translate(0, 0, -depth / 2).rotateY(Math.PI / 2);
}

function piston() {
  const pieces: Piece[] = [
    [turned([[.23, -.195], [.265, -.195], [.277, -.187], [.28, -.176], [.28, .09],
      [.276, .098], [.276, .216], [.28, .22], [.28, .251], [.27, .26], [.169, .26],
      [.155, .253], [.13, .216], [.087, .205], [.003, .205], [.003, .151], [.23, .151], [.23, -.195]]), bright],
    [journal(0, 0, .075, .554), cast],
  ];
  for (const y of [.108, .147, .19]) {
    pieces.push([new T.CylinderGeometry(.282, .282, .019, 48).translate(0, y, 0), dark],
      [new T.CylinderGeometry(.283, .283, .007, 48).translate(0, y + .002, 0), steel]);
  }
  for (const side of [-1, 1]) pieces.push([collar(side * .278, 0, .054, .008), bronze]);
  return forge(pieces);
}

function rod() {
  const blank = new T.Shape();
  blank.moveTo(-.152, 0);
  blank.lineTo(-.064, .23);
  blank.lineTo(-.049, rodLength - .15);
  blank.absarc(0, rodLength, .11, Math.PI, 0, true);
  blank.lineTo(.049, rodLength - .15);
  blank.lineTo(.064, .23);
  blank.lineTo(.152, 0);
  blank.absarc(0, 0, .152, 0, -Math.PI, true);
  for (const [y, r] of [[0, .102], [rodLength, .076]]) {
    const hole = new T.Path();
    hole.absarc(0, y, r, 0, TAU, false);
    blank.holes.push(hole);
  }
  const pieces: Piece[] = [[forging(blank, .097, .011), steel]];
  for (const side of [-1, 1]) {
    pieces.push(
      [new T.BoxGeometry(.116, .68, .027).translate(0, .55, .054 * side), cast],
      [collar(.061 * side, 0, .126, .017), bronze],
      [collar(.061 * side, rodLength, .09, .014), bronze],
      [new T.CylinderGeometry(.027, .027, .16, 6).translate(0, -.032, .142 * side), bright],
    );
  }
  return forge(pieces);
}

function crank() {
  const web = new T.Shape();
  web.absarc(0, crankRadius, .135, 0, Math.PI, false);
  web.lineTo(-.182, -.105);
  web.lineTo(-.31, -.25);
  web.quadraticCurveTo(0, -.52, .31, -.25);
  web.lineTo(.182, -.105);
  web.closePath();
  const pieces: Piece[] = [[journal(0, crankRadius, .099, .32), bright]];
  for (const s of [-1, 1]) pieces.push(
    [forging(web, .092, .012).translate(s * .179, 0, 0), cast],
    [collar(s * .107, crankRadius, .103, .009), steel],
    [journal(s * .35, 0, .118, .3), steel],
    [collar(s * .259, 0, .117, .016), bright],
    [journal(s * .421, 0, .132, .042), bronze],
  );
  return forge(pieces);
}

function flywheel() {
  const blank = new T.Shape();
  blank.absarc(0, 0, .63, 0, TAU, false);
  for (let j = 0; j < 8; j++) {
    const bearing = new T.Path();
    const a = j * TAU / 8;
    bearing.absarc(.41 * Math.sin(a), .41 * Math.cos(a), .082, 0, TAU, true);
    blank.holes.push(bearing);
  }
  const pieces: Piece[] = [[forging(blank, .098, .011), cast], [journal(0, 0, .223, .204), steel]];
  for (const s of [-1, 1]) {
    pieces.push([collar(.048 * s, 0, .548, .029), steel]);
    for (let j = 0; j < 8; j++) pieces.push([journal(s * .107, .163, .028, .032, 6).rotateX(j * TAU / 8), bright]);
  }
  for (let j = 0; j < 68; j++) {
    pieces.push([new T.BoxGeometry(.092, .048, .035).translate(0, .644, 0).rotateX(j * TAU / 68), steel]);
  }
  return forge(pieces);
}

function linerLips() {
  const parts: Piece[] = [];
  for (const y of [.585, 1.727]) {
    parts.push([turned([[.298, y - .018], [.329, y - .018], [.337, y + .012],
      [.331, y + .024], [.298, y + .024], [.298, y - .018]]), y > 1 ? steel : cast]);
  }
  return forge(parts);
}

export function buildCutaway() {
  const group = new T.Group();
  const metal = new T.MeshStandardMaterial({ vertexColors: true, metalness: .74, roughness: .27, side: T.DoubleSide });
  const glass = new T.MeshStandardMaterial({ color: 0xb9d2d6, metalness: .15, roughness: .24, side: T.DoubleSide,
    transparent: true, depthWrite: false, opacity: .13 });
  const shapes = {
    crown: piston(), link: rod(), pin: crank(), rim: flywheel(), lips: linerLips(),
    bore: new T.CylinderGeometry(.305, .305, 1.124, 48, 1, true).translate(0, 1.159, 0),
    pulley: forge([[journal(3.06, 0, .28, .12), cast], [journal(3.158, 0, .089, .088, 6), steel],
      ...[3.02, 3.06, 3.1].map((x): Piece => [collar(x, 0, .285, .016), steel])]),
  };
  function add(name: keyof typeof shapes, x: number) {
    const mesh = new T.Mesh(shapes[name], name === 'bore' ? glass : metal);
    mesh.name = name;
    mesh.position.x = x;
    mesh.castShadow = mesh.receiveShadow = name !== 'bore';
    group.add(mesh);
    return mesh;
  }
  const engine = throws.map(({ x, phase }) => ({
    phase, piston: add('crown', x), rod: add('link', x), crank: add('pin', x),
    sleeve: add('bore', x), lips: add('lips', x),
  }));
  const wheel = add('rim', -3.074);
  const pulley = add('pulley', 0);
  // The clear liners lift away on explosion. No moving rod ever detaches
  // from the piston or crankpin, including partway through the movement.
  function pose(angle: number, spread: number) {
    wheel.rotation.x = pulley.rotation.x = angle;
    wheel.position.x = -3.074 - .46 * spread;
    for (const section of engine) {
      const phase = section.phase + angle;
      const { y, z, pin, tilt } = cylinderPose(phase);
      section.crank.rotation.x = phase;
      section.rod.position.y = y;
      section.rod.position.z = z;
      section.rod.rotation.x = tilt;
      section.piston.position.y = pin;
      section.sleeve.position.y = section.lips.position.y = spread * .46;
    }
  }
  pose(0, 0);
  return {
    group, engine, pose, materials: [metal, glass],
    dispose() {
      for (const shape of Object.values(shapes)) shape.dispose();
      metal.dispose();
      glass.dispose();
    },
  };
}
