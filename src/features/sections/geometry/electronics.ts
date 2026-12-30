import { partGuide } from '../../../../shared/section-parts';
import type { Bore, Finish, Point, Tools } from './tools';
import { half, polar } from './tools';
import { capScrew, mark, type Assembly } from './parts';

// Board details illustrate manufacturing features. No circuit netlist, connector
// designation or mapping between a vehicle signal and a pin is encoded here.
export function logicChip(b: Tools, x: number, y: number, z: number, size: number, pins: number, sides = 4) {
  const h = Math.min(.099, size * .24);
  b.box('chip', [x, y, z + h * .72], [size, size, h], h * .117);
  b.rod('zinc', [x - size * .36, y + size * .36, z + h * 1.24], size * .037, .006, 'z', 0, 12);
  for (let side = 0; side < sides; side++) {
    const a = half * side * (4 / sides), u = Math.cos(a), v = Math.sin(a);
    const step = size * .841 / pins;
    for (let i = 0; i < pins; i++) {
      const t = (i - (pins - 1) * .5) * step;
      const point = (d: number, height: number): Point => [x + u * d - v * t, y + v * d + u * t, z + h * height];
      const pad = size / 2;
      b.box('brass', point(pad + h * .87, .057), [h * 1.4, step * .59, .01], 0, [0, 0, a]);
      b.box('steel', point(pad + h * .78, .168), [h * .939, step * .41, .012], 0, [0, 0, a]);
      b.box('steel', point(pad + h * .326, .41), [h * .165, step * .42, h * .59], 0, [0, 0, a]);
      b.box('steel', point(pad + h * .166, .657), [h * .35, step * .417, .014], 0, [0, 0, a]);
    }
  }
}

export function passive(b: Tools, x: number, y: number, z: number, vertical = false, size = 1, mat: Finish = 'ceramic') {
  b.box(mat, [x, y, z + .029 * size], vertical ? [.067 * size, .112 * size, .048 * size] :
    [.112 * size, .067 * size, .048 * size]);
  for (const k of [-.062 * size, .062 * size]) {
    b.box('steel', [x + (vertical ? 0 : k), y + (vertical ? k : 0), z + .029 * size],
      vertical ? [.07 * size, .032 * size, .055 * size] : [.032 * size, .07 * size, .055 * size]);
  }
}

function can(b: Tools, x: number, y: number, r: number, height: number) {
  b.box('black', [x, y, .03], [2 * r, 2 * r, .054], .025);
  b.rod('steel', [x, y, height * .5 + .06], r, height, 'z', .013);
  b.rod('charcoal', [x, y, height * .51 + .037], r + .004, height * .8);
  b.ring('white', [x, y, height * .51 + .037], r + .005, r + .003, height * .794, 'z', 0, [-.439, .878], 9);
  for (const a of [0, half]) b.box('iron', [x, y, height + .06], [r * 1.45, .011, .008], 0, [0, 0, a]);
}

function toroidalChoke(b: Tools, center: Point) {
  b.band('black', center, .225, .096, 'z', 38);
  for (const { a } of polar(26, 1)) {
    const [x, y, z] = center;
    const coil = polar(11, .117).map(({ u, v }): Point =>
      [x + (.225 + u) * Math.cos(a), y + (.225 + u) * Math.sin(a), z + v]);
    b.hose('winding', coil, .018, 16, 6, true);
  }
}

const mounting: Bore[] = [[-1.95, -1.035, .059], [-1.95, 1.035, .059], [1.95, -1.035, .059], [1.95, 1.035, .059]];
const sealHoles: Bore[] = [[-2.249, -1.321, .066], [-2.249, 1.321, .066], [2.249, -1.321, .066], [2.249, 1.321, .066]];
const vias: Bore[] = [];
for (let i = 0; i < 10; i++) {
  vias.push([-1.224, -.61 + .116 * i, .02], [.75, -.616 + .115 * i, .02]);
}
for (let i = 0; i < 12; i++) vias.push([-.874 + i * .131, -.981, .015]);

