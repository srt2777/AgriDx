import { partGuide } from '../../../../shared/section-parts';
import { capScrew, bolt, cableBoot, mark, type Assembly } from './parts';
import { type Bore, type Point } from './tools';

const mounts: Bore[] = [-2.329, 0, 2.329].flatMap(x => [-1.301, 1.301].map(z => [x, z, .058] as Bore));
const banks = [-.583, .583];
const centers = [-1.771, -1.297, -.823, -.349, .125, .599];

export const battery: Assembly = add => {
  add({
    ...partGuide.battery.tray, shift: [0, -1.003, 0],
    draw(b) {
      b.plate('charcoal', [0, -.745, 0], [4.991, 2.936, .162], .188, [], 'y', .022);
      for (const x of [-2.349, 2.349]) {
        b.box('iron', [x, .086, 0], [.188, 1.515, 2.734], .064);
        for (const z of [-.916, 0, .916]) {
          b.box('zinc', [x * 1.03, .017, z], [.105, 1.276, .102], .025);
        }
      }
      for (const z of [-1.313, 1.313]) {
        if (z > 0 && b.cut) {
          b.box('iron', [0, -.557, z], [4.596, .273, .142], .019);
          b.box('edge', [0, -.407, z], [4.58, .026, .141], .008);
        } else b.box('iron', [0, .091, z], [4.617, 1.498, .143], .025);
      }
      for (const [x, v] of mounts) {
        if (b.cut && x === 0 && v < 0) continue;
        b.ring('zinc', [x, .847, -v], .133, .058, .112, 'y', .016);
      }
      for (const x of [-1.824, 1.824]) {
        b.plate('zinc', [x, -.918, 0], [.443, 3.472, .134], .087, [[0, -1.571, .075], [0, 1.571, .075]], 'y', .016);
      }
      for (let i = -10; i <= 10; i++) b.box('alloy', [i * .147, -.887, 0], [.044, .158, 2.684], .015);
    },
  });

  add({
    ...partGuide.battery.cells, shift: [0, -.178, .239],
    draw(b) {
      for (const x of centers) for (const z of banks) {
        b.box('magnet', [x, .015, z], [.457, 1.185, 1.069], .039);
        b.box('alloy', [x, .623, z], [.437, .05, 1.016], .019);
        b.box('ink', [x, .656, z], [.193, .018, .328], .008);
        for (const side of [-1, 1]) {
          b.rod('seal', [x, .663, z + side * .295], .109, .056, 'y', .014, 16);
          b.rod('steel', [x, .697, z + side * .295], .074, .036, 'y', .01, 16);
        }
      }
    },
  });

  add({
    ...partGuide.battery.barriers, shift: [-.665, .379, .871],
    draw(b) {
      for (const x of [-2.058, .897]) b.box('white', [x, .006, 0], [.09, 1.287, 2.377], .028);
      b.box('white', [-.592, .026, 0], [2.89, 1.228, .068], .021);
      b.box('seal', [-.592, -.618, 0], [2.937, .072, 2.309], .032);
      for (let i = 0; i < centers.length - 1; i++) {
        b.box('white', [centers[i] + .237, .01, 0], [.015, 1.185, 2.268]);
      }
    },
  });

  add({
    ...partGuide.battery.bridges, shift: [0, .865, .115], delay: .09,
    draw(b) {
      for (const z of banks) for (const sign of [1, -1]) {
        for (let i = sign > 0 ? 0 : 1; i < centers.length - 1; i += 2) {
          const x = centers[i] + .237, zz = z + sign * .295;
          b.plate('copper', [x, .724, zz], [.664, .166, .037], .066,
            [[-.237, 0, .043], [.237, 0, .043]], 'y', .006);
          for (const dx of [-.237, .237]) bolt(b, [x + dx, .743, zz], .034, .092, 'y', false);
        }
      }
    },
  });

  add({
    ...partGuide.battery.monitor, shift: [1.05, .957, .522], focus: [1.579, .427, .033],
    draw(b) {
      b.box('iron', [1.573, -.214, 0], [1.119, .871, 2.16], .085);
      b.plate('pcb', [1.579, .273, 0], [1.136, 2.124, .078], .086, [], 'y');
      for (const x of [1.29, 1.88]) {
        for (let i = 0; i < 10; i++) {
          const z = -.749 + i * .133;
          b.box('ceramic', [x, .345, z], [.169, .052, .067]);
          for (const dx of [-.09, .09]) b.box('steel', [x + dx, .348, z], [.034, .059, .069]);
        }
      }
      for (let i = 0; i < 4; i++) {
        const z = -.603 + i * .318;
        b.box('chip', [1.579, .377, z], [.233, .099, .215], .012);
        for (const x of [1.439, 1.719]) for (const dz of [-.077, -.026, .026, .077]) {
          b.box('steel', [x, .348, z + dz], [.076, .042, .021]);
        }
      }
      mark(b, 'B', [1.596, .322, -.902], .128, 'white', 'y');
      for (const sign of [-1, 1]) {
        b.box('white', [1.632, .406, sign * .893], [.615, .161, .132], .013);
        for (let n = 0; n < 8; n++) {
          const x = 1.396 + .066 * n;
          const path: Point[] = [[x, .436, sign * .89], [x, .574, sign * .889],
            [.965, .798, sign * (.935 + .018 * n)], [.684 - .275 * n, .783, sign * (1.02 + .013 * n)]];
          b.hose(n % 3 ? 'wire' : 'red', path, .015, 21, 6);
        }
      }
    },
  });

  add({
    ...partGuide.battery.leads, shift: [1.024, -.221, -.546],
    draw(b) {
      for (const z of [-.519, .519]) {
        b.rod('black', [2.481, .039, z], .231, .294, 'x', .03, 6);
        cableBoot(b, [2.763, .039, z], .158);
        b.hose('orange', [[2.757, .039, z], [3.25, .039, z], [3.418, -.052, z], [3.506, -.234, z], [3.515, -.65, z]], .104);
      }
    },
  });

  add({
    ...partGuide.battery.cover, shift: [-.15, 2.003, -.938], delay: 0,
    draw(b) {
      if (!b.cut) {
        b.plate('enamel', [0, .991, 0], [4.973, 2.881, .153], .148, mounts, 'y', .022);
        for (const z of [-.911, -.617, .617, .911]) b.box('enamel', [0, 1.082, z], [4.495, .081, .122], .039);
      } else {
        b.plate('enamel', [-2.286, .991, 0], [.392, 2.876, .153], .119,
          [[-.043, 1.301, .058], [-.043, -1.301, .058]], 'y', .012);
        b.box('edge', [-2.077, .989, 0], [.018, .107, 2.693]);
      }
      for (const [x, v] of mounts) if (!b.cut || x < 0) capScrew(b, [x, 1.068, -v], .051, .339, 'y');
      if (!b.cut) {
        b.box('cap', [-.311, 1.077, 0], [1.286, .036, .706], .016);
        mark(b, 'HV', [-.311, 1.108, 0], .396, 'black', 'y');
      }
    },
  });
};
