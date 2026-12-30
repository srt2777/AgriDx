import { partGuide } from '../../../../shared/section-parts';
import { bolt, capScrew, holeCircle, spring, spin, teeth, type Assembly } from './parts';
import { half, polar, type Angle } from './tools';

const reveal: Angle = [Math.PI * 1.201, Math.PI * 1.233];

export const starter: Assembly = add => {
  add({
    ...partGuide.starter.case, shift: [-1.484, 0, .004],
    draw(b) {
      const arc = b.cut ? reveal : undefined;
      b.ring('charcoal', [-.517, 0, 0], .963, .889, 2.958, 'x', .027, arc, 68);
      b.flange('alloy', [-2.098, 0, 0], .992, .217, [[0, 0, .212]], 'x', .026);
      b.rod('iron', [-2.203, 0, 0], .327, .228, 'x', .038);
      for (const x of [-1.838, .807]) b.ring('iron', [x, 0, 0], .989, .951, .104, 'x', .013, arc);
      for (const { a } of polar(6, 1)) {
        if (b.cut && a > 0 && a < 3.862) continue;
        b.ring('magnet', [-.158, 0, 0], .891, .751, 1.846, 'x', .023, [a - .392, .784], 9);
      }
    },
  });

  add({
    ...partGuide.starter.armature, shift: [.056, -.594, .96], move: spin('x', 1.36),
    draw(b) {
      b.rod('turned', [.054, 0, 0], .172, 4.481, 'x', .017);
      b.rod('zinc', [-.17, 0, 0], .592, 1.515, 'x', .023, 54);
      for (const { a, u, v } of polar(20, .616)) {
        b.box('copper', [-.169, v, -u], [1.822, .093, .082], .032, [a, 0, 0]);
        b.ring('winding', [-1.485, 0, 0], .398, .172, .509, 'x', .009, [a, .282], 4);
        for (const side of [-1, 1]) {
          const x = -.169 + .882 * side;
          b.hose('winding', [[x - side * .084, v, -u], [x, v, -u], [x + side * .109, v * .79, -u * .79],
            [x + side * .067, v * .421, -u * .421]], .037, 9, 6);
        }
      }
      for (const x of [-.863, .526]) b.band('brass', [x, 0, 0], .656, .03, 'x');
    },
  });

  add({
    ...partGuide.starter.brushes, shift: [-.666, -.442, 1.236],
    draw(b) {
      b.ring('iron', [-1.83, 0, 0], .889, .361, .101, 'x', .017);
      for (const { a, u, v } of polar(4, .6, .194)) {
        b.box('brass', [-1.509, v, -u], [.351, .264, .273], .02, [a, 0, 0]);
        b.box('chip', [-1.509, v * .746, -u * .746], [.271, .184, .099], .012, [a, 0, 0]);
        b.bar('steel', [-1.536, v * 1.163, -u * 1.163], [-1.843, v * 1.31, -u * 1.31], .044);
      }
    },
  });

  add({
    ...partGuide.starter.switch, shift: [.128, 1.102, -.436], delay: .037,
    draw(b) {
      const arc = b.cut ? reveal : undefined;
      b.ring('zinc', [.297, 1.318, 0], .439, .377, 1.728, 'x', .019, arc);
      b.rod('black', [-.697, 1.318, 0], .427, .341, 'x', .048);
      b.rod('steel', [1.126, 1.318, 0], .405, .165, 'x', .037);
      b.rod('iron', [.515, 1.318, 0], .119, 1.924, 'x', .014);
      for (const z of [-.221, .221]) {
        b.rod('copper', [-1.031, 1.318, z], .059, .371, 'x', .009);
        b.thread('copper', [-1.145, 1.318, z], .061, .117, .034, .012, 'x');
        b.rod('brass', [-.973, 1.318, z], .113, .13, 'x', .011, 6);
      }
      for (let j = 0; j <= 21; j++) b.band('copper', [-.447 + .043 * j, 1.318, 0], .331, .023, 'x', 29);
      spring(b, [.782, 1.318, 0], 6, .191, .496, .026);
      b.hose('wire', [[-.936, 1.325, -.224], [-1.437, 1.261, -.221],
        [-1.845, .981, -.23], [-2.128, .688, -.23]], .081);
      b.bar('zinc', [1.481, 1.32, 0], [1.36, .321, 0], .068);
    },
  });

  add({
    ...partGuide.starter.mount, shift: [1.176, 0, -.113],
    draw(b) {
      b.ring('alloy', [1.026, 0, 0], .991, .227, .208, 'x', .027);
      b.ring('zinc', [1.678, 0, 0], .827, .638, 1.14, 'x', .026, reveal);
      b.ring('alloy', [2.283, 0, 0], .656, .193, .199, 'x', .026);
      for (const y of [-.751, .851]) {
        b.plate('alloy', [1.218, y, 0], [2.049, .426, .174], .126,
          [[-.835, 0, .092], [.835, 0, .092]], 'x', .016);
      }
      for (const { u, v } of polar(5, .886, .471)) bolt(b, [1.136, v, -u], .063, .454, 'x');
    },
  });

  add({
    ...partGuide.starter.pinion, shift: [1.202, .269, 1.484],
    move: spin('x', 1.36),
    draw(b) {
      b.ring('iron', [1.394, 0, 0], .372, .173, .38, 'x', .035);
      b.ring('turned', [1.55, 0, 0], .312, .174, .341, 'x', .015);
      teeth(b, [1.93, 0, 0], 11, .369, .123, .419, .181);
    },
  });
};

