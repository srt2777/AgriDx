import { partGuide } from '../../../../shared/section-parts';
import { bolt, capScrew, spring, type Assembly } from './parts';
import { polar, type Angle } from './tools';

export const filter: Assembly = add => {
  add({
    ...partGuide.filter.base, shift: [0, 1.165, 0], delay: .22,
    draw(b) {
      // Rounded head with two upper unions and a front boss. The head
      // silhouette and bowl lip follow LX696052. No inferred internal ducts.
      const arc: Angle | undefined = b.cut ? [0, Math.PI] : undefined;
      b.lathe('alloy', [0, 0, 0], [[1, .952], [1, 1.065], [1.026, 1.089], [1.622, 1.073],
        [1.824, .966], [1.927, .748], [1.944, .316], [1.58, .316], [1.58, .931], [1.27, .931]], 'y', 64, arc);
      b.thread('iron', [0, 1.165, 0], .943, .188, .052, -.021, 'y', arc);
      b.ring('turned', [0, 1.329, 0], .344, .247, .621, 'y', .016, arc);
      b.ring('iron', [0, 1.702, 0], .628, .293, .31, 'y', .042);
      b.ring('zinc', [0, 1.873, 0], .735, .291, .142, 'y', .012);
      for (const sign of [-1, 1]) {
        const x = sign * .52;
        b.ring('alloy', [x, 1.947, -.128], .46, .181, .415, 'y', .052);
        b.ring('zinc', [x, 2.174, -.128], .353, .175, .169, 'y', .025, undefined, 6);
        b.ring('turned', [x, 2.344, -.128], .276, .174, .24, 'y', .014);
        b.thread('steel', [x, 2.349, -.128], .274, .181, .043, .019, 'y');
        b.ring('ink', [x, 2.191, -.128], .176, .15, .047, 'y');
      }
      b.ring('alloy', [-.154, 1.701, .839], .265, .126, .677, 'z', .027);
      b.ring('steel', [-.154, 1.701, 1.143], .221, .123, .118, 'z', .021, undefined, 6);
      b.thread('iron', [-.154, 1.701, 1.094], .127, .161, .043, -.02, 'z');
    },
  });

  add({
    ...partGuide.filter.cup, shift: [-1.584, -.227, 0],
    draw(b) {
      const arc: Angle | undefined = b.cut ? [0, Math.PI] : undefined;
      b.lathe('zinc', [0, 0, 0], [[-1.624, .156], [-1.624, .683], [-1.559, .814], [-1.402, .894],
        [.791, .937], [.847, 1.025], [.954, 1.025], [1.027, .911], [1.264, .911], [1.281, .866],
        [1.357, .866], [1.364, .913], [1.444, .915], [1.444, .793], [1.25, .779],
        [-1.346, .769], [-1.461, .68], [-1.461, .156]], 'y', 72, arc);
      b.ring('steel', [0, -1.704, 0], .391, .156, .216, 'y', .024, undefined, 6);
      b.thread('iron', [0, -1.616, 0], .158, .29, .06, -.018, 'y');
      for (const { u, v, a } of polar(14, .911)) {
        if (b.cut && v < 0) continue;
        b.box('alloy', [u, -.765, -v], [.089, 1.02, .157], .034, [0, a, 0]);
      }
      b.thread('turned', [0, 1.165, 0], .912, .187, .052, .021, 'y', arc);
    },
  });

  add({
    ...partGuide.filter.core, shift: [.316, -.197, .416],
    draw(b) {
      for (const y of [-1.231, .975]) {
        b.ring('black', [0, y, 0], .747, .312, .178, 'y', .023);
        b.ring('steel', [0, y - .029, 0], .75, .735, .055, 'y', .006);
      }
      for (const { u, v, a } of polar(52, .585)) {
        if (b.cut && u > -.218 && u < .431 && v < 0) continue;
        for (const side of [-1, 1]) {
          const shift = .018 * side;
          b.box('paper', [u - Math.sin(a) * shift, -.127, -v - Math.cos(a) * shift],
            [.287, 2.097, .019], 0, [0, a - side * .145, 0]);
        }
      }
    },
  });

  add({
    ...partGuide.filter.tube, shift: [1.626, -.096, .814],
    draw(b) {
      for (let i = -5; i <= 5; i++) b.ring('zinc', [0, i * .199 - .117, 0], .404, .349, .079, 'y', .01);
      for (const { u, v } of polar(12, .378)) b.rod('steel', [u, -.123, -v], .033, 2.102, 'y', 0, 10);
    },
  });

  add({
    ...partGuide.filter.seals, shift: [-.967, .494, .972], delay: .07,
    draw(b) {
      b.band('paint', [0, 1.316, 0], .899, .044, 'y');
      b.band('rubber', [0, -1.857, 0], .188, .028, 'y');
    },
  });

  add({
    ...partGuide.filter.drain, shift: [-1.593, -1.174, 0], delay: 0,
    draw(b) {
      b.rod('zinc', [0, -1.698, 0], .124, .369, 'y', .012);
      b.thread('steel', [0, -1.709, 0], .125, .297, .06, .022, 'y');
      b.ring('steel', [0, -1.981, 0], .236, .107, .221, 'y', .026);
      b.ring('iron', [0, -2.022, 0], .127, .093, .123, 'y', .007, undefined, 6);
    },
  });
};

