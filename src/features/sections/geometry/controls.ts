import { partGuide } from '../../../../shared/section-parts';
import { capScrew, mark, type Assembly } from './parts';
import { half, polar, type Point } from './tools';

export const consoleUnit: Assembly = add => {
  add({
    ...partGuide.console.glass, shift: [0, .327, -1.337],
    draw(b) {
      b.box('glass', [0, 1.048, -1.17], [5.04, 2.863, .035], 0, [-.103, 0, 0]);
      for (const x of [-2.521, 2.521]) {
        if (b.cut && x > 0) continue;
        b.box('seal', [x, .179, -1.083], [.102, 4.402, .161], .048, [-.103, 0, 0]);
        b.box('green', [x * 1.029, .181, -1.083], [.146, 4.401, .188], .033, [-.103, 0, 0]);
        b.box('glass', [x, .599, -.396], [.023, 3.663, 1.298]);
        for (const y of [.957, 1.293]) b.rod('black', [x, y, -.883], .083, .412, 'z', .016);
        b.bar('rubber', [x, .956, -.709], [x, 1.325, -.709], .067);
      }
      b.box('wire', [0, 2.459, -1.34], [5.282, .141, .179], .055);
      b.box('green', [0, 2.565, -1.34], [5.383, .123, .396], .055);
      b.bar('ink', [-1.873, -.232, -1.091], [-.351, .192, -1.14], .027);
      b.bar('wire', [-1.16, .076, -1.12], [.643, .363, -1.143], .034);
    },
  });

  add({
    ...partGuide.console.frame, shift: [0, -.861, -.277],
    draw(b) {
      b.box('black', [0, -1.941, -.065], [5.119, .243, 2.406], .092);
      for (let j = -11; j <= 11; j++) b.box('rubber', [j * .212, -1.806, -.05], [.068, .055, 2.152], .019);
      b.box('charcoal', [-.471, -.664, -.732], [3.971, 1.316, .662], .119);
      b.box('black', [-.482, .016, -.729], [3.94, .15, .684], .064);
      b.box('iron', [1.88, -.763, -.223], [.951, 2.149, 1.503], .092);
      b.plate('black', [1.885, .294, -.216], [.986, 1.62, .121], .197, [[0, -.338, .169]], 'y', .013);
      for (const x of [1.553, 2.199]) for (const z of [-.85, .365]) capScrew(b, [x, .361, z], .043, .207, 'y');
    },
  });

  add({
    ...partGuide.console.steering, shift: [-.285, .601, 1.296],
    draw(b) {
      const tilt = -.702;
      const frame = (x: number, y: number, z: number): Point => [x - .721, .478 + y * Math.cos(tilt) - z * Math.sin(tilt),
        .743 + z * Math.cos(tilt) + y * Math.sin(tilt)];
      b.bar('black', frame(0, 0, -1.668), frame(0, 0, -.234), .188, 32);
      b.bar('zinc', frame(0, 0, -.39), frame(0, 0, -.057), .136, 26);
      const rim = polar(48, .967).map(({ u, v }) => frame(u, v, 0));
      b.hose('rubber', rim, .089, 86, 14, true);
      for (const { u, v, a } of polar(3, .927, half / 3)) {
        b.bar('wire', frame(0, 0, -.077), frame(u, v, 0), .077, 16);
        b.bar('iron', frame(.206 * u, .206 * v, .001), frame(.864 * u, .864 * v, .072), .034, 12);
        b.ball('seal', frame(u, v, .004), .109, [1, .953, .889]);
        if (a > 4) b.bar('green', frame(u * .324, v * .324, -.008), frame(u * .663, v * .663, .09), .036);
      }
      b.bar('black', frame(0, 0, -.206), frame(0, 0, .144), .274, 36);
      b.bar('cap', frame(0, 0, .146), frame(0, 0, .159), .199, 32);
      b.bar('green', frame(0, 0, .16), frame(0, 0, .167), .168, 32);
      b.bar('black', frame(-.157, 0, -.592), frame(-.707, .173, -.502), .035);
      b.bar('wire', frame(-.653, .158, -.51), frame(-.884, .201, -.47), .08);
    },
  });

  add({
    ...partGuide.console.lever, shift: [1.12, .764, .527], delay: .047,
    move(node, angle) { node.position.set(1.884, .49, .115); node.rotation.x = .166 * Math.sin(angle); },
    draw(b) {
      b.ball('turned', [0, 0, 0], .165);
      b.bar('turned', [0, -.257, 0], [0, .701, 0], .062);
      for (let i = 0; i < 5; i++) b.band('seal', [0, .021 + .054 * i, 0], .218 - i * .032, .042, 'y');
      b.box('wire', [0, .742, .079], [.341, .517, .367], .139, [.264, 0, 0]);
      b.box('orange', [0, .981, .128], [.314, .116, .317], .047, [.264, 0, 0]);
      b.rod('red', [-.17, .81, .124], .067, .066, 'x', .019);
      b.box('iron', [0, .767, .267], [.243, .175, .067], .032);
      for (const side of [-1, 1]) mark(b, side > 0 ? '+' : '-', [.063 * side, .767, .302], .08);
    },
  });

  add({
    ...partGuide.console.screen, shift: [.252, .502, 1.007],
    draw(b) {
      b.box('ink', [.995, .533, -.583], [.984, .831, .214], .083);
      b.box('lens', [.994, .582, -.463], [.821, .535, .043], .021);
      mark(b, 'N', [.77, .58, -.431], .251, 'cyan');
      for (let j = 0; j < 5; j++) {
        b.box(j === 4 ? 'cap' : 'cyan', [1.009 + j * .071, .514 + j * .022, -.435], [.041, .113 + j * .039, .015]);
      }
      for (let j = 0; j < 5; j++) b.rod(j === 4 ? 'cap' : 'rubber', [.678 + j * .157, .183, -.466], .051, .061, 'z', .012);
      b.rod('black', [.706, -.39, -.351], .174, .16, 'z', .016);
      b.rod('steel', [.706, -.39, -.24], .122, .076, 'z', .009);
      b.box('turned', [.706, -.39, -.12], [.067, .029, .206]);
      b.box('wire', [.706, -.391, .016], [.213, .109, .147], .041);
      b.band('steel', [.706, -.481, .081], .091, .012);
      for (const x of [1.699, 2.064]) {
        b.box('ink', [x, .396, -.576], [.234, .107, .364], .043);
        b.box('cap', [x, .453, -.617], [.167, .035, .146], .013);
      }
    },
  });

  add({
    ...partGuide.console.pedals, shift: [-.745, -.29, 1.091],
    draw(b) {
      for (const x of [-1.661, .111, .519, 1.045]) {
        b.bar('iron', [x, -.937, -.669], [x, -1.483, .316], .052);
        b.rod('steel', [x, -1.431, .277], .072, .241, 'x', .022);
        b.box('rubber', [x, -1.361, .353], [.32, .451, .093], .029, [-.56, 0, 0]);
        for (let j = -2; j <= 2; j++) b.box('wire', [x, -1.33 + .064 * j, .405 - .041 * j],
          [.258, .029, .027], .009, [-.56, 0, 0]);
      }
    },
  });
};
