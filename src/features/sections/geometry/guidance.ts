import { partGuide } from '../../../../shared/section-parts';
import { capScrew, cableBoot, mark, type Assembly } from './parts';
import { polar, type Angle, type Bore, type Point } from './tools';

// The field report establishes the presence of BeiDou navigation and a
// front millimetre-wave sensor. The interiors below are teaching models.
const windowArc: Angle = [.31, Math.PI * 1.18];
const quadrants = polar(4, 1.159, Math.PI / 4);
const mounts: Bore[] = quadrants.map(({ u, v }) => [u, v, .058]);

export const navigation: Assembly = add => {
  add({
    ...partGuide.navigation.mast, shift: [0, -1.416, -.222],
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.ring('ink', [0, -.996, 0], .235, .139, 1.256, 'y', .017, arc);
      b.ring('iron', [0, -.635, 0], .381, .232, .373, 'y', .048, arc);
      b.ring('zinc', [0, -.832, 0], .347, .23, .082, 'y', .021, arc);
      b.ring('steel', [0, -1.583, 0], .345, .234, .18, 'y', .012, arc);
      b.plate('charcoal', [0, -1.746, 0], [1.464, .936, .147], .176,
        [[0, 0, .125], [-.519, 0, .091], [.519, 0, .091]], 'y', .022);
      b.ring('alloy', [0, -.412, 0], .553, .125, .109, 'y', .024, arc);
      for (const x of [-.516, .516]) b.ring('zinc', [x, -1.649, 0], .162, .096, .057, 'y', .01);
    },
  });
  add({
    ...partGuide.navigation.lower, shift: [-.658, -.999, .166],
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.lathe('charcoal', [0, 0, 0], [[-.376, .123], [-.376, .922], [-.334, 1.075], [-.164, 1.242],
        [-.051, 1.308], [.021, 1.308], [.021, 1.261], [-.035, 1.261], [-.035, 1.22], [.016, 1.22],
        [.016, 1.184], [-.203, .94], [-.228, .62], [-.228, .123]], 'y', 80, arc);
      b.ring('red', [0, .017, 0], 1.267, 1.232, .058, 'y', .009, arc, 86);
      b.ring('zinc', [0, -.019, 0], 1.312, 1.297, .042, 'y', .006, arc, 84);
      for (const { u, v } of quadrants) {
        b.ring('brass', [u, -.077, -v], .091, .057, .21, 'y', .013);
        b.thread('steel', [u, -.062, -v], .058, .13, .028, -.008, 'y');
      }
    },
  });
  add({
    ...partGuide.navigation.feed, shift: [.822, -.589, 1.079], delay: .213,
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.rod('copper', [0, -.847, 0], .022, 2.349, 'y', .005);
      b.ring('white', [0, -.959, 0], .057, .022, 1.962, 'y', .005, arc);
      b.ring('steel', [0, -1.001, 0], .072, .056, 1.851, 'y', .005, arc);
      b.ring('wire', [0, -1.127, 0], .102, .07, 1.78, 'y', .013, arc);
      b.ring('brass', [0, -.172, 0], .115, .068, .161, 'y', .012, arc);
      b.thread('turned', [0, -.161, 0], .112, .115, .035, .01, 'y', arc);
      b.rod('brass', [0, -.058, 0], .148, .071, 'y', .008, 6);
    },
  });
  add({
    ...partGuide.navigation.receiver, shift: [-.268, -.09, .608],
    draw(b) {
      b.flange('pcb', [0, -.004, 0], 1.014, .057, [[0, 0, .035]], 'y', .006);
      for (const { u, v, a, i } of polar(32, .919)) {
        b.box('chip', [u, .059, -v], [.127, .06, .078], .009, [0, a, 0]);
        for (const side of [-1, 1]) {
          b.box('turned', [u + side * Math.sin(a) * .044, .054, -v + side * Math.cos(a) * .044],
            [.098, .053, .028], .005, [0, a, 0]);
        }
        if (i % 3) b.bar('trace', [u * .73, .029, -v * .73], [u * .966, .029, -v * .966], .012, 6);
      }
      for (const { u, v } of polar(74, .999)) b.ring('brass', [u, .028, -v], .012, .006, .008, 'y', 0, undefined, 8);
      for (const x of [-.378, .378]) {
        b.box('steel', [x, .083, 0], [.543, .124, .743], .027);
        b.box('zinc', [x, .148, 0], [.411, .018, .611], .008);
      }
      for (const { u, v } of polar(4, .733, Math.PI / 4)) b.rod('brass', [u, .113, -v], .064, .182, 'y', .01);
    },
  });
  add({
    ...partGuide.navigation.patch, shift: [0, .812, .038],
    draw(b) {
      b.rod('winding', [0, .217, 0], .894, .049, 'y', .015, 76);
      b.plate('ceramic', [0, .339, 0], [1.166, 1.166, .187], .119, [[.129, 0, .049]], 'y', .019);
      b.plate('brass', [0, .445, 0], [1.025, 1.025, .023], .062, [[.129, 0, .045]], 'y', .005);
      b.rod('turned', [.129, .397, 0], .039, .182, 'y', .01);
      mark(b, 'N', [0, .47, -.312], .145, 'ink', 'y');
    },
  });
  add({
    ...partGuide.navigation.radome, shift: [0, 1.67, -.532], delay: .01,
    draw(b) {
      const arc = b.cut ? windowArc : undefined;
      b.lathe('enamel', [0, 0, 0], [[.033, 1.211], [.033, 1.311], [.102, 1.367],
        [.241, 1.334], [.396, 1.206], [.52, .973], [.612, .713], [.667, .372], [.677, 0],
        [.575, 0], [.566, .354], [.524, .619], [.432, .897], [.323, 1.091], [.211, 1.171]], 'y', 88, arc);
      b.ring('ink', [0, .058, 0], 1.358, 1.312, .062, 'y', .008, arc, 76);
      b.flange('zinc', [0, .046, 0], 1.231, .04, [[0, 0, 1.048], ...mounts], 'y', .004);
      for (const { u, v } of quadrants) capScrew(b, [u, .067, -v], .048, .185, 'y');
    },
  });
};

