import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContourTracker } from '../src/pages/KnowledgePage/hand-contour';
import { startHandCamera } from '../src/pages/KnowledgePage/hand-camera';
import { createHandFocus, graphPosition, trackingArea, type HandSample, type Aim } from '../src/pages/KnowledgePage/hand-focus';
import { createHandOrbit, normalizedFocus, projectFocus, focusRadius, observeCloudSize } from '../src/pages/KnowledgePage/cloud-lens';
import { createPinchZoom } from '../src/pages/KnowledgePage/pinch-zoom';
import { Euler, Vector3 } from 'three';
import { createCloudGlide, selectedView, viewProgress } from '../src/pages/KnowledgePage/cloud-motion';
import { cloudHits, cloudSpace } from '../src/pages/KnowledgePage/cloud-space';

// Generated silhouettes, independent of camera permissions and real users.
const width = 224, height = 168;
const blank = () => new Uint8ClampedArray(width * height * 4).fill(38);

function silhouette(fingers: number, spread = 1, x = 112, y = 94, tilt = 0, scale = 1) {
  const frame = blank();
  function capsule(x1: number, y1: number, x2: number, y2: number, r: number) {
    for (let i = 0; i < width * height; i++) {
      const dx = (i % width - x) / scale, dy = (Math.floor(i / width) - y) / scale;
      const u = Math.cos(tilt) * dx + Math.sin(tilt) * dy - x1;
      const v = Math.cos(tilt) * dy - Math.sin(tilt) * dx - y1;
      const a = x2 - x1, b = y2 - y1;
      const k = Math.max(0, Math.min(1, (u * a + v * b) / (a * a + b * b || 1)));
      if ((u - a * k) ** 2 + (v - b * k) ** 2 < r * r) frame.fill(154, i * 4, i * 4 + 3);
    }
  }
  capsule(0, 10, 4, 95, 12);
  capsule(0, -2, 0, 4, 18);
  const ends = [[-7, -47, -9], [1, -52, 1], [8, -47, 12], [15, -38, 21], [-26, -15, -19]];
  for (let j = 0; j < fingers; j++) {
    const [base, top, sideways] = ends[j];
    capsule(base * .54, -5, base + spread * sideways, top + 7 * spread, 4.3);
  }
  return frame;
}

const near = (a: number, b: number, epsilon = 1e-6) =>
  assert.ok(Math.abs(a - b) <= epsilon, String(a) + ' ≈ ' + b);
const point = (x: number, y = .5): HandSample => ({
  quality: 1, fingers: 1, palm: { x: .6, y: .65 }, openness: 0,
  tip: { x: 1 - (trackingArea.left + trackingArea.width * x), y: trackingArea.top + trackingArea.height * y },
});

test('手控只在校准后识别前景，握拳、指向、张手和遮挡分别处理', () => {
  const tracker = createContourTracker(width, height);
  assert.equal(tracker.read(silhouette(1)), undefined);
  tracker.calibrate(blank());
  assert.equal(tracker.read(blank()), undefined);
  assert.equal(tracker.read(new Uint8ClampedArray(4)), undefined);
  const fist = tracker.read(silhouette(0))!;
  assert.equal(fist.fingers, 0);
  assert.equal(fist.tip, undefined);
  const one = tracker.read(silhouette(1))!;
  assert.equal(one.fingers, 1);
  assert.ok(one.tip && one.tip.y < one.palm.y);
  const half = tracker.read(silhouette(3, .8))!;
  const open = tracker.read(silhouette(5))!;
  assert.equal(half.fingers, 3);
  assert.equal(open.fingers, 5);
  assert.ok(half.openness > .25 && open.openness > half.openness + .3);
  assert.equal(tracker.read(blank().fill(230)), undefined);
  tracker.reset();
  assert.equal(tracker.read(silhouette(5)), undefined);
});

