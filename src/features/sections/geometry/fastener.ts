import { partGuide } from '../../../../shared/section-parts';
import { mark, type Assembly, type Piece } from './parts';
import { polar, tau, type Angle } from './tools';

// Section of a right-hand single start joint. These are drawing units,
// deliberately without an equipment size, bolt grade or tightening value.
const pitch = .124;
const center = -.604;
const section: Angle = [Math.PI * 1.245, Math.PI * 1.173];

export function screwPosition(theta: number) {
  const turns = (1 - Math.cos(theta * .58)) * 1.89;
  return { rotation: turns * tau, advance: pitch * turns };
}

const screw: NonNullable<Piece['move']> = (node, angle) => {
  const { rotation, advance } = screwPosition(angle);
  node.rotation.x = rotation;
  node.position.x = advance;
};

export const fastener: Assembly = add => {
  add({
    ...partGuide.fastener.boss, shift: [-1.618, -.052, 0],
    draw(b) {
      const arc = b.cut ? section : undefined;
      b.lathe('iron', [0, 0, 0], [[-2.062, 0], [-2.062, .763], [-2.005, .846],
        [-1.846, .846], [-1.75, .709], [-1.647, .658], [-.316, .658], [-.154, .738],
        [-.078, .943], [-.022, 1.001], [.301, 1.001], [.338, .965], [.338, .733],
        [.412, .675], [.412, .425], [.333, .351], [-1.679, .351], [-1.891, 0]], 'x', 86, arc);
      b.ring('green', [-1.096, 0, 0], .735, .653, 1.162, 'x', .039, arc, 72);
      for (let i = 0; i < 6; i++) b.ring('paint', [-1.578 + i * .191, 0, 0], .812, .718, .073, 'x', .016, arc);
      for (const x of [-1.743, -.381]) b.ring('alloy', [x, 0, 0], .761, .681, .079, 'x', .012, arc);
      b.ring('turned', [.382, 0, 0], .96, .714, .06, 'x', .008, arc);
    },
  });

  add({
    ...partGuide.fastener.tap, shift: [-1.497, 0, 1.357],
    draw(b) {
      b.thread('steel', [center + pitch / 2, 0, 0], .351, 1.671, pitch, -.06, 'x', b.cut ? section : [0, tau]);
    },
  });

  add({
    ...partGuide.fastener.flange, shift: [-.136, -.054, -.096],
    draw(b) {
      const arc = b.cut ? section : undefined;
      b.lathe('alloy', [0, 0, 0], [[.412, .397], [.412, .934], [.465, .988], [.548, .988],
        [.566, .934], [.854, .934], [.887, .855], [.887, .738], [.94, .687],
        [1.051, .657], [1.051, .407], [.998, .355], [.459, .355]], 'x', 72, arc, 'brass');
      b.ring('paint', [.707, 0, 0], .996, .922, .291, 'x', .028, arc);
      b.ring('zinc', [.643, 0, 0], 1.002, .985, .037, 'x', .004, arc);
    },
  });

  add({
    ...partGuide.fastener.washer, shift: [.924, .872, .246], delay: .31,
    draw(b) {
      b.lathe('brass', [1.12, 0, 0], [[-.069, .364], [-.069, .613], [-.052, .634],
        [.052, .634], [.069, .613], [.069, .364], [.058, .353], [-.058, .353]], 'x', 80, b.cut ? section : undefined, 'copper');
    },
  });

  add({
    ...partGuide.fastener.bolt, shift: [2.793, 0, 0], delay: 0, move: screw,
    draw(b) {
      b.lathe('zinc', [0, 0, 0], [[-1.611, 0], [-1.611, .221], [-1.568, .268], [.368, .268], [.469, .318],
        [1.069, .318], [1.115, .321], [1.164, .332], [1.189, .348], [1.189, .529],
        [1.239, .529], [1.239, 0]], 'x', 72);
      b.rod('steel', [1.446, 0, 0], .597, .451, 'x', .048, 6);
      b.rod('alloy', [1.674, 0, 0], .422, .012, 'x', .004, 58);
      for (const { u, v } of polar(6, .365)) {
        b.bar('turned', [1.687, v, -u], [1.687, v * .786, -u * .786], .012, 8);
      }
      mark(b, 'S', [1.689, 0, 0], .192, 'iron', 'x');
    },
  });

  add({
    ...partGuide.fastener.thread, shift: [2.793, 0, 0], delay: 0, move: screw,
    draw(b) {
      b.thread('turned', [center, 0, 0], .268, 1.819, pitch, .063, 'x', [0, tau]);
    },
  });
};