const holes: Bore[] = [-1.725, 1.725].flatMap(x => [-1.141, 1.141].map(y => [x, y, .088] as Bore));
const studs: Point[] = holes.map(([x, y]) => [x, y, .555]);

export const radar: Assembly = add => {
  add({
    ...partGuide.radar.carrier, shift: [0, -.296, -1.594],
    draw(b) {
      b.plate('zinc', [0, .026, -1.085], [4.406, 2.897, .152], .265,
        [...holes, [0, 0, .872], [-1.372, 0, .226], [1.372, 0, .226]], 'z', .022);
      b.plate('iron', [0, -1.461, -1.453], [4.4, 1.134, .164], .158, [[-1.711, 0, .145], [1.711, 0, .145]], 'y', .028);
      for (const x of [-2.086, 2.086]) {
        b.plate('iron', [x, -.669, -1.454], [1.001, 1.443, .093], .136, [[0, 0, .165]], 'x', .017);
        b.ring('brass', [x, -.669, -1.454], .238, .155, .142, 'x', .023);
      }
      for (const [x, y] of holes) b.ring('rubber', [x, y, -.843], .184, .089, .323, 'z', .026);
    },
  });
  add({
    ...partGuide.radar.sink, shift: [-.295, -.049, -.81],
    draw(b) {
      b.plate('iron', [0, 0, -.427], [3.846, 2.674, .249], .244, holes, 'z', .029);
      for (let i = -8; i <= 8; i++) b.box('black', [i * .172, 0, -.694], [.074, 2.356, .341], .031);
      for (const [x, y] of holes) {
        b.ring('turned', [x, y, -.596], .172, .087, .108, 'z', .014);
        b.thread('steel', [x, y, -.461], .088, .217, .052, -.012);
        b.ring('zinc', [x, y, -.038], .146, .092, .52, 'z', .015);
      }
      for (const x of [-1.856, 1.856]) b.box('iron', [x, 0, -.022], [.131, 1.928, .602], .021);
      for (const y of [-1.265, 1.265]) b.box('iron', [0, y, -.022], [3.091, .13, .602], .03);
    },
  });
  add({
    ...partGuide.radar.processor, shift: [-.442, 1.139, -.087],
    draw(b) {
      b.plate('pcb', [0, 0, -.185], [3.113, 2.246, .075], .099, [], 'z', .006);
      b.box('cyan', [0, 0, -.268], [1.903, 1.579, .083], .032);
      for (const x of [-.79, .206, 1.046]) {
        b.box('chip', [x, .078, -.085], [.584, .684, .118], .012);
        b.box('zinc', [x, .074, -.012], [.546, .642, .038], .019);
        for (const side of [-1, 1]) for (let n = -5; n <= 5; n++) {
          b.box('turned', [x + side * .314, .077 + n * .058, -.105], [.096, .024, .052], .006);
        }
      }
      for (const side of [-1, 1]) for (let i = -6; i <= 6; i++) {
        b.box('ceramic', [i * .212, side * .796, -.091], [.122, .185, .107], .016);
        for (const dy of [-.099, .099]) b.box('steel', [i * .212, side * .796 + dy, -.098], [.1, .039, .096], .005);
      }
    },
  });
  add({
    ...partGuide.radar.patches, shift: [.367, -.089, 1.056],
    draw(b) {
      b.plate('magnet', [0, 0, .102], [3.12, 2.21, .074], .088, [], 'z', .01);
      b.plate('pcb', [0, 0, .153], [3.089, 2.182, .021], .074);
      b.box('chip', [0, -.648, .202], [.56, .528, .078], .019);
      b.box('alloy', [0, -.648, .25], [.353, .322, .018], .007);
      for (let i = 0; i < 7; i++) {
        const x = (i - 3) * .403;
        b.box('brass', [x, .413, .169], [.027, 1.122, .009]);
        for (let j = 0; j < 6; j++) b.box('brass', [x, -.108 + j * .208, .176], [.167, .116, .016], .006);
        const path: Point[] = [[x, -.155, .172], [x, -.249 - .025 * Math.abs(i - 3), .172],
          [x * .179, -.381 - .046 * Math.abs(i - 3), .172], [x * .165, -.546, .172]];
        for (let k = 1; k < path.length; k++) b.bar('copper', path[k - 1], path[k], .012, 8);
      }
      for (const side of [-1, 1]) {
        for (let i = -8; i <= 8; i++) b.ring('brass', [side * 1.452, i * .119, .178], .036, .014, .029, 'z', .002, undefined, 12);
        for (const x of [.492, .766, 1.04, 1.312]) b.box('steel', [side * x, -.72, .209], [.151, .249, .093], .012);
      }
    },
  });
  add({
    ...partGuide.radar.face, shift: [1.627, -.29, 2.241], delay: .032,
    draw(b) {
      for (const y of [-1.113, 1.113]) b.box('seal', [0, y, .28], [3.18, .086, .072], .026);
      for (const x of [-1.592, 1.592]) b.box('seal', [x, 0, .28], [.091, 2.171, .071], .028);
      if (b.cut) {
        for (const side of [-1, 1]) {
          const x = side * 1.698;
          b.plate('ink', [x, 0, .42], [.48, 2.694, .272], .097,
            holes.filter(h => h[0] * side > 0).map(([u, v, r]) => [u - x, v, r]), 'z', .026);
          b.box('edge', [x - side * .257, 0, .418], [.026, 2.652, .249], .006);
        }
        for (const y of [-1.201, 1.201]) {
          b.box('ink', [0, y, .42], [2.882, .298, .272], .032);
          b.box('edge', [0, y * .877, .42], [2.844, .028, .237], .008);
        }
      } else {
        b.plate('black', [0, 0, .418], [3.869, 2.694, .265], .242, holes, 'z', .047);
        b.box('ink', [0, 0, .573], [3.227, 2.321, .12], .056);
      }
      for (const at of studs) capScrew(b, at, .077, 1.179);
    },
  });
  add({
    ...partGuide.radar.loom, shift: [1.567, -.456, -.568], delay: .164,
    draw(b) {
      cableBoot(b, [2.127, 0, -.129], .162, 'x');
      b.hose('wire', [[1.878, 0, -.129], [2.448, 0, -.129], [2.646, -.147, -.172],
        [2.701, -.617, -.439], [2.529, -.945, -1.012]], .116, 43, 16);
      b.ring('zinc', [1.956, 0, -.129], .25, .148, .123, 'x', .013, undefined, 6);
    },
  });
};