test('镜头框四角对应整图，前置镜像与后置方向分别换算', () => {
  for (const x of [0, .23, .5, .81, 1]) for (const y of [0, .5, 1]) {
    const tip = point(x, y).tip!;
    near(graphPosition(tip).x, x);
    near(graphPosition(tip, false).x, 1 - x);
    near(graphPosition(tip).y, y);
  }
  assert.deepEqual(graphPosition({ x: 1, y: 1 }), { x: 0, y: 1 });
});

test('短暂丢失、误检和乱序帧不能拖走焦点，持续离开以后重新捕获', () => {
  const f = createHandFocus();
  const first = f.update(point(.26), 0)!;
  near(first.x, .26);
  assert.equal(f.update(point(.91), 32)?.held, true);
  near(f.update(point(.26), 65)!.x, first.x);
  near(f.update(point(.95), 50)!.x, first.x);
  near(f.update(point(NaN), 80)!.x, first.x);
  assert.equal(f.update({ ...point(.9), quality: .3 }, 99)?.held, true);
  near(f.update(undefined, 160)!.x, first.x);
  assert.equal(f.update(undefined, 320), undefined);
  near(f.update(point(.86), 390)!.x, .86);
});

test('张开手锁住原指尖，即使隔了 233 ms，继续移动只叠加掌心位移', () => {
  const f = createHandFocus();
  const aim = f.update(point(.31, .18), 0)!;
  const spread = { fingers: 5, quality: 1, openness: .5, palm: { x: .46, y: .52 } };
  assert.equal(f.update(spread, 32)?.held, true);
  const middle = f.update(spread, 265)!;
  near(middle.x, aim.x);
  near(middle.y, aim.y);
  assert.ok(middle.zoom > 1.8 && middle.zoom < 4);
  for (let i = 0; i <= 12; i++) {
    const next = f.update({ ...spread, openness: 1 }, 300 + 33 * i)!;
    near(next.x, aim.x);
    near(next.y, aim.y);
    assert.ok(next.zoom > middle.zoom && next.zoom <= 6);
  }
  const right = f.update({ ...spread, palm: { x: .38, y: .52 }, openness: 1 }, 730)!;
  assert.ok(right.x > .39 && right.x < .44);
  near(right.y, aim.y);
  const other = f.update({ ...spread, palm: { x: .28, y: .25 } }, 2600)!;
  near(other.x, graphPosition({ x: .28, y: .25 }).x);
});

test('慢速握拳拖动在最后一帧收稳，静止时不再转动', () => {
  for (const hz of [15, 24, 30, 60]) {
    const tracker = createHandFocus(), orbit = createHandOrbit();
    let total = 0;
    for (let i = 0; i <= 2 * hz; i++) {
      const now = i * 1000 / hz;
      const x = .62 - Math.min(i / hz, 1) * .08;
      const pose = tracker.update({ fingers: 0, openness: 0, quality: 1, palm: { x, y: .62 } }, now);
      const turn = orbit.move(pose, now);
      total += turn?.x ?? 0;
      if (i > hz + 1) assert.equal(turn, undefined);
    }
    near(total, (.08 / trackingArea.width - .009) * Math.PI * 1.6, .012);
  }
});

test('停止即停，慢指定位，快划按位移转动。同样的手势在不同帧率下转角相近', () => {
  for (const fps of [15, 24, 30, 60]) {
    const f = createHandFocus(), orbit = createHandOrbit();
    let total = 0;
    for (let i = 0; i < fps * 2; i++) {
      const t = i / fps;
      const x = .1 + Math.min(.77, Math.max(0, t - .35) * 2.1);
      const pose = f.update(point(x), t * 1000);
      const turn = orbit.move(pose, t * 1000);
      if (t > .82 || t < .35) assert.equal(turn, undefined);
      total += turn?.x ?? 0;
    }
    near(total, .77 * Math.PI * 1.6, .25);
  }
  const a: Aim = { x: 0, y: .5, mode: 'point', zoom: 1, held: false };
  const orbit = createHandOrbit();
  for (let i = 0; i <= 10; i++) assert.equal(orbit.move({ ...a, x: i * .02 }, 33 * i), undefined);
  for (const mode of ['palm', 'spread'] as const) {
    const t = mode === 'palm' ? 400 : 500;
    assert.equal(orbit.move({ ...a, mode }, t), undefined);
    const turn = orbit.move({ ...a, mode, x: .01, y: .45 }, t + 33);
    if (mode === 'palm') {
      near(turn!.x, .016 * Math.PI);
      assert.ok(turn!.y < 0);
    } else assert.equal(turn, undefined);
    assert.equal(orbit.move({ ...a, mode, held: true }, t + 66), undefined);
  }
});