export const board: Assembly = add => {
  add({
    ...partGuide.board.shell, shift: [-.979, 0, -1.63],
    draw(b) {
      b.plate('alloy', [0, 0, -.402], [4.87, 3.026, .211], .146, [], 'z', .029);
      for (let i = -13; i <= 13; i++) b.box('zinc', [.169 * i, 0, -.597], [.065, 2.671, .226], .031);
      for (const x of [-2.342, 2.342]) {
        b.box('alloy', [x, 0, .106], [.149, 2.745, .822], .023);
        for (const y of [-1.327, 1.327]) b.box('alloy', [x * .5, y, .029], [2.166, .191, .665], .036);
      }
      for (const y of [-1.425, 1.425]) b.box('alloy', [0, y, .106], [4.558, .146, .822], .019);
      for (const [x, y] of mounting) b.ring('brass', [x, y, -.177], .108, .044, .229, 'z', .014);
      for (const [x, y] of sealHoles) {
        b.ring('alloy', [x, y, .094], .187, .066, .843, 'z', .023);
        b.thread('steel', [x, y, .288], .066, .379, .038, -.009);
      }
    },
  });

  add({
    ...partGuide.board.substrate, shift: [-.595, 0, -.457],
    draw(b) {
      b.plate('pcb', [0, 0, -.036], [4.208, 2.397, .072], .116, [...mounting, ...vias]);
      for (const [x, y, r] of vias) b.ring('brass', [x, y, -.036], r + .012, r * .779, .084, 'z', .002, undefined, 12);
      for (const [x, y, r] of mounting) b.ring('brass', [x, y, -.036], r + .068, r, .082);
      for (let i = 0; i < 10; i++) {
        for (const side of [-1, 1]) {
          const x = side < 0 ? -1.224 : .75, y = -.61 + i * .115;
          const end = -.221 + side * .499, level = -.308 + i * .061;
          const dx = Math.abs(level - y);
          b.bar('trace', [x, y, .002], [x - side * dx, level, .002], .011, 6);
          if (dx) b.bar('trace', [x - side * dx, level, .002], [end, level, .002], .011, 6);
          b.bar('trace', [x, y, -.073], [x + side * .462, y + .133, -.073], .014, 6);
        }
      }
      for (let i = 0; i < 12; i++) b.bar('trace', [-.874 + i * .131, -.979, .002],
        [-.54 + i * .06, -.409, .002], .013, 6);
      mark(b, 'PCB', [-1.488, 1.001, .005], .133);
      for (const x of [-1.817, -.517, .612]) b.box('white', [x, .854, .004], [.457, .014, .006]);
    },
  });

  add({
    ...partGuide.board.logic, shift: [-.109, .576, .483],
    draw(b) {
      logicChip(b, -.215, -.022, .008, .789, 14);
      mark(b, 'U1', [-.215, -.022, .139], .129, 'zinc');
      logicChip(b, -1.61, .331, .007, .429, 7, 2);
      logicChip(b, -1.633, -.4, .007, .393, 6, 2);
      for (let i = 0; i < 11; i++) {
        passive(b, -.979 + i * .145, .716, .008, true, .775);
        passive(b, -.979 + i * .145, .922, .008, true, .775, 'chip');
      }
      for (const x of [-1.035, -.887, .454, .61]) {
        for (let i = 0; i < 7; i++) passive(b, x, -.464 + .153 * i, .008, false, .732, i % 2 ? 'chip' : 'ceramic');
      }
      for (const x of [-1.61, .99]) b.box('zinc', [x, -.834, .069], [.345, .142, .112], .042);
    },
  });

  add({
    ...partGuide.board.supply, shift: [.493, .095, .946],
    draw(b) {
      toroidalChoke(b, [1.288, .548, .162]);
      for (const x of [1.041, 1.457]) for (const y of [-.399, .003]) can(b, x, y, .171, .357);
      for (let i = 0; i < 3; i++) passive(b, 1.406, -.723 - i * .123, .008);
    },
  });

  add({
    ...partGuide.board.socket, shift: [1.381, 0, .228],
    draw(b) {
      b.box('black', [1.949, -.029, .12], [.419, 1.623, .221], .031);
      for (const x of [1.768, 2.13]) b.box('wire', [x, -.03, .35], [.053, 1.622, .272], .009);
      for (const y of [-.802, -.03, .743]) b.box('wire', [1.952, y, .351], [.345, .053, .263], .008);
      for (const x of [1.89, 2.016]) for (let i = 0; i < 10; i++) {
        const y = -.677 + .143 * i;
        b.box('brass', [x, y, .31], [.043, .043, .32], .009);
      }
    },
  });

  add({
    ...partGuide.board.lid, shift: [.626, .487, 2.23], delay: .062,
    draw(b) {
      for (const x of [-2.344, 2.344]) b.box('seal', [x, 0, .547], [.117, 2.636, .057], .019);
      for (const y of [-1.427, 1.427]) b.box('seal', [0, y, .547], [4.612, .113, .057], .019);
      if (b.cut) {
        b.plate('charcoal', [-2.215, 0, .667], [.43, 3.018, .172], .086,
          [[-.034, -1.321, .066], [-.034, 1.321, .066]], 'z', .012);
        b.box('edge', [-1.985, 0, .662], [.009, 2.852, .127]);
      } else {
        b.plate('charcoal', [0, 0, .667], [4.843, 3.018, .172], .129, sealHoles, 'z', .018);
        for (let i = -10; i <= 10; i++) {
          const y = Math.abs(i) < 6 ? .835 : 0;
          b.box('iron', [i * .194, y, .816], [.083, y ? .824 : 2.37, .177], .031);
        }
        b.plate('steel', [0, -.165, .772], [1.64, .687, .051], .045);
        mark(b, 'ECU', [0, -.165, .799], .336, 'ink');
      }
    },
  });

  add({
    ...partGuide.board.screws, shift: [.243, .136, 2.946], delay: 0,
    draw(b) {
      for (const [x, y] of mounting) capScrew(b, [x, y, .005], .043, .24);
      for (const [x, y] of sealHoles) if (!b.cut || x < 0) capScrew(b, [x, y, .754], .056, .519);
    },
  });
};