export const cooling: Assembly = add => {
  add({
    ...partGuide.cooling.radiator, shift: [0, 0, -1.036],
    draw(b) {
      for (const y of [-1.546, 1.546]) {
        b.box('black', [0, y, -.776], [4.914, .336, .658], .109);
        b.box('zinc', [0, .891 * y, -.776], [4.822, .071, .697], .019);
      }
      for (const x of [-2.332, 2.332]) b.box('alloy', [x, 0, -.776], [.134, 2.974, .666], .035);
      for (let i = -21; i <= 21; i++) {
        const x = i * .104;
        b.box('alloy', [x, 0, -.767], [.055, 2.692, .493], .011);
      }
      for (let i = -43; i <= 43; i++) {
        b.box('zinc', [0, i * .03, -.746], [4.505, .008, .545]);
      }
      b.rod('iron', [1.372, 1.812, -.767], .218, .284, 'y', .027);
      b.rod('cap', [1.372, 1.943, -.767], .255, .126, 'y', .031, 12);
      for (const x of [-2.16, 2.16]) for (const y of [-1.552, 1.552]) bolt(b, [x, y, -.429], .062, .223, 'z', false);
    },
  });

  add({
    ...partGuide.cooling.guard, shift: [-.133, .395, 2.035], delay: .024,
    draw(b) {
      const arc: Angle | undefined = b.cut ? [half, Math.PI] : undefined;
      b.ring('charcoal', [0, 0, -.021], 1.541, 1.407, .669, 'z', .031, arc, 72);
      for (const y of [-1.251, 1.251]) {
        b.plate('iron', [-1.638, y, -.34], [1.251, .185, .127], .074, [[-.519, 0, .05]]);
        if (!b.cut) b.plate('iron', [1.638, y, -.34], [1.251, .185, .127], .074, [[.519, 0, .05]]);
      }
      for (let i = 0; i < 8; i++) {
        const x = -2.189 + .091 * i;
        b.rod('iron', [x, 0, -.295], .014, 2.523, 'y', 0, 7);
      }
      for (let i = -13; i <= 13; i++) b.rod('iron', [-1.889, .094 * i, -.295], .012, .639, 'x', 0, 7);
    },
  });

  add({
    ...partGuide.cooling.fan, shift: [.194, .002, .627], move: spin('z', 1.38),
    draw(b) {
      b.flange('seal', [0, 0, 0], .519, .311, [[0, 0, .182], ...holeCircle(6, .361, .052)], 'z', .015);
      for (const { a } of polar(9, 1)) b.blade('seal', a, .461, 1.365);
      for (const [x, y] of holeCircle(6, .361, 0)) bolt(b, [x, y, .156], .051, .269, 'z', false);
    },
  });

  add({
    ...partGuide.cooling.clutch, shift: [.113, 0, 1.482],
    draw(b) {
      b.rod('turned', [0, 0, .412], .17, 1.198, 'z', .015);
      b.ring('alloy', [0, 0, .572], .455, .167, .47, 'z', .024, b.cut ? [half, 1.5 * Math.PI] : undefined);
      for (const { a, u, v } of polar(24, .475)) {
        if (b.cut && a < half) continue;
        b.box('steel', [u, v, .579], [.126, .039, .467], .016, [0, 0, a]);
      }
      for (const z of [.881, .943]) b.ring('black', [0, 0, z], .262, .165, .049, 'z', .008);
      capScrew(b, [0, 0, 1.012], .071, .246);
    },
  });

  add({
    ...partGuide.cooling.pipes, shift: [.849, .261, .593],
    draw(b) {
      for (const d of [-1, 1]) {
        const x = 1.909 * d;
        b.hose('rubber', [[x, 1.544 * d, -.784], [x, 1.544 * d, .089], [1.816 * d, 1.401 * d, .492],
          [1.722 * d, 1.134 * d, .721], [1.721 * d, 1.035 * d, 1.243]], .159, 31, 16);
        b.ring('steel', [x, 1.544 * d, -.266], .183, .153, .133, 'z', .007);
        b.rod('steel', [x, 1.544 * d + .167, -.266], .048, .231, 'x', .007);
        capScrew(b, [x + .114, 1.544 * d + .167, -.266], .032, .149, 'x', false);
      }
    },
  });
};