test('抖动模拟在一千像素宽的图谱内保持稳定', () => {
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296 - .5;
  };
  const tracker = createContourTracker(width, height);
  const f = createHandFocus();
  tracker.calibrate(blank());
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < 60; i++) {
    const sample = tracker.read(silhouette(1, 1, 112 + random() * 1.4, 94 + random() * 1.4, random() * .05));
    assert.equal(sample?.fingers, 1);
    const next = f.update(sample, 33 * i)!;
    xs.push(next.x * 1000);
    ys.push(next.y * 600);
  }
  assert.ok(Math.max(...xs) - Math.min(...xs) < 6);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 6);
});

test('放大镜固定中心和边界，反投影保持可逆，点击返回绘制位置的真实条目', () => {
  const group = { collection: 'archive' as const, label: '拖拉机', ids: ['A', 'B', 'C'], titles: ['甲', '乙', '丙'], uppercaseIds: true };
  const positions = new Float32Array([.02, 0, 0, 0, 0, 0, -.02, .01, 0]);
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  assert.equal(normalizedFocus(.5, .5, 9).zoom, 9);
  const focus = normalizedFocus(.5, .5, 20);
  assert.equal(focus.zoom, 16);
  const radius = focusRadius(600, 400);
  for (const delta of [0, 1, 9, radius - 1, radius, radius + 1]) {
    const p = { x: 300 + delta, y: 200 };
    const projected = projectFocus(p, 600, 400, focus);
    near(projectFocus(projected, 600, 400, focus, true).x, p.x);
    if (!delta || delta >= radius) near(projected.x, p.x);
    else assert.ok(projected.x > p.x);
  }
  const tap = projectFocus({ x: 306, y: 200 }, 600, 400, focus);
  const picked = cloudHits([group], positions, matrix, 600, 400, tap, focus, 1, 2);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].id, 'A');
  assert.equal(picked[0].title, '甲');
  const hits = cloudHits([group], positions, matrix, 600, 400, { x: 300, y: 200 }, focus, 3, 64);
  // At 16× the third point is just outside the same 64 px pick radius.
  assert.deepEqual(hits.map(p => p.id), ['B', 'A']);
  const original = cloudHits([group], positions, matrix, 600, 400, { x: 300, y: 200 }, normalizedFocus(.5, .5, 6), 3, 64);
  assert.deepEqual(original.map(p => p.id), ['B', 'A', 'C']);
  assert.equal(new Set(original.map(p => p.labelY)).size, 3);
  const initial = cloudSpace([group]);
  const refreshed = cloudSpace([{ ...group, ids: ['D', ...group.ids] }]);
  assert.equal(initial.count, 3);
  assert.equal(refreshed.count, 4);
  assert.deepEqual(initial.position, refreshed.position.slice(3));
  assert.deepEqual(initial.tints, refreshed.tints.slice(3));
});

test('光带和外圈只使用条目编号，筛选不改动原有位置，亮色不溢出', () => {
  const group = (collection: 'archive' | 'learning') => ({
    collection, label: collection, uppercaseIds: false,
    ids: Array.from({ length: 4096 }, (_, i) => collection + i),
    titles: Array<string>(4096).fill('示例'),
  });
  const archive = group('archive'), learning = group('learning');
  const all = cloudSpace([archive, learning]), subset = cloudSpace([learning]);
  assert.equal(all.count, archive.ids.length + learning.ids.length);
  assert.equal(all.position.length, all.count * 3);
  assert.ok(all.position.every(Number.isFinite));
  assert.deepEqual(all.position.slice(archive.ids.length * 3), subset.position);
  assert.deepEqual(all.tints.slice(archive.ids.length * 3), subset.tints);
  for (let i = 0; i < all.count; i++) {
    const at = i * 3;
    if (i < archive.ids.length) assert.ok(all.tints[at + 1] >= 82 && all.tints[at + 2] >= 234);
    else assert.equal(all.tints[at], 255);
  }
});

