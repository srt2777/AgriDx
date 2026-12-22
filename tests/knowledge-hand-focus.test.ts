import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContourTracker } from '../src/pages/KnowledgePage/hand-contour';
import { startHandCamera } from '../src/pages/KnowledgePage/hand-camera';
import { createHandFocus, graphPosition, trackingArea, type HandSample, type Aim } from '../src/pages/KnowledgePage/hand-focus';
import { createHandOrbit, normalizedFocus, projectFocus, focusRadius, observeCloudSize } from '../src/pages/KnowledgePage/cloud-lens';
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
  const focus = normalizedFocus(.5, .5, 9);
  assert.equal(focus.zoom, 6);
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
  assert.deepEqual(hits.map(p => p.id), ['B', 'A', 'C']);
  assert.equal(new Set(hits.map(p => p.labelY)).size, 3);
  const initial = cloudSpace([group]);
  const refreshed = cloudSpace([{ ...group, ids: ['D', ...group.ids] }]);
  assert.equal(initial.count, 3);
  assert.equal(refreshed.count, 4);
  assert.deepEqual(initial.position, refreshed.position.slice(3));
  assert.deepEqual(initial.tints, refreshed.tints.slice(3));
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
