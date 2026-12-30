import { partGuide } from '../../../../shared/section-parts';
import { bearing, bolt, holeCircle, type Assembly } from './parts';
import { tau, polar, type Angle, type Bore } from './tools';

// The 10-hole example is scoped to the steel disc / cast hub figure in
// OMAL249104. The electric hub is a separate schematic with a bearing insert.
function makeHub(steelDisc: boolean): Assembly {
  const description = steelDisc ? partGuide.hub : partGuide.wheel;
  const count = steelDisc ? 10 : 6;
  const circle = 1.165;
  const ring = holeCircle(count, circle, .099, Math.PI / count);
  const start = (steelDisc ? 3 : 2) * tau / count;
  const sleeveArc: Angle = [start, tau - start];
  const kept = ([x, y, radius]: Bore) => {
    const a = Math.atan2(y, x), margin = Math.asin(radius / Math.hypot(x, y));
    return a < -margin || a > start + margin;
  };
  const clamp = holeCircle(6, .566, .069, Math.PI / 6);
  const jack = holeCircle(6, .558, .042).filter((_, i) => i % 3 !== 0);
  const clearance = Math.PI / 70;
  const rim = steelDisc ? 'cap' : 'enamel';
  return add => {
    add({
      ...description.shaft, shift: [0, 0, -1.594],
      draw(b) {
        b.lathe('turned', [0, 0, 0], [[-1.831, 0], [-1.831, .511], [-1.776, .552],
          [-1.24, .552], [-1.186, .445], [-.894, .445], [-.853, .366], [.762, .366],
          [.78, .34], [.78, .088], [.47, .088], [.47, 0]]);
        b.thread('iron', [0, 0, .644], .09, .194, .036, -.013);
        if (steelDisc) {
          b.box('zinc', [0, .359, -.116], [.119, .089, 1.689], .015);
          for (let i = 0; i < 13; i++) b.box('steel', [0, -.367, -.684 + .098 * i],
            [.128, .059, .052], .01);
        } else {
          for (const { u, v, a } of polar(16, .374)) b.box('steel', [u, v, .453], [.057, .082, .512], .011, [0, 0, a]);
        }
      },
    });

    add({
      ...description.flange, shift: [0, 0, -.672],
      draw(b) {
        if (b.cut) b.arcPlate('iron', [0, 0, -.281], 1.469, .735, .438, ring.filter(kept), 'z', sleeveArc);
        else b.flange('iron', [0, 0, -.281], 1.469, .438, [[0, 0, .735], ...ring], 'z', .01);
        for (const [x, y] of b.cut ? ring.filter(kept) : ring) {
          b.thread('steel', [x, y, -.28], b.cut ? .094 : .09, .375, .044, -.011);
          b.ring('zinc', [x, y, -.059], .164, .094, .015, 'z', .004, undefined, 22);
        }
        b.ring('alloy', [0, 0, -.519], 1.043, .74, .404, 'z', .036, b.cut ? sleeveArc : undefined);
        b.ring('iron', [0, 0, -.479], .823, .725, 1.006, 'z', .016, b.cut ? sleeveArc : undefined);
        for (const { u, v, a } of polar(count, 1.144)) {
          if (b.cut && a <= start) continue;
          b.box('iron', [u, v, -.615], [.566, .139, .287], .061, [0, .31, a]);
        }
      },
    });

    add({
      ...description.insert,
      shift: [0, 0, .321],
      draw(b) {
        if (steelDisc) {
          for (const [side, lo, hi] of [[1, b.cut ? start : clearance, Math.PI - clearance],
            [-1, Math.PI + clearance, tau - clearance]]) {
            const arc: Angle = [lo, hi - lo];
            const holes = [...jack, ...clamp].filter(h => h[1] * side > 0 && (!b.cut || kept(h)));
            b.lathe('zinc', [0, 0, 0], [[-.929, .371], [-.929, .566], [.265, .698], [.265, .371]], 'z', 45, arc);
            b.arcPlate('alloy', [0, 0, .349], .708, .372, .171, holes, 'z', arc);
          }
          b.lathe('iron', [0, 0, 0], [[-.927, .568], [-.927, .729], [.344, .729], [.344, .712]],
            'z', 66, b.cut ? sleeveArc : undefined);
          for (const [x, y] of b.cut ? jack.filter(kept) : jack) {
            b.thread('zinc', [x, y, .359], .042, .132, .025, -.008);
          }
        } else {
          bearing(b, [0, 0, -.539], .824, 'z');
          b.ring('iron', [0, 0, .118], .711, .409, .831, 'z', .021, b.cut ? sleeveArc : undefined);
          b.band('rubber', [0, 0, .495], .448, .037);
        }
      },
    });

    if (steelDisc) add({
      ...partGuide.hub.sleeveBolts, shift: [0, 0, 2.019], delay: .078,
      draw(b) {
        for (const [x, y] of b.cut ? clamp.filter(kept) : clamp) bolt(b, [x, y, .441], .055, .368);
      },
    });

    add({
      ...description.disc, shift: [0, 0, 1.327],
      draw(b) {
        const relief: Bore[] = steelDisc ? holeCircle(6, 1.684, .067, Math.PI / 6) : holeCircle(count, 1.669, .165);
        if (b.cut) b.arcPlate(rim, [0, 0, .064], 1.937, .82, .205, [...ring, ...relief].filter(kept), 'z', sleeveArc);
        else b.flange(rim, [0, 0, .064], 1.937, .205, [[0, 0, .82], ...ring, ...relief], 'z', .012, 96);
        b.lathe(rim, [0, 0, 0], [[-.461, 1.973], [-.461, 2.056], [-.391, 2.1], [.174, 2.1],
          [.233, 2.035], [.233, 1.912], [.162, 1.874], [.002, 1.898], [-.106, 1.973]], 'z', 92,
          b.cut ? sleeveArc : undefined);
        b.ring(rim, [0, 0, .171], .907, .788, .114, 'z', .026, b.cut ? sleeveArc : undefined);
      },
    });

    add({
      ...description.bolts, shift: [0, 0, 2.823], delay: 0,
      draw(b) {
        for (const [x, y] of b.cut ? ring.filter(kept) : ring) bolt(b, [x, y, .17], .081, .642);
      },
    });

    if (!steelDisc) add({
      ...partGuide.wheel.guard, shift: [.474, .13, 3.62], delay: .027,
      draw(b) {
        b.lathe('charcoal', [0, 0, 0], [[.182, .764], [.182, .822], [.276, .816],
          [.364, .781], [.72, .748], [.822, .637], [.887, .421], [.887, 0], [.806, 0],
          [.806, .396], [.736, .597], [.689, .66], [.321, .717]], 'z', 66, b.cut ? [Math.PI, Math.PI] : undefined);
        b.ring('seal', [0, 0, .222], .842, .797, .069, 'z', .012, b.cut ? [Math.PI, Math.PI] : undefined);
      },
    });
  };
}

export const hub = makeHub(true);
export const wheel = makeHub(false);
