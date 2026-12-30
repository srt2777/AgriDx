import type { Group } from 'three';
import type { PartGuide } from '../../../../shared/section-parts';
import type { Axis, Bore, Finish, Point, Tools } from './tools';
import { half, place, polar, tau } from './tools';

type Movement = (node: Group, angle: number, index: number) => void;
export type Piece = PartGuide & {
  shift: Point;
  /** Optional sightline target in the first moving unit's own space. */
  focus?: Point;
  draw: (tool: Tools, index: number) => void;
  units?: number;
  offsets?: Point[];
  move?: Movement;
  delay?: number;
};
export type Assembly = (add: (part: Piece) => void) => void;
export function spin(axis: Axis, speed = 1): Movement {
  return (node, angle) => { node.rotation[axis] = angle * speed; };
}

export function bolt(b: Tools, center: Point, r: number, length: number, axis: Axis = 'z', thread = true, finish: Finish = 'steel') {
  const at = (d: number) => place(center, axis, 0, 0, d);
  b.rod('zinc', at(-length * .5), r * .86, length, axis, r * .14, 18);
  if (thread) b.thread('turned', at(-length * .57), r * .86, length * .7, r * .51, r * .19, axis);
  b.ring(finish, at(.12 * r), r * 1.94, 1.04 * r, r * .24, axis, .044 * r, undefined, 26);
  b.rod(finish, at(.86 * r), r * 1.67, r * 1.25, axis, .136 * r, 6);
  b.rod('zinc', at(1.49 * r), .85 * r, r * .042, axis, 0, 16);
  for (const { u, v } of polar(3, r * .61)) {
    b.bar(finish, place(center, axis, u, v, r * 1.52), place(center, axis, u * .57, v * .57, r * 1.52), .051 * r, 6);
  }
}

export function capScrew(b: Tools, center: Point, r: number, length: number, axis: Axis = 'z', threaded = true) {
  const at = (d: number) => place(center, axis, 0, 0, d);
  b.rod('zinc', at(-length * .5), .865 * r, length, axis, r * .105, 16);
  if (threaded) b.thread('steel', at(-length * .51), .87 * r, .76 * length, r * .47, r * .18, axis);
  b.rod('steel', at(.42 * r), r * 1.56, .9 * r, axis, r * .13, 20);
  b.ring('steel', at(1.08 * r), r * 1.53, r * .91, .51 * r, axis, .05 * r, undefined, 20);
  b.rod('black', at(.886 * r), .91 * r, .028 * r, axis, 0, 6);
  b.ring('iron', at(1.06 * r), .94 * r, .83 * r, .39 * r, axis, 0, undefined, 6);
}

export function bearing(b: Tools, at: Point, r: number, axis: Axis = 'x') {
  const cut: [number, number] | undefined = b.cut ? [axis === 'x' ? Math.PI : half, half * 3] : undefined;
  b.ring('steel', at, r, r * .85, .4 * r, axis, r * .023, cut);
  b.ring('turned', at, .59 * r, r * .44, .4 * r, axis, r * .02);
  b.ring('brass', at, .814 * r, .632 * r, .059 * r, axis, .012 * r, cut);
  for (const { u, v } of polar(14, r * .72)) b.ball('turned', place(at, axis, u, v, 0), r * .129);
  for (const z of [-.196, .196]) b.band('zinc', place(at, axis, 0, 0, r * z), r * .524, r * .01, axis);
}

export function holeCircle(n: number, circle: number, radius: number, phase = 0): Bore[] {
  return polar(n, circle, phase).map(({ u, v }) => [u, v, radius]);
}

export function teeth(b: Tools, at: Point, n: number, r: number, width: number, thickness: number, bore: number, axis: Axis = 'x') {
  b.ring('iron', at, r, bore, thickness, axis, .015);
  const h = width * .72;
  for (const { u, v, a } of polar(n, r + h * .32)) {
    const loc = place(at, axis, u, v, 0);
    const turn: Point = axis === 'x' ? [a, half, 0] : axis === 'y' ? [-half, 0, a] : [0, 0, a];
    b.box('steel', loc, [h, width, thickness * .974], .14 * h, turn);
  }
}

export function spring(b: Tools, center: Point, turns: number, radius: number, length: number, wire: number, axis: Axis = 'x') {
  const samples = Math.ceil(18 * turns);
  b.hose('steel', Array.from({ length: samples + 1 }, (_, i) => {
    const t = i / samples;
    return place(center, axis, radius * Math.cos(tau * turns * t), radius * Math.sin(tau * turns * t), length * (t - .5));
  }), wire, samples, 7);
}

export function cableBoot(b: Tools, center: Point, r: number, axis: Axis = 'x') {
  for (const side of [-1, 1]) b.ring('zinc', place(center, axis, 0, 0, side * r * 1.55),
    r * 1.13, .72 * r, .42 * r, axis, .067 * r);
  b.ring('wire', center, r, .7 * r, 3.15 * r, axis);
  for (let i = -3; i <= 3; i++) b.band('seal', place(center, axis, 0, 0, i * .405 * r), r * 1.01, r * .126, axis, 24);
}

// Stroke engraving for schematic faceplates. No typeface fetch or label atlas.
const strokes = ['12', '23', '36', '69', '98', '87', '74', '41', '45', '56', '25', '58', '15', '35', '75', '95'];
const marks: Record<string, string> = {
  '0': '01234567', '1': '23', '2': '01298654', '3': '01239845', '4': '78923',
  '5': '01789345', '6': '017689345', '7': '0123', '8': '0123456789', '9': '012347589',
  'K': '678df', 'N': '67cf23', 'R': '0129876f', 'P': '0129876', 'F': '017689', 'B': '0123456789',
  'A': '70123896', 'C': '017654', 'D': '01234567', 'E': '01765489', 'H': '678923',
  'L': '7654', 'T': '01ab', 'V': '726d', 'U': '762345', 'S': '01789345',
  '+': '89ab', '-': '89', 'X': 'cdef', '/': 'de',
};

export function mark(b: Tools, label: string, at: Point, height: number, finish: Finish = 'white', axis: Axis = 'z') {
  const scale = .5 * height;
  [...label].forEach((char, i) => {
    const x = (i - (label.length - 1) * .5) * .8 * height;
    function vertex(index: number) {
      return place(at, axis, x + (index % 3 - 1) * scale * .54, (1 - Math.floor(index / 3)) * scale, 0);
    }
    if (char === 'V') {
      for (const side of [-1, 1]) b.bar(finish,
        place(at, axis, x + side * scale * .54, scale, 0), place(at, axis, x, -scale, 0), height * .046, 5);
      return;
    }
    for (const key of marks[char] ?? '') {
      const [a, c] = strokes[parseInt(key, 16)];
      b.bar(finish, vertex(Number(a) - 1), vertex(Number(c) - 1), height * .046, 5);
    }
  });
}
