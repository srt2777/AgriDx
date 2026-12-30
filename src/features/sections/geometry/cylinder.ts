import { partGuide } from '../../../../shared/section-parts';
import type { Group } from 'three';
import { type Assembly } from './parts';
import { polar, type Angle } from './tools';

// A double-acting cylinder, not a particular implement. The seals travel
// within the bore throughout the stroke and clear both illustrative ports.
const cut: Angle = [Math.PI * 1.224, Math.PI * 1.191];
function travel(unit: Group, angle: number) {
  unit.position.x = .768 * Math.sin(angle);
}

export const cylinder: Assembly = add => {
  add({
    ...partGuide.cylinder.barrel, shift: [-1.186, -.212, -.278],
    draw(b) {
      const arc = b.cut ? cut : undefined;
      b.ring('paint', [-1.27, 0, 0], .695, .55, 3.024, 'x', .035, arc, 72);
      b.ring('turned', [-1.27, 0, 0], .554, .524, 3.023, 'x', .012, arc, 72);
      b.rod('green', [-2.864, 0, 0], .697, .206, 'x', .036, 64);
      b.band('steel', [-2.774, 0, 0], .677, .021, 'x', 56);
      b.box('green', [-3.023, 0, 0], [.365, .546, .579], .064);
      b.ring('green', [-3.372, 0, 0], .434, .234, .679, 'z', .035, undefined, 56);
      b.ring('brass', [-3.372, 0, 0], .24, .189, .699, 'z', .018);
      b.band('zinc', [.166, 0, 0], .681, .021, 'x');
      if (!b.cut) b.box('steel', [-.788, .099, .68], [.611, .253, .036], .016);
    },
  });
  add({
    ...partGuide.cylinder.piston, shift: [-.613, .842, 1.281], delay: .21,
    move: travel,
    draw(b) {
      b.ring('steel', [-1.326, 0, 0], .493, .175, .451, 'x', .022, undefined, 64);
      for (const d of [-1, 1]) {
        b.ring('brass', [-1.326 + d * .166, 0, 0], .52, .492, .073, 'x', .01);
        b.ring('seal', [-1.326 + d * .082, 0, 0], .524, .49, .061, 'x', .007);
      }
      b.ring('blue', [-1.326, 0, 0], .521, .491, .074, 'x', .009);
      b.ring('zinc', [-1.642, 0, 0], .292, .175, .181, 'x', .017, undefined, 6);
      b.ring('steel', [-1.554, 0, 0], .321, .171, .025, 'x', .005);
    },
  });
  add({
    ...partGuide.cylinder.rod, shift: [1.382, 0, .116], delay: .236,
    move: travel,
    draw(b) {
      b.lathe('turned', [0, 0, 0], [[-1.808, 0], [-1.808, .131], [-1.788, .15], [-1.109, .15],
        [-1.088, .228], [2.222, .228], [2.264, .188], [2.549, .188], [2.561, .171], [2.561, 0]], 'x', 72);
      b.thread('zinc', [-1.662, 0, 0], .151, .255, .047, .023, 'x');
      b.thread('steel', [2.404, 0, 0], .188, .247, .043, .021, 'x');
    },
  });
  add({
    ...partGuide.cylinder.gland, shift: [.394, -.987, .823], delay: .09,
    draw(b) {
      const arc = b.cut ? cut : undefined;
      b.ring('iron', [.281, 0, 0], .517, .298, .426, 'x', .019, arc);
      b.ring('green', [.302, 0, 0], .719, .486, .169, 'x', .033, arc);
      b.ring('zinc', [.492, 0, 0], .467, .312, .133, 'x', .017, arc);
      b.ring('brass', [.199, 0, 0], .302, .23, .253, 'x', .008, arc);
      b.ring('blue', [.377, 0, 0], .301, .23, .091, 'x', .009, arc);
      b.lathe('seal', [0, 0, 0], [[.428, .231], [.428, .298], [.551, .313], [.594, .258], [.594, .231]], 'x', 48, arc);
      for (const { u, v, a } of polar(12, .695)) {
        if (b.cut && a > .39 * Math.PI && a < cut[0] + .05) continue;
        b.box('iron', [.293, v, -u], [.119, .053, .08], .017, [a, 0, 0]);
      }
    },
  });
  add({
    ...partGuide.cylinder.eye, shift: [2.092, 0, 0], delay: .075,
    move: travel,
    draw(b) {
      b.ring('alloy', [2.448, 0, 0], .335, .209, .392, 'x', .027);
      b.thread('iron', [2.425, 0, 0], .213, .304, .043, -.016, 'x');
      for (const d of [-1, 1]) {
        b.plate('alloy', [2.934, 0, d * .317], [1.003, .685, .19], .303,
          [[.153, 0, .171]], 'z', .012);
        b.ring('brass', [3.087, 0, d * .317], .166, .133, .214, 'z', .009);
      }
    },
  });
  add({
    ...partGuide.cylinder.pin, shift: [2.092, 0, 1.551], delay: 0,
    move: travel,
    draw(b) {
      b.rod('zinc', [3.087, 0, -.038], .128, 1.048, 'z', .011);
      b.rod('steel', [3.087, 0, .506], .213, .117, 'z', .022);
      b.ring('iron', [3.087, 0, -.47], .19, .122, .043, 'z', .006, [.411, Math.PI * 1.69]);
      b.rod('brass', [3.087, 0, .601], .089, .102, 'z', .01, 6);
      b.ball('steel', [3.087, 0, .657], .047);
    },
  });
  add({
    ...partGuide.cylinder.ports, shift: [-1.186, .878, -.278], delay: .053,
    draw(b) {
      for (const x of [-2.572, -.054]) {
        b.ring('green', [x, .725, -.205], .183, .089, .317, 'y', .023);
        b.ring('brass', [x, .938, -.205], .178, .082, .118, 'y', .011, undefined, 6);
        b.ring('steel', [x, 1.068, -.205], .118, .076, .188, 'y', .011);
        b.thread('turned', [x, 1.072, -.205], .117, .106, .032, .017, 'y');
        b.band('seal', [x, .876, -.205], .136, .018, 'y');
      }
    },
  });
};
