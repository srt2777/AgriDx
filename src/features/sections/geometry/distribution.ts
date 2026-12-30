import { partGuide } from '../../../../shared/section-parts';
import { bolt, mark, type Assembly } from './parts';
import type { Finish, Point, Tools } from './tools';

// OMAL249104, 220B-9, LX550957. Relative positions are for comparing the
// layout with the page, looking squarely at the open unit with +Y upwards.
// Relay internals are a teaching illustration. No pin map or conductor routes.
const terminals: [number, number, number, number][] = [
  [-1.52, 1.395, .62, .43], [-1.49, .768, .68, .68],
  [-.65, .675, .62, .43], [-.133, 1.397, .68, .68],
  [-.12, -.639, .68, .68], [-.12, -1.408, .68, .68],
  [1.215, 1.452, .68, .244], [1.215, 1.196, .68, .244], [1.215, .94, .68, .244],
  [1.122, .745, .498, .16], [1.83, 1.55, .44, .44],
  [-1.26, -.299, .172, .492], [-.966, -.207, .244, .683],
  [-1.558, -.723, .681, .23], [-.837, -.76, .546, .17], [-1.384, -1.08, 1.04, .28],
  [.022, .672, .24, .685], [.693, -1.006, .279, 1.05],
  ...[.374, .2, .026, -.148].map(y => [.612, y, .504, .164] as [number, number, number, number]),
];

function blade(b: Tools, y: number, label: string, finish: Finish) {
  const x = 1.215;
  for (const d of [-.18, .18]) {
    b.box('brass', [x + d, y, .226], [.097, .034, .447], .008);
    b.box('steel', [x + d, y, .553], [.088, .067, .028], .004);
  }
  b.box(finish, [x, y, .435], [.609, .19, .242], .029);
  b.box(finish, [x, y, .51], [.653, .218, .055], .022);
  b.box('ink', [x, y, .556], [.35, .172, .016], .008);
  mark(b, label, [x, y, .568], .12);
}

function relay(b: Tools, x: number, y: number, id: string, open = false) {
  b.box('wire', [x, y, .386], [.636, .637, .279], .038);
  if (open && b.cut) {
    b.box('charcoal', [x, y - .266, .718], [.625, .095, .435], .016);
    b.box('charcoal', [x, y + .266, .718], [.625, .095, .435], .016);
    b.rod('iron', [x - .087, y, .713], .083, .366, 'y', .008);
    for (let i = -8; i <= 8; i++) {
      b.band('winding', [x - .087, y + i * .0184, .713], .138, .0098, 'y', 28);
    }
    for (const d of [-1, 1]) {
      b.rod('ink', [x - .087, y + d * .174, .713], .154, .034, 'y', .003);
      b.box('brass', [x + .181, y + d * .145, .723], [.055, .103, .085], .009);
      b.rod('turned', [x + .181, y + d * .083, .723], .041, .022, 'y', .002);
    }
    mark(b, id, [x, y - .264, .94], .074);
  } else {
    b.box('charcoal', [x, y, .713], [.621, .613, .526], .032);
    mark(b, id, [x, y + .055, .978], .15);
    b.box('zinc', [x, y - .115, .98], [.385, .014, .014]);
    for (const d of [-1, 1]) b.box('black', [x + d * .317, y, .644], [.034, .352, .455], .009);
  }
}

export const distribution: Assembly = add => {
  add({
    ...partGuide.distribution.tray, shift: [0, 0, -.75],
    draw(b) {
      b.plate('wire', [0, 0, -.222], [4.68, 4.161, .507], .308, [[0, 0, .129]], 'z', .033);
      b.ring('iron', [0, 0, .056], .157, .121, .17, 'z', .013);
      for (const d of [-1, 1]) {
        b.box('rubber', [0, d * 1.944, .079], [4.21, .082, .109], .037);
        b.box('black', [0, d * 2.014, .15], [4.429, .114, .266], .052);
        b.box('black', [d * 2.273, 0, .15], [.114, 3.926, .266], .053);
        for (const y of [-.774, .774]) {
          b.box('rubber', [d * 2.342, y, .024], [.238, .756, .583], .059);
          for (const v of [-.32, 0, .32]) b.box('charcoal', [d * 2.358, y + v, .215], [.303, .047, .35], .016);
        }
      }
      for (const [x, y, w, h] of terminals) {
        b.box('iron', [x, y, .135], [w, h, .248], .019);
        b.box('ink', [x, y, .254], [w - .038, h - .038, .042], .015);
        for (const d of [-1, 1]) {
          const pin: Point = [x + (w > h ? w * .27 * d : 0), y + (w <= h ? h * .27 * d : 0), .277];
          b.box('brass', pin, w > h ? [.092, .018, .014] : [.018, .092, .014]);
        }
      }
      mark(b, 'PLB-U', [-1.262, -1.577, .039], .184, 'zinc');
    },
  });
  add({
    ...partGuide.distribution.starterFuse, shift: [.658, 1.137, 1.688], delay: 0,
    draw(b) { blade(b, 1.452, 'F18', 'paint'); },
  });
  add({
    ...partGuide.distribution.ecuFuse, shift: [1.353, .362, 1.298], delay: .04,
    draw(b) { blade(b, 1.196, 'F19', 'paint'); },
  });
  add({
    ...partGuide.distribution.k02, shift: [-1.238, .182, 1.42], delay: .035,
    draw(b) { relay(b, -1.49, .768, 'K02', true); },
  });
  add({
    ...partGuide.distribution.k08, shift: [-.285, 1.039, 1.656], delay: .109,
    draw(b) { relay(b, -.133, 1.397, 'K08'); },
  });
  add({
    ...partGuide.distribution.other, shift: [-.932, -.829, .813], delay: .34,
    draw(b) {
      for (const [x, y, tag] of [[-.12, -.639, 'K11'], [-.12, -1.408, 'K12']] as const) relay(b, x, y, tag);
      blade(b, .94, 'F20', 'paint');
      for (const [i, hue] of [[9, 'ceramic'], [11, 'red'], [12, 'cap'], [13, 'cap'], [14, 'red'],
        [16, 'paint'], [17, 'charcoal'], [18, 'blue'], [19, 'blue'], [20, 'blue'], [21, 'blue']] as const) {
        const [x, y, w, h] = terminals[i];
        b.box(hue, [x, y, .37], [w - .024, h - .024, .25], .022);
        for (const d of [-1, 1]) b.box('steel', [x + (w > h ? w * .36 * d : 0), y + (w <= h ? h * .36 * d : 0), .496], [.045, .045, .008]);
      }
    },
  });
  add({
    ...partGuide.distribution.main, shift: [0, 0, -.75],
    draw(b) {
      for (const [x, label] of [[1.179, 'F22'], [1.741, 'F23']] as const) {
        b.box('ink', [x, -.941, .174], [.552, 1.572, .304], .047);
        b.box('copper', [x, -.941, .354], [.286, 1.437, .087], .028);
        b.box('charcoal', [x, -.941, .497], [.474, .597, .297], .039);
        mark(b, label, [x, -.941, .649], .14);
        for (const d of [-.486, .486]) bolt(b, [x, -.941 + d, .409], .083, .317);
      }
    },
  });
};