test('the lens and renderer know the surface size even when the observer only reports changes', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  const sizes: number[][] = [];
  let changed!: (width: number, height: number) => void;
  let disconnected = false;
  const canvas = { getBoundingClientRect: () => ({ width: 1030, height: 522 }) } as HTMLCanvasElement;
  class ChangesOnly {
    constructor(notify: ResizeObserverCallback) {
      changed = (width, height) => notify([{ contentRect: { width, height } } as ResizeObserverEntry], this);
    }
    observe(target: Element) { assert.equal(target, canvas); }
    unobserve() {}
    disconnect() { disconnected = true; }
  }
  Object.defineProperty(globalThis, 'ResizeObserver', { value: ChangesOnly, configurable: true });
  try {
    const dispose = observeCloudSize(canvas, (w, h) => sizes.push([w, h]));
    assert.deepEqual(sizes, [[1030, 522]]);
    changed(1030, 522);
    changed(0, 0);
    changed(329, 420);
    assert.deepEqual(sizes, [[1030, 522], [329, 420]]);
    dispose();
    assert.equal(disconnected, true);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'ResizeObserver', previous);
    else Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});

test('短时指尖遮挡不会使放大镜忽大忽小，连续收拢仍能缩小', () => {
  const f = createHandFocus();
  const hand = { fingers: 5, quality: 1, openness: .95, palm: { x: .36, y: .52 } };
  const start = f.update(hand, 0)!;
  const clipped = { ...hand, fingers: 3, openness: .28 };
  near(f.update(clipped, 32)!.zoom, start.zoom);
  near(f.update(hand, 64)!.zoom, start.zoom);
  near(f.update(clipped, 96)!.zoom, start.zoom);
  const closing = f.update(clipped, 128)!;
  assert.ok(closing.zoom < 3.2);
  near(closing.x, start.x);
  near(closing.y, start.y);
  // Opening is never delayed by the guard for an occluded fingertip.
  assert.ok(f.update(hand, 160)!.zoom > 4.8);
});

test('快划跨过一次短暂停顿仍按真实距离转向，停手或重新定位时不补转', () => {
  const track = createHandOrbit();
  const at = (x: number, t: number, held = false) =>
    track.move({ x, y: .4, mode: 'point', zoom: 1, held }, t);
  assert.equal(at(.25, 0), undefined);
  assert.equal(at(.34, 44), undefined);
  assert.equal(at(.34, 84), undefined);
  const turn = at(.5, 152);
  near(turn!.x, .25 * Math.PI * 1.6);
  assert.equal(at(.5, 185), undefined);
  assert.equal(at(.5, 212), undefined);
  assert.equal(at(.55, 240), undefined);
  assert.equal(at(.9, 248, true), undefined);
  assert.equal(at(.94, 292), undefined);
  assert.equal(at(.6, 650), undefined);
  assert.equal(at(.65, 710), undefined);
  assert.equal(at(.3, 690), undefined);
  assert.equal(at(.65, 730), undefined);
  assert.equal(at(.9, 1040), undefined);
  assert.equal(at(.9, 1075), undefined);
});

test('反向抖动和垂直拐弯不会拼成快划，换手前必须连续看到新姿势', () => {
  const orbit = createHandOrbit();
  for (const [i, [x, y]] of [[.2, .3], [.28, .3], [.2, .3], [.2, .4], [.3, .4]].entries()) {
    assert.equal(orbit.move({ x, y, mode: 'point', zoom: 1, held: false }, i * 40), undefined);
  }
  const f = createHandFocus();
  const spread = { fingers: 5, quality: 1, openness: 1, palm: { x: .46, y: .52 } };
  f.update(point(.3), 1);
  assert.equal(f.update(spread, 40)?.held, true);
  assert.equal(f.update(undefined, 78)?.held, true);
  assert.equal(f.update(spread, 112)?.held, true);
  assert.equal(f.update(spread, 145)?.mode, 'spread');
});

