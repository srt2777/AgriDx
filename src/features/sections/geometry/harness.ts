import { partGuide } from '../../../../shared/section-parts';
import { capScrew, mark, type Assembly } from './parts';
import { polar, tau, type Angle, type Bore, type Finish, type Point } from './tools';

const contacts = polar(6, .355, Math.PI / 6);
const colours: Finish[] = ['white', 'blue', 'cap', 'red', 'white', 'blue'];
const sockets: Bore[] = contacts.map(({ u, v }) => [u, v, .107]);
const cut: Angle = [Math.PI * 1.27, Math.PI * 1.13];

export const harness: Assembly = add => {
  add({
    ...partGuide.harness.conduit, shift: [-1.288, -.116, -.642],
    draw(b) {
      const arc = b.cut ? cut : undefined;
      b.ring('wire', [-2.246, 0, 0], .335, .279, 1.177, 'x', .016, arc);
      for (let i = 0; i < 11; i++) b.ring('seal', [-2.789 + i * .101, 0, 0], .38, .322, .066, 'x', .019, arc);
      b.ring('iron', [-1.786, 0, 0], .399, .365, .097, 'x', .008, arc);
      b.lathe('rubber', [0, 0, 0], [[-1.697, .309], [-1.697, .445], [-1.636, .473],
        [-1.087, .601], [-1.054, .647], [-.858, .647], [-.858, .535],
        [-1.135, .508], [-1.488, .363]], 'x', 58, arc);
      for (let i = 0; i < 5; i++) b.ring('wire', [-1.593 + i * .105, 0, 0], .535 + .023 * i, .437 + .022 * i, .069, 'x', .021, arc);
    },
  });

  add({
    ...partGuide.harness.cores, shift: [-.614, 1.111, .602],
    draw(b) {
      for (const { u, v, i, a } of contacts) {
        const route: Point[] = [[-3.204, v * .459, -u * .459], [-2.568, v * .459, -u * .459],
          [-1.793, v * .459, -u * .459], [-1.448, v * .613, -u * .613],
          [-.991, v, -u], [-.779, v, -u], [-.458, v, -u]];
        b.hose(colours[i], route, .076, 29, 12);
        for (const { u: h, v: k } of polar(7, .032, a)) {
          b.rod('copper', [-.357, v + k, -u + h], .014, .247, 'x', .004, 8);
          b.rod('copper', [-3.282, v * .459 + k, -u * .459 + h], .014, .202, 'x', .005, 8);
        }
        for (const x of [-.359, -3.269]) {
          const near = x > -1;
          b.rod('copper', [x, near ? v : v * .459, near ? -u : -u * .459], .021, .237, 'x', 0, 8);
        }
      }
    },
  });

  add({
    ...partGuide.harness.gland, shift: [-.643, -.834, .65],
    draw(b) {
      b.flange('ceramic', [-.33, 0, 0], .526, .12, sockets, 'x', .011);
      for (const { u, v } of contacts) {
        b.ring('orange', [-.552, v, -u], .103, .075, .317, 'x', .007);
        for (const x of [-.653, -.58, -.507]) b.band('red', [x, v, -u], .101, .016, 'x', 23);
      }
      if (!b.cut) b.flange('charcoal', [.169, 0, 0], .531, .847, sockets, 'x', .008);
      else for (const { u, v } of contacts) {
        b.ring('charcoal', [.161, v, -u], .138, .11, .827, 'x', .008, cut);
      }
      b.rod('seal', [.16, 0, 0], .161, .86, 'x', .012);
      b.flange('ceramic', [.606, 0, 0], .538, .091, sockets, 'x', .007);
    },
  });

  add({
    ...partGuide.harness.terminals, shift: [.539, .566, 1.326], delay: .08,
    draw(b) {
      for (const { u, v } of contacts) {
        b.ring('brass', [-.206, v, -u], .098, .051, .251, 'x', .009, b.cut ? cut : undefined, 23);
        for (const x of [-.26, -.163]) b.band('turned', [x, v, -u], .095, .01, 'x', 18);
        b.lathe('brass', [0, v, -u], [[-.08, 0], [-.08, .086], [.115, .086], [.136, .098],
          [.189, .098], [.208, .073], [.457, .073], [.488, .055], [1.357, .055], [1.399, .025],
          [1.399, 0]], 'x', 26);
        b.ring('steel', [.347, v, -u], .091, .07, .155, 'x', .008, undefined, 18);
      }
    },
  });

  add({
    ...partGuide.harness.barrel, shift: [-.267, 1.379, -1.058], delay: .19,
    draw(b) {
      const arc = b.cut ? cut : undefined;
      b.ring('iron', [-.079, 0, 0], .619, .535, 1.576, 'x', .034, arc);
      b.ring('zinc', [-.725, 0, 0], .695, .615, .207, 'x', .026, arc);
      b.ring('black', [.471, 0, 0], .774, .614, .869, 'x', .036, arc, 78);
      b.ring('cap', [.021, 0, 0], .724, .618, .109, 'x', .019, arc);
      b.ring('turned', [.872, 0, 0], .766, .615, .081, 'x', .013, arc);
      b.ring('seal', [.987, 0, 0], .609, .537, .629, 'x', .018, arc);
      for (const { a, u, v } of polar(54, .771)) {
        if (b.cut && a < cut[0] && a > cut[0] + cut[1] - tau) continue;
        b.bar('charcoal', [.122, v, -u], [.789, v, -u], .029, 6);
      }
      b.box('ink', [.936, .624, 0], [.444, .092, .114], .017);
    },
  });

  add({
    ...partGuide.harness.socket, shift: [1.926, -.232, -.019], delay: 0,
    draw(b) {
      const bores: Bore[] = [-.719, .719].flatMap(u => [-.719, .719].map(v => [u, v, .075] as Bore));
      b.plate('iron', [1.662, 0, 0], [1.851, 1.851, .229], .165, [...bores, [0, 0, .535]], 'x', .016);
      for (const [u, v] of bores.slice(0, 3)) capScrew(b, [1.779, v, -u], .061, .394, 'x');
      const arc = b.cut ? cut : undefined;
      b.ring('zinc', [1.246, 0, 0], .701, .618, .619, 'x', .027, arc);
      b.ring('rubber', [1.465, 0, 0], .743, .69, .102, 'x', .015, arc);
      b.flange('seal', [1.773, 0, 0], .534, .421, sockets, 'x', .009);
      b.ring('alloy', [1.896, 0, 0], .599, .535, .238, 'x', .029);
      for (const { u, v } of contacts) {
        b.ring('brass', [1.469, v, -u], .092, .058, .796, 'x', .007, arc, 24);
        b.rod('brass', [1.974, v, -u], .085, .258, 'x', .012, 20);
        b.ring('turned', [2.194, v, -u], .079, .052, .226, 'x', .008, undefined, 21);
      }
      b.box('ink', [1.79, 0, .754], [.031, .277, .606], .011);
      mark(b, 'X', [1.809, 0, .754], .146, 'white', 'x');
    },
  });
};