const bodyArc: Angle = [Math.PI * 1.229, Math.PI * 1.173];
const stroke = (angle: number) => Math.sin(angle) * .248;

export const valve: Assembly = add => {
  add({
    ...partGuide.valve.body, shift: [0, 0, -.978],
    draw(b) {
      const arc: Angle | undefined = b.cut ? bodyArc : undefined;
      for (const x of [-1.274, -.707, 0, .707, 1.274]) {
        const length = Math.abs(x) > 1 ? .276 : .314;
        b.ring('alloy', [x, 0, 0], .745, .294, length, 'x', .024, arc);
        b.ring('turned', [x, 0, 0], .318, .282, length, 'x', .006, arc);
      }
      b.ring('iron', [0, 0, 0], .854, .743, 2.898, 'x', .034, arc);
      for (const y of [-.605, -.477]) {
        if (!b.cut || y < -.55) b.box('green', [0, y, .527], [2.812, .077, .179], .023);
      }
      b.box('green', [0, -.846, 0], [3.247, .246, 1.365], .064);
      for (const x of [-1.378, 1.378]) for (const z of [-.504, .504]) bolt(b, [x, -.72, z], .093, .256, 'y');
      for (const x of [-.987, -.36, .36, .987]) {
        b.ring('iron', [x, .877, 0], .261, .126, .414, 'y', .013, b.cut ? [0, Math.PI] : undefined, 32);
      }
      for (const x of [-1.477, 1.477]) {
        b.plate('paint', [x, .029, 0], [1.445, 1.485, .129], .174,
          [[0, -.029, .338], [-.482, .49, .066], [.482, .49, .066]], 'x', .016);
      }
    },
  });

  add({
    ...partGuide.valve.spool, shift: [.792, .259, 1.115],
    move(node, a) { node.position.x = stroke(a); },
    draw(b) {
      b.rod('turned', [0, 0, 0], .114, 3.418, 'x', .016);
      for (const x of [-1.045, 0, 1.045]) {
        b.rod('steel', [x, 0, 0], .277, .411, 'x', .014);
        for (const d of [-.152, .152]) b.ring('iron', [x + d, 0, 0], .28, .267, .024, 'x');
      }
    },
  });

  add({
    ...partGuide.valve.spring, shift: [-1.32, 0, 0], delay: .09,
    move(node, a) { node.position.x = -2.568; node.scale.x = (1.001 + stroke(a)) / 1.001; },
    draw(b) {
      spring(b, [.501, 0, 0], 9, .204, .979, .029);
      b.rod('zinc', [.999, 0, 0], .263, .067, 'x', .01);
    },
  });

  add({
    ...partGuide.valve.cap, shift: [-2.126, .114, 0], delay: 0,
    draw(b) {
      b.ring('green', [-2.04, 0, 0], .408, .299, 1.123, 'x', .02, b.cut ? bodyArc : undefined);
      b.rod('iron', [-2.644, 0, 0], .422, .148, 'x', .025, 6);
      b.band('seal', [-1.639, 0, 0], .401, .033, 'x');
    },
  });

  add({
    ...partGuide.valve.fittings, shift: [0, 1.239, .018],
    draw(b) {
      for (const x of [-.987, -.36, .36, .987]) {
        b.ring('zinc', [x, 1.246, 0], .206, .114, .561, 'y', .012);
        b.ring('brass', [x, 1.175, 0], .278, .194, .174, 'y', .023, undefined, 6);
        b.band('seal', [x, 1.084, 0], .225, .029, 'y');
        b.thread('steel', [x, 1.398, 0], .207, .189, .051, .022, 'y');
      }
    },
  });

  add({
    ...partGuide.valve.coil, shift: [1.639, 0, 0], delay: .026,
    draw(b) {
      const arc: Angle | undefined = b.cut ? bodyArc : undefined;
      b.ring('black', [2.027, 0, 0], .537, .443, 1.094, 'x', .041, arc);
      for (let i = 0; i < 25; i++) b.band('winding', [1.629 + .033 * i, 0, 0], .407, .017, 'x', 32);
      b.ring('alloy', [2.019, 0, 0], .337, .214, 1.054, 'x', .014, arc);
      b.rod('zinc', [2.604, 0, 0], .521, .116, 'x', .02);
      capScrew(b, [2.668, 0, 0], .119, .29, 'x');
      b.box('wire', [1.986, .668, 0], [.594, .454, .572], .05);
      b.box('red', [1.981, .854, .269], [.37, .072, .104], .02);
      b.hose('rubber', [[2.186, .731, 0], [2.562, .728, 0], [2.702, .735, -.152], [2.852, .68, -.721]], .086);
    },
  });
};