test('渲染阻塞只暂停镜头，下一张连续采集帧保留瞄准点，断流和关闭各自清理', async t => {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  function install(name: string, value: unknown) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true });
  }
  t.after(() => {
    for (const [name, value] of saved) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  let wall = 100, tick: () => void, next: VideoFrameRequestCallback;
  let pixels = new Uint8ClampedArray(240 * 180 * 4).fill(38);
  let stopped = 0;
  const clock = Object.assign(new EventTarget(), {
    isSecureContext: true, setTimeout: () => 1, clearTimeout() {},
    setInterval(fn: () => void) { tick = fn; return 2; }, clearInterval() {},
  });
  const context = { drawImage() {}, getImageData: () => ({ data: pixels }) };
  const track = Object.assign(new EventTarget(), { stop() { stopped++; } });
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  install('window', clock);
  install('document', Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => context }) }));
  install('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  install('performance', { now: () => wall });
  const video = {
    videoWidth: 240, videoHeight: 180, readyState: 4, style: {}, srcObject: null,
    play: async () => {}, pause() {}, cancelVideoFrameCallback() {},
    requestVideoFrameCallback(fn: VideoFrameRequestCallback) { next = fn; return 1; },
  };
  const poses: (Aim | undefined)[] = [];
  const states: string[] = [];
  const camera = startHandCamera(video as unknown as HTMLVideoElement, s => states.push(s), a => poses.push(a));
  await Promise.resolve();
  await Promise.resolve();
  function send(time: number, fingers?: number) {
    if (fingers !== undefined) {
      const hand = silhouette(fingers);
      pixels = new Uint8ClampedArray(240 * 180 * 4).fill(38);
      for (let i = 0; i < height; i++) pixels.set(hand.subarray(i * width * 4, (i + 1) * width * 4), i * 240 * 4);
    }
    next(wall, { mediaTime: time / 1000 } as VideoFrameCallbackMetadata);
    wall += 34;
  }
  send(0);
  wall += 1000;
  for (let i = 0; i < 8; i++) send(1000 + 34 * i);
  assert.equal(states.at(-1), 'ready');
  send(1300, 1);
  const tip = poses.at(-1)!;
  assert.equal(tip.mode, 'point');
  send(1334, 5);
  send(1368, 5);
  assert.equal(poses.at(-1)?.mode, 'spread');
  wall += 1600;
  tick!();
  assert.equal(states.at(-1), 'lost');
  assert.equal(poses.at(-1), undefined);
  send(1368);
  assert.equal(poses.at(-1), undefined);
  send(1450, 5);
  near(poses.at(-1)!.x, tip.x);
  near(poses.at(-1)!.y, tip.y);
  assert.equal(states.at(-1), 'ready');
  send(4100, 5);
  assert.ok(Math.abs(poses.at(-1)!.y - tip.y) > .15);
  wall += 3200;
  tick!();
  assert.equal(states.at(-1), 'unavailable');
  camera.stop();
  assert.equal(stopped, 1);
  assert.equal(video.srcObject, null);
});

test('孤立跳点与倒序回调不移动指针，连续新位置在下一次确认后跟上', () => {
  for (const hz of [15, 24, 30, 60]) {
    const focus = createHandFocus(), orbit = createHandOrbit(), step = 1000 / hz;
    const next = (x: number, i: number) => {
      const aim = focus.update(point(x), i * step)!;
      assert.equal(orbit.move(aim, i * step), undefined);
      return aim;
    };
    const start = next(.3, 0);
    const bad = next(.47, 1);
    assert.ok(bad.held);
    near(bad.x, start.x);
    near(next(.3, 2).x, start.x);
    near(next(.82, 1.5).x, start.x);
    assert.ok(next(.72, 3).held);
    const recovered = next(.72, 4);
    assert.ok(!recovered.held && recovered.x > .64);
    near(next(.72, 5).x, .72, .038);
  }
});

