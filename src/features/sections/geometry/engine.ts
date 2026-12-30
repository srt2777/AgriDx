import { partGuide } from '../../../../shared/section-parts';
import { bolt, holeCircle, mark, spring, type Assembly } from './parts';
import { polar, tau, type Point } from './tools';

// In-line six, paired throws. These are proportions for a kinematic study,
// not bore/stroke specifications or a firing-order reference.
const centers = [-2.1, -1.26, -.42, .42, 1.26, 2.1];
const phase = [0, 1, 2, 2, 1, 0].map(n => tau * n / 3);
const crankY = -1;
const throwRadius = .322;
export const rodLength = 1.03;

export function sliderCrank(index: number, theta: number) {
  const a = phase[index] + theta;
  const pinZ = throwRadius * Math.sin(a);
  const pinY = crankY + throwRadius * Math.cos(a);
  const rise = Math.sqrt(rodLength ** 2 - pinZ ** 2);
  return { x: centers[index], pinY, pinZ, wristY: pinY + rise, tilt: Math.atan2(-pinZ, rise) };
}

export const engine: Assembly = add => {
  add({
    ...partGuide.engine.block, shift: [0, 0, -1.32],
    draw(b) {
      for (const x of centers) {
        b.ring('iron', [x, .14, 0], .4, .337, 1.228, 'y', .009, b.cut ? [0, Math.PI] : undefined);
        b.ring('turned', [x, .14, 0], .342, .333, 1.235, 'y', .003, b.cut ? [0, Math.PI] : undefined);
      }
      for (const z of [-.604, .604]) {
        if (b.cut && z > 0) continue;
        b.box('paint', [0, -.422, z], [5.31, 2.244, .145], .065);
        for (const y of [-1.164, -.511, .58]) b.box('green', [0, y, z], [5.41, .12, .243], .024);
        for (let j = -3; j <= 3; j++) {
          b.box('paint', [j * .84, -.31, z], [.139, 1.9, .248], .026);
          for (const y of [.586, -1.16]) bolt(b, [j * .84, y, z + .121], .045, .158, 'z', false);
        }
      }
      for (const x of [-2.591, 2.591]) {
        b.plate('green', [x, -.414, 0], [1.22, 2.323, .149], .07, [[0, -.586, .166]], 'x', .01);
      }
      b.ring('paint', [2.716, -1, 0], .473, .158, .097, 'x', .019);
      b.band('green', [2.76, -1, 0], .415, .033, 'x');
      for (const { u, v } of polar(8, .416)) bolt(b, [2.78, -1 + v, -u], .036, .088, 'x', false);
      b.plate('green', [2.679, .052, 0], [.988, 1.163, .102], .146, [], 'x', .023);
      for (const z of [-.427, .427]) {
        for (const y of [.486, -.019, -.357]) bolt(b, [2.728, y, z], .044, .12, 'x', false);
        for (const d of [-.09, .09]) b.box('paint', [2.75, .025, z * .55 + d], [.055, .846, .044], .019);
      }
      b.plate('zinc', [2.797, .161, 0], [.745, .35, .045], .037, [], 'x');
      b.box('ink', [2.823, .161, 0], [.012, .303, .696]);
      mark(b, '6', [2.834, .161, 0], .211, 'white', 'x');
      for (const z of [-.29, .29]) b.rod('turned', [2.836, .16, z], .021, .032, 'x', .006);
      if (b.cut) {
        for (const x of [-2.59, 2.59]) b.box('edge', [x, -.43, .611], [.092, 2.11, .018]);
      } else {
        for (const y of [-.435, .692]) b.plate('paint', [0, y, 0], [5.34, 1.31, .109], .08,
          centers.map(x => [x, 0, .404]), 'y', .009);
      }
      b.box('green', [0, -1.69, 0], [5.29, .22, 1.245], .092);
      b.box('paint', [.77, -1.92, 0], [3.4, .29, 1.18], .093);
      b.box('iron', [0, -1.561, 0], [5.4, .06, 1.373], .017);
      for (let j = -7; j <= 7; j++) bolt(b, [j * .352, -1.562, .674], .036, .1, 'z', false);
    },
  });

  add({
    ...partGuide.engine.crank, shift: [0, -.94, .12],
    move(node, angle) { node.position.y = crankY; node.rotation.x = angle; },
    draw(b) {
      for (let i = 0; i <= 6; i++) b.rod('turned', [(i - 3) * .84, 0, 0], .133, .409, 'x', .016);
      centers.forEach((x, i) => {
        const c = Math.cos(phase[i]), s = Math.sin(phase[i]);
        b.rod('turned', [x, c * throwRadius, s * throwRadius], .111, .31, 'x', .015);
        for (const sign of [-1, 1]) {
          const px = x + sign * .189;
          b.box('iron', [px, c * .103, s * .103], [.148, .748, .296], .065, [phase[i], 0, 0]);
          b.box('zinc', [px, -c * .171, -s * .171], [.178, .247, .384], .066, [phase[i], 0, 0]);
        }
      });
      b.rod('turned', [2.79, 0, 0], .149, .652, 'x', .018);
      b.rod('iron', [-2.8, 0, 0], .164, .57, 'x', .014);
      b.flange('zinc', [-2.94, 0, 0], .773, .186, holeCircle(8, .453, .086), 'x', .014);
      b.ring('iron', [-2.94, 0, 0], .82, .762, .143, 'x', .014);
      for (const { u, v, a } of polar(70, .831)) b.box('steel', [-2.94, v, -u], [.135, .044, .046], 0, [a, 0, 0]);
      for (const x of [2.811, 2.918, 3.024]) b.ring('black', [x, 0, 0], .348, .133, .087, 'x', .022);
      bolt(b, [3.114, 0, 0], .112, .21, 'x', false);
    },
  });

  add({
    ...partGuide.engine.rods, shift: [.1, -.21, 1.01], units: 6,
    move(node, angle, i) {
      const p = sliderCrank(i, angle);
      node.position.set(p.x, p.pinY, p.pinZ);
      node.rotation.x = p.tilt;
    },
    draw(b) {
      b.ring('steel', [0, 0, 0], .178, .122, .188, 'x', .013);
      b.ring('brass', [0, 0, 0], .123, .112, .191, 'x');
      b.ring('zinc', [0, rodLength, 0], .106, .066, .141, 'x', .013);
      b.box('zinc', [0, .544, 0], [.061, .83, .146], .014);
      for (const side of [-1, 1]) {
        b.box('steel', [0, .548, side * .064], [.128, .83, .031], .009);
        b.rod('iron', [0, -.038, side * .154], .032, .152, 'y', .005, 6);
      }
    },
  });

  add({
    ...partGuide.engine.pistons, shift: [0, .59, 1.54], units: 6,
    move(node, angle, i) {
      const p = sliderCrank(i, angle);
      node.position.set(p.x, p.wristY, 0);
    },
    draw(b) {
      b.lathe('alloy', [0, 0, 0], [[-.19, .265], [-.19, .314], [-.155, .325], [.269, .325],
        [.288, .316], [.288, .19], [.214, .151], [.214, 0], [.15, 0], [.15, .265]], 'y');
      b.rod('turned', [0, 0, 0], .065, .646, 'x', .006);
      for (const y of [.11, .161, .215]) b.ring('iron', [0, y, 0], .332, .322, .023, 'y', .002);
      for (const y of [.136, .187]) b.ring('turned', [0, y, 0], .328, .323, .018, 'y', .002);
    },
  });

  add({
    ...partGuide.engine.head, shift: [0, 1.04, -.37],
    draw(b) {
      const bores = centers.map(x => [x, 0, .077] as Point);
      b.plate('iron', [0, .776, 0], [5.326, 1.307, .034], .047, centers.map(x => [x, 0, .343]), 'y');
      b.plate('paint', [0, .941, 0], [5.34, 1.342, .285], .079, bores, 'y', .014);
      for (const x of centers) {
        for (const dx of [-.189, .189]) {
          b.rod('zinc', [x + dx, 1.166, 0], .042, .55, 'y', .009, 12);
          b.rod('turned', [x + dx, 1.374, 0], .111, .046, 'y', .004, 20);
          spring(b, [x + dx, 1.22, 0], 5, .083, .256, .015, 'y');
        }
      }
      for (let j = -3; j <= 3; j++) for (const side of [-1, 1]) {
        bolt(b, [j * .839, 1.082, side * .493], .052, .226, 'y', false);
      }
    },
  });

  add({
    ...partGuide.engine.cover, shift: [0, 1.689, -.414],
    draw(b) {
      b.box('charcoal', [0, 1.559, 0], [5.17, .174, 1.079], .08);
      for (const z of b.cut ? [-.492] : [-.492, .492]) b.box('black', [0, 1.315, z], [5.13, .46, .089], .037);
      if (b.cut) b.box('edge', [0, 1.53, .543], [5.026, .095, .008]);
      for (const z of [-.25, 0, .25]) b.box('iron', [0, 1.648, z], [4.993, .042, .043], .017);
      b.rod('black', [-1.923, 1.681, .128], .196, .104, 'y', .024);
      b.box('ink', [0, 1.655, 0], [1.657, .043, .56], .021);
      mark(b, '6', [0, 1.681, 0], .307, 'zinc', 'y');
    },
  });

  add({
    ...partGuide.engine.rail, shift: [0, .205, 2.36], delay: .02,
    draw(b) {
      b.rod('zinc', [0, .907, .834], .082, 4.952, 'x', .016);
      for (const x of centers) {
        b.rod('brass', [x, .907, .834], .11, .146, 'x', .011, 6);
        b.rod('steel', [x, 1.015, .834], .065, .118, 'y', .01, 6);
        b.hose('steel', [[x, 1.05, .834], [x, 1.234, .829], [x + .062, 1.318, .702],
          [x + .128, 1.313, .417], [x, 1.249, 0], [x, 1.064, 0]], .026);
        b.rod('black', [x, 1.11, 0], .064, .249, 'y');
      }
      b.rod('black', [2.49, .907, .834], .093, .214, 'x', .012, 6);
    },
  });
};
