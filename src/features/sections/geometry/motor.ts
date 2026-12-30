import { partGuide } from '../../../../shared/section-parts';
import { bearing, bolt, cableBoot, holeCircle, mark, spin, type Assembly } from './parts';
import { half, polar, tau, type Angle, type Point } from './tools';

// Example of a radial-flux motor. The pole count, phase routing, cooling and
// transmission shown here have not been identified on Honghu's machine.
const ends = holeCircle(8, 1.353, .064, Math.PI / 8);
const windowArc: Angle = [Math.PI, Math.PI * 1.5];
export const motor: Assembly = add => {
  add({
    ...partGuide.motor.case, shift: [-1.62, 0, 0], delay: .28,
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.ring('charcoal', [0, 0, 0], 1.291, 1.188, 2.93, 'x', .015, arc, 80);
      for (const { a, u, v } of polar(44, 1.356, Math.PI / 44)) {
        if (b.cut && a > half && a < Math.PI) continue;
        b.box('alloy', [0, v, -u], [2.643, .047, .174], .018, [a, 0, 0]);
      }
      for (const x of [-1.404, 1.404]) {
        const holes = ends.filter(([u, v]) => !b.cut || u >= 0 || v <= 0);
        if (arc) b.arcPlate('zinc', [x, 0, 0], 1.466, 1.189, .127, holes, 'x', arc);
        else b.flange('zinc', [x, 0, 0], 1.466, .127, [[0, 0, 1.189], ...holes], 'x', .011);
        for (const [u, v] of holes) b.thread('iron', [x, v, -u], .065, .099, .026, -.008, 'x');
      }
      b.box('black', [0, 0, 1.454], [1.523, .458, .1], .026);
      b.box('alloy', [0, 0, 1.513], [1.362, .354, .02], .009);
      mark(b, 'E-DR', [0, 0, 1.529], .205, 'ink');
      for (const x of [-.602, .602]) b.rod('steel', [x, 0, 1.533], .032, .036, 'z', .008);
    },
  });

  add({
    ...partGuide.motor.stator, shift: [-.374, -.22, 0],
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.ring('iron', [0, 0, 0], 1.184, 1.085, 2.11, 'x', .008, arc, 72);
      for (let i = -8; i <= 8; i++) b.ring('zinc', [i * .122, 0, 0], 1.187, 1.18, .047, 'x', 0, arc, 58);
      for (const { a, u, v } of polar(12, .912, Math.PI / 12)) {
        if (b.cut && a > half && a < Math.PI) continue;
        b.box('zinc', [0, v, -u], [2.11, .111, .362], .016, [a, 0, 0]);
        b.ring('steel', [0, 0, 0], .773, .714, 2.124, 'x', .009, [a - .206, .412], 9);
      }
    },
  });

  add({
    ...partGuide.motor.windings, shift: [0, .629, 1.567],
    draw(b) {
      for (const { a, i } of polar(12, 1, Math.PI / 12)) {
        if (b.cut && i === 5) continue;
        const c = Math.cos(a), s = Math.sin(a);
        const point = (x: number, r: number, k: number): Point => [x, s * r + c * k, -c * r + s * k];
        for (let row = 0; row < 7; row++) {
          const r = .803 + .042 * row;
          const end = 1.152 + .012 * row;
          const band = .129 + .004 * row;
          const path: Point[] = [];
          for (const side of [-1, 1]) {
            path.push(point(-side, r, -side * band), point(side, r, -side * band));
            for (let j = -2; j <= 2; j++) {
              path.push(point(side * (end - .088 + .094 * Math.cos(j * .712)), r, side * band * Math.sin(j * .712)));
            }
          }
          b.hose(row % 3 ? 'copper' : 'winding', path, .0195, 42, 6, true);
        }
      }
    },
  });

  add({
    ...partGuide.motor.rotor, shift: [1.714, .28, 0], move: spin('x', 1.6),
    draw(b) {
      b.rod('turned', [.225, 0, 0], .198, 4.71, 'x', .023);
      b.rod('iron', [0, 0, 0], .585, 2.07, 'x', .021, 64);
      for (const { a, i } of polar(8, 1)) {
        b.ring(i % 2 ? 'magnet' : 'alloy', [0, 0, 0], .657, .578, 2.016, 'x', .014, [a + .024, tau / 8 - .048], 12);
      }
      for (const x of [-1.094, 1.094]) {
        b.flange('steel', [x, 0, 0], .673, .107, [[0, 0, .201], ...holeCircle(8, .443, .092)], 'x', .014);
      }
      for (const { a, u, v } of polar(14, .209)) b.box('steel', [2.314, v, -u], [.478, .052, .053], .013, [a, 0, 0]);
      b.rod('black', [2.581, 0, 0], .082, .014, 'x');
    },
  });

  add({
    ...partGuide.motor.bearings, shift: [0, 0, 0], offsets: [[-2.234, 0, 0], [2.883, .31, 0]],
    draw(b, i) { bearing(b, [i ? 1.612 : -1.612, 0, 0], .45); },
  });

  add({
    ...partGuide.motor.covers, shift: [0, 0, 0], offsets: [[-3.084, 0, 0], [3.902, .32, 0]], delay: .069,
    draw(b, i) {
      const s = i ? 1 : -1;
      const center: Point = [1.606 * s, 0, 0];
      if (b.cut && s > 0) {
        b.arcPlate('alloy', center, 1.452, .454, .225, ends.filter(([, v]) => v < 0), 'x', [Math.PI, Math.PI]);
      } else b.flange('alloy', center, 1.452, .225, [[0, 0, .454], ...ends], 'x', .022);
      for (const { a, u, v } of polar(8, .879, Math.PI / 8)) {
        if (b.cut && s === 1 && v > -.03) continue;
        b.box('zinc', [1.747 * s, v, -u], [.113, .074, .741], .027, [a, 0, 0]);
      }
      b.ring('iron', [1.698 * s, 0, 0], .544, .451, .331, 'x', .014, b.cut ? windowArc : undefined);
      b.ring('seal', [1.827 * s, 0, 0], .436, .204, .109, 'x', .017, b.cut ? windowArc : undefined);
    },
  });

  add({
    ...partGuide.motor.fasteners, shift: [4.752, .32, 0], delay: 0,
    draw(b) {
      for (const [u, v] of ends) {
        if (b.cut && v >= 0) continue;
        bolt(b, [1.722, v, -u], .051, .402, 'x');
      }
    },
  });

  add({
    ...partGuide.motor.leads, shift: [-.24, 1.35, -.542], delay: .012,
    draw(b) {
      b.box('iron', [-.812, 1.469, 0], [1.121, .39, .89], .064);
      b.box('black', [-.812, 1.68, 0], [1.218, .088, .973], .036);
      for (const z of [-.265, 0, .265]) {
        cableBoot(b, [-.193, 1.493, z], .092);
        b.hose('orange', [[-.24, 1.493, z], [.213, 1.493, z], [.636, 1.59, z - .06],
          [1.006, 1.85, z - .21], [1.034, 2.053, z - .295]], .062);
      }
      for (const x of [-1.312, -.313]) for (const z of [-.382, .382]) bolt(b, [x, 1.731, z], .043, .199, 'y', false);
      b.box('cap', [-.804, 1.734, 0], [.523, .034, .443], .015);
      const warning = (x: number, z: number): Point => [x - .803, 1.759, z];
      b.bar('ink', warning(.081, -.173), warning(-.064, 0), .017);
      b.bar('ink', warning(-.064, 0), warning(.079, .01), .017);
      b.bar('ink', warning(.079, .01), warning(-.069, .169), .017);
    },
  });
};