test('张手遮住一指时倍率不跳，主动收拢继续缩小，恢复指向不带动视角', () => {
  const focus = createHandFocus(), orbit = createHandOrbit();
  const next = (hand: HandSample, i: number) => {
    const aim = focus.update(hand, i * 33)!;
    assert.equal(orbit.move(aim, i * 33), undefined);
    return aim;
  };
  const open = { palm: { x: .5, y: .56 }, quality: 1, fingers: 5, openness: .77 };
  const partial = { ...open, fingers: 4, openness: .61 };
  const first = next(point(.19), 0);
  next(open, 1);
  for (let i = 2; i < 14; i++) near(next(open, i).x, first.x);
  const settled = next(open, 14);
  near(next(partial, 15).zoom, settled.zoom);
  near(next(open, 16).zoom, settled.zoom);
  near(next(partial, 17).zoom, settled.zoom);
  assert.ok(next(partial, 18).zoom < settled.zoom - .3);
  next(point(.75), 19);
  const returned = next(point(.75), 20);
  near(returned.x, .75);
  near(returned.zoom, 1);
  near(next(point(.75), 21).x, .75);
});

test('握拳静止时小幅来回抖动不拨转，缓慢拖动保留完整位移', () => {
  const orbit = createHandOrbit();
  const drag = (x: number, i: number) => orbit.move({ x, y: .4, mode: 'palm', zoom: 1, held: false }, i * 33);
  for (let i = 0; i < 30; i++) assert.equal(drag(.4 + (i % 3 - 1) * .003, i), undefined);
  let total = 0;
  for (let i = 30; i < 60; i++) total += drag(.397 + (i - 29) * .001, i)?.x ?? 0;
  near(total, .03 * Math.PI * 1.6);
});

test('张手静止时单帧误判不放大，连续张开仍在下一帧响应，慢帧不叠加等待', () => {
  for (const hz of [15, 30, 60]) {
    const f = createHandFocus();
    const sample = (i: number, openness: number, fingers = 4) =>
      f.update({ palm: { x: .5, y: .5 }, quality: .9, fingers, openness }, i * 1000 / hz)!;
    const start = sample(0, .32);
    sample(1, .33);
    near(sample(2, .89, 5).zoom, start.zoom);
    near(sample(3, .32).zoom, start.zoom);
    near(sample(4, .64).zoom, start.zoom);
    assert.ok(sample(5, .74).zoom > start.zoom + .9);
    assert.ok(sample(6, .84).zoom > start.zoom + 1.5);
    sample(7, .84);
    assert.ok(sample(15, 1, 5).zoom > 5.5);
  }
});

test('低帧率时有效张手的大幅位移先确认再移动，不把慢帧判成手离开', () => {
  const hand = (x: number): HandSample => ({
    fingers: 5, openness: .8, quality: 1, palm: { x, y: .5 },
  });
  const f = createHandFocus();
  const start = f.update(hand(.5), 0)!;
  const jump = f.update(hand(.68), 280);
  assert.ok(jump?.held);
  near(jump.x, start.x);
  near(jump.zoom, start.zoom);
  const next = f.update(hand(.68), 535)!;
  assert.ok(!next.held && next.x < .29);
  assert.equal(f.update(undefined, 800), undefined);

  // A delayed isolated detection cannot prolong a genuinely missing hand.
  f.update(hand(.5), 1000);
  assert.ok(f.update(hand(.68), 1250)?.held);
  assert.equal(f.update(undefined, 1290), undefined);
  near(f.update(hand(.35), 2600)!.x, graphPosition({ x: .35, y: .5 }).x);
});

test('方向取决于双指开合时长，短暂反向、抖动和丢帧不抢变焦', () => {
  const cycle = (open: number, closed: number) => {
    const f = createPinchZoom(4);
    let t = 0;
    for (const [gap, length] of [[.14, closed], [.9, open], [.42, 6]]) {
      for (let i = 0; i < length; i++) f.step(gap, t += 20);
    }
    return f.step(.4, t).zoom;
  };
  assert.ok(cycle(46, 19) > 5);
  assert.ok(cycle(19, 46) < 3.2);
  near(cycle(38, 38), 4);
  near(cycle(4, 3), 4);
  const held = createPinchZoom(4);
  const base = held.step(.92, 100, 1.25);
  assert.equal(base.zoom, 5);
  for (const time of [100, 84, 2000]) assert.equal(held.step(.94, time, time === 84 ? 1.15 : 1).zoom, 5);
  assert.equal(held.step(.55, 2050).direction, 'in');
  assert.equal(held.step(.5, 2100).direction, 'hold');
  assert.equal(held.step(.25, 2130).direction, 'hold');
  assert.equal(held.step(.2, 2180).direction, 'out');
  assert.equal(held.step(.29, 2210).direction, 'out');
});

test('微惯性沿最后移动方向平缓收尾，不卡帧追赶，不影响手势识别的位移', () => {
  for (const fps of [20, 30, 60, 120]) {
    const glide = createCloudGlide();
    glide.push(.12, -.064, 1000);
    assert.equal(glide.advance(1040), undefined);
    let previous = Infinity, length = 0;
    for (let i = 1; i <= fps; i++) {
      const delta = glide.advance(1048 + 1000 * i / fps);
      if (!delta) continue;
      const distance = Math.hypot(delta.x, delta.y);
      assert.ok(delta.x > 0 && delta.y < 0 && distance < previous);
      previous = distance;
      length += distance;
    }
    assert.ok(length > .038 && length < .046);
    assert.equal(glide.pending(), false);
    glide.push(.18, 0, 3300);
    assert.equal(glide.advance(4100), undefined);
    glide.push(0, .03, 4500);
    glide.clear();
    assert.equal(glide.advance(4600), undefined);
    glide.push(.0001, .0003, 4700);
    assert.equal(glide.pending(), false);
  }
});

test('同一时刻两指各移动一次，指距比例完整且停留时间只算一次', () => {
  const pair = createPinchZoom(16);
  for (let i = -500; i <= 100; i += 100) pair.step(.82, i);
  pair.step(.71, 120, 86 / 102);
  const stop = pair.step(.44, 120, 70 / 86);
  near(stop.zoom, 16 * 70 / 102);
  assert.equal(stop.direction, 'hold');
  near(pair.step(.44, 174).zoom, stop.zoom);
  near(pair.step(.44, 120, 1.5).zoom, stop.zoom);
});

test('停留在上下限后第一段反向位移立即按实际比例缩放', () => {
  for (const [initial, gap, ratio] of [[16, .76, .88], [1, .14, 1.17]]) {
    const zoom = createPinchZoom(initial);
    for (let i = 0; i <= 800; i += 100) zoom.step(gap, i);
    near(zoom.step(gap, 972, ratio).zoom, initial * ratio);
  }
});

test('定位时走最短转角并把真实知识点移到光轴，画面减速后准确停住', () => {
  const points = [new Vector3(-4, .1, .2), new Vector3(0, -2, 0),
    new Vector3(0, 0, -1), new Vector3(.19, .45, .1), new Vector3(0, 0, 0)];
  for (const y of [-49, -.1, 0, 9.2, 53.8]) for (const z of [0, -.042, .024]) {
    for (const point of points) {
      const view = selectedView(point, { y, z });
      assert.ok(Math.abs(view.y - y) <= Math.PI + 1e-12);
      const front = point.clone().applyEuler(new Euler(view.x, view.y, z));
      assert.ok(front.distanceTo(new Vector3(0, 0, point.length())) < 1e-12);
      assert.ok(Math.abs(view.radius - point.length()) < 1e-12);
    }
  }
  assert.equal(viewProgress(-1), 0);
  assert.equal(viewProgress(340), .5);
  assert.equal(viewProgress(980), 1);
  assert.ok(viewProgress(20) < .01 && viewProgress(660) > .99);
  for (let t = 1; t <= 680; t++) assert.ok(viewProgress(t) >= viewProgress(t - 1));
});
