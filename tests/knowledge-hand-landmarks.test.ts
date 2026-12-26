import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createHandFocus, type HandSample } from '../src/pages/KnowledgePage/hand-focus';
import { readLandmarks, handOutline, type LandmarkReply } from '../src/pages/KnowledgePage/hand-landmarks';
import { createHandSearch, restoreHand } from '../src/pages/KnowledgePage/hand-search';
import { startHandVision } from '../src/pages/KnowledgePage/hand-vision';
import { fingerShift } from '../src/pages/KnowledgePage/hand-motion';

// Normalized joint chains only. No camera pictures in the repository.
function pose(extended: number, reach = .025) {
  const p = (x: number, y: number, z = 0) => ({ x, y, z });
  const points = [p(.5,.8),p(.41,.74),p(.3,.65),p(.29,.58),p(.35,.56)];
  for (let i = 0; i < 4; i++) {
    const x = .35 + .1 * i;
    points.push(p(x,.55));
    if (i < extended) {
      for (let j = 1; j <= 3; j++) points.push(p(x + (i - 1.5) * reach * j, .55 - j * .112));
    } else points.push(p(x,.46),p(x,.47,-.07),p(x,.57,-.06));
  }
  return { points };
}

test('开场即有手时识别指尖，按展开幅度增加倍率，握拳转动', () => {
  const point = readLandmarks(pose(1), 1)!;
  assert.equal(point.fingers, 1);
  assert.equal(point.tip, point.joints![8]);
  const focus = createHandFocus();
  const first = focus.update(point, 100)!;
  assert.equal(first.mode, 'point');
  const opened = readLandmarks(pose(4, .055), 1)!;
  assert(opened.openness > readLandmarks(pose(4, 0), 1)!.openness);
  assert.equal(focus.update(opened, 134)?.held, true);
  const aim = focus.update(opened, 167)!;
  assert.equal(aim.mode, 'spread');
  assert(aim.zoom > 2);
  assert.equal(aim.x, first.x);
  assert.equal(aim.y, first.y);
  const fist = readLandmarks(pose(0), 1)!;
  assert.equal(fist.fingers, 0);
  focus.update(fist, 200);
  assert.equal(focus.update(fist, 235)?.mode, 'palm');
});

test('关节在图像旋转、镜像、拇指伸出和立体深度下仍对应同一根手指', () => {
  const { points } = pose(1);
  points[4] = { x: .08, y: .65, z: 0 };
  const rotated = points.map(({ x, y, z }) => ({ x: 1 - y, y: x, z }));
  const result = readLandmarks({ points: rotated, world: points }, 16/9)!;
  assert.equal(result.tip, rotated[8]);
  assert.equal(result.fingers, 1);
  const path = handOutline(rotated, true);
  assert(path.startsWith('M80.00,50.00L'));
  assert(!path.includes('undefined'));
  assert(handOutline(rotated, false).startsWith('M20.00,50.00L'));
  const palm = pose(0).points;
  assert.equal(readLandmarks({ points, world: palm }, 1)!.fingers, 0);
});

test('空画面、关节残缺、退化点、超出画面的指尖均不产生瞄准点', () => {
  const { points } = pose(1);
  assert.equal(readLandmarks(undefined, 1), undefined);
  assert.equal(readLandmarks({ points: points.slice(1) }, 1), undefined);
  assert.equal(readLandmarks({ points: points.map(() => points[0]) }, 1), undefined);
  assert.equal(readLandmarks({ points }, 0), undefined);
  assert.equal(readLandmarks({ points }, 1/0), undefined);
  points[8].y = -.1;
  assert.equal(readLandmarks({ points }, 1), undefined);
  points[8].y = NaN;
  assert.equal(readLandmarks({ points }, 1), undefined);
});

test('横屏、竖屏全幅与中央、两侧交替搜索，恢复原图坐标后才镜像', () => {
  for (const [width,height] of [[640,480], [360,640], [641,641]]) {
    const search = createHandSearch();
    for (let i=0; i<6; i++) {
      const region = search.region(width, height);
      assert.equal(region.w === width && region.h === height, i%2 === 0);
      assert(region.x >= 0 && region.y >= 0 && region.x + region.w <= width && region.y + region.h <= height);
      const { points } = pose(1);
      const hand = restoreHand({ points, world: points }, region)!;
      assert.equal(hand.world, points);
      const point = hand.points[7];
      assert(Math.abs(point.x * width - region.x - points[7].x*region.w) < 1e-6);
      assert(Math.abs(point.y * height - region.y - points[7].y*region.h) < 1e-6);
      assert(Math.abs(hand.points[12].z * width - points[12].z * region.w) < 1e-6);
      search.observe(true);
      assert.deepEqual(search.region(width,height), region);
      search.observe(false);
    }
    search.observe(false);
    search.reset();
    assert.equal(search.region(width,height).w, width);
  }
});

test('只在指尖与至少两处手部纹理一致移动时提前显示位移，遮挡、空画面和过期帧不推算', () => {
  const w = 128, h = 96;
  const gray = new Uint8Array(w * h);
  let seed = 19;
  for (let i=0; i<gray.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    gray[i] = seed >>> 24;
  }
  const shifted = new Uint8Array(gray.length);
  shifted.set(gray.subarray(0, gray.length - 2*w - 6), 2*w + 6);
  const anchor = { image: { w, h, gray }, sample: readLandmarks(pose(1), 1)!, time: 0 };
  const next = { w, h, gray: shifted };
  assert.deepEqual(fingerShift(anchor, next, 55), { x: 6/w, y: 2/h });
  assert.equal(fingerShift(anchor, next, 300), undefined);
  assert.equal(fingerShift(anchor, anchor.image, 50), undefined);
  assert.equal(fingerShift({ ...anchor, sample: readLandmarks(pose(4), 1)! }, next, 50), undefined);
  shifted.fill(0, h*w*.32);
  assert.equal(fingerShift(anchor, next, 50), undefined);
  shifted.fill(0);
  assert.equal(fingerShift(anchor, next, 50), undefined);
});

function workerHarness(t: TestContext) {
  function install(name: string, value: unknown) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const timers = new Set<() => void>();
  const stats = { ready: 0, failed: 0, closed: 0, released: 0, posts: 0, clock: 0 };
  const results: (HandSample | undefined)[] = [];
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage?: (e: {data:LandmarkReply}) => void;
    constructor() { workers.push(this); }
    postMessage() { stats.posts++; }
    terminate() { stats.closed++; }
  }
  install('OffscreenCanvas', class {});
  install('VideoFrame', undefined);
  install('Worker', FakeWorker);
  install('performance', { now: () => stats.clock });
  install('window', { setTimeout: (f: () => void) => { timers.add(f); return f; }, clearTimeout: (f: () => void) => timers.delete(f) });
  install('createImageBitmap', async () => ({ close: () => stats.released++ }));
  const launch = () => startHandVision(() => stats.ready++, sample => results.push(sample), () => stats.failed++)!;
  const reply = (data: LandmarkReply) => workers.at(-1)!.onmessage!({data});
  const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;
  return { launch, video, reply, stats, results, timers, install };
}

test('仅允许一个在途画面，迟到帧不误报离开，旋转、停止后丢弃旧结果并回收图像', async t => {
  const { launch, video, reply, stats, results, timers } = workerHarness(t);
  const tracker = launch();
  const detected = { type: 'result' as const, hand: pose(1) };
  tracker.read(video, 0);
  await Promise.resolve();
  assert.equal(stats.posts, 0);
  reply({ type:'ready' });
  tracker.read(video, 1);
  tracker.read(video, 40);
  await Promise.resolve();
  assert.equal(stats.posts, 1);
  reply(detected);
  tracker.read(video, 90);
  await Promise.resolve();
  stats.clock += 460;
  reply(detected);
  tracker.read(video, 560);
  await Promise.resolve();
  reply({ type:'result' });
  assert.equal(results.length, 1);
  tracker.read(video, 650);
  await Promise.resolve();
  reply({ type:'result' });
  assert.equal(results.length, 2);
  assert.equal(results[1], undefined);
  tracker.read(video, 700);
  await Promise.resolve();
  tracker.reset();
  reply(detected);
  assert.equal(results.length, 2);
  tracker.read(video, 770);
  tracker.stop();
  tracker.stop();
  await Promise.resolve();
  assert.equal(stats.released, 1);
  assert.equal(stats.closed, 1);
  assert.equal(stats.failed, 0);
  assert.equal(timers.size, 0);
});

test('视频帧接口不兼容时改用位图，资源丢失、超时、连续阻塞只降级一次', async t => {
  const { launch, video, reply, timers, stats, install } = workerHarness(t);
  let frames = 0;
  install('VideoFrame', class { constructor() { frames++; } });
  const tracker = launch();
  reply({ type:'ready' });
  tracker.read(video, 1);
  reply({ type:'bitmap' });
  tracker.read(video, 2);
  await Promise.resolve();
  assert.equal(frames, 1);
  assert.equal(stats.posts, 2);
  reply({ type:'error' });
  reply({ type:'error' });
  assert.equal(stats.failed, 1);
  launch();
  [...timers][0]();
  assert.equal(stats.failed, 2);
  const slow = launch();
  reply({ type:'ready' });
  for (let n=1; n<=6; n++) {
    slow.read(video, n*400);
    stats.clock += 400;
    reply({type:'result',hand:pose(1)});
  }
  assert.equal(stats.closed, 3);
  assert.equal(stats.failed, 3);
  assert.equal(timers.size, 0);
});

test('关键点资源与公开发布的 v1 版本逐字节一致', () => {
  const task = readFileSync(new URL('../resources/hand-tracking/hand_landmarker.task', import.meta.url));
  const hash = createHash('sha256').update(task).digest('hex');
  assert.equal(hash, 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1');
  assert(readFileSync(new URL('../public/licenses/mediapipe-vision.txt', import.meta.url), 'utf8').includes(hash));
});

test('指尖相碰时不把伸直的拇指当成指向，单独伸出时仍可瞄准', () => {
  const { points } = pose(0);
  points[3] = { x: .19, y: .65, z: 0 };
  points[4] = { x: .08, y: .65, z: 0 };
  const separated = readLandmarks({ points }, 1)!;
  assert.equal(separated.tip, points[4]);
  assert.equal(separated.fingers, 1);
  const curled = points.map(p => ({ ...p }));
  curled[4] = { ...curled[8], z: -.18 };
  const pinched = readLandmarks({ points: curled, world: points }, 1)!;
  assert.equal(pinched.tip, undefined);
  assert.equal(pinched.fingers, 0);
});

test('视频直传在连续慢帧后改用缩小的位图，稳定恢复后重启直传', async t => {
  const { launch, video, reply, stats, install } = workerHarness(t);
  const widths: number[] = [];
  install('VideoFrame', class { constructor() { widths.push(video.videoWidth); } });
  install('createImageBitmap', async (...args: unknown[]) => {
    widths.push((args.at(-1) as ImageBitmapOptions).resizeWidth!);
    return { close: () => stats.released++ };
  });
  const tracker = launch();
  reply({ type: 'ready' });
  for (let i = 0; i < 27; i++) {
    tracker.read(video, stats.clock);
    await Promise.resolve();
    stats.clock += i < 2 ? 180 : 32;
    reply({ type: 'result', hand: pose(1) });
  }
  tracker.stop();
  assert.deepEqual(widths, [640, 640, ...Array(24).fill(352), 640]);
  assert.equal(stats.failed, 0);
});

test('侧面半弯的小指不抢焦点，单独伸直仍能跟踪', () => {
  const { points } = pose(0);
  points[19] = { x: .624, y: .43, z: -.0364 };
  points[20] = { x: .61, y: .41, z: -.07 };
  const bent = readLandmarks({ points }, 1)!;
  assert.equal(bent.fingers, 0);
  assert.equal(bent.tip, undefined);
  points[19] = { x: .65, y: .38, z: 0 };
  points[20] = { x: .65, y: .30, z: 0 };
  assert.equal(readLandmarks({ points }, 1)!.tip, points[20]);
});

test('拇指和食指先捏合，按停留时长连续放大、保持和缩小，旋转不会误触', () => {
  function sample(gap: number, scale = 1) {
    const hand = pose(1, 0);
    hand.points[4] = { x: .35 + gap * .2775, y: .214, z: 0 };
    for (const p of hand.points) {
      p.x = .5 + scale * (p.x - .5);
      p.y = .5 + scale * (p.y - .5);
      p.z *= scale;
    }
    return readLandmarks(hand, 1)!;
  }
  assert.ok(sample(.08).pinch!.gap < .1);
  assert.ok(Math.abs(sample(.78, .5).pinch!.gap - sample(.78).pinch!.gap) < .001);
  assert.ok(readLandmarks(pose(4), 1)!.pinch!.gap > .65);
  assert.equal(readLandmarks(pose(0), 1)!.pinch, undefined);
  for (const fps of [15, 30, 60]) {
    const motion = createHandFocus();
    let t = 0;
    const step = (gap: number) => motion.update(sample(gap), t += 1000 / fps)!;
    for (let i = 0; i < fps; i++) assert.equal(step(.9).mode, 'point', 'no pinch without first closing');
    step(.1);
    assert.equal(step(.9).mode, 'point');
    const focus = step(.8);
    step(.12);
    const closed = step(.1);
    assert.equal(closed.pinch, 'out');
    const first = step(.88);
    assert.equal(first.zoom, closed.zoom);
    assert.equal(first.pinch, 'in');
    for (let i = 0; i < fps; i++) step(.88);
    const second = step(.88);
    assert.ok(second.zoom > 1.7 && second.zoom < 2.2);
    assert.ok(Math.abs(second.x - focus.x) < 1e-6);
    assert.ok(Math.abs(second.y - focus.y) < 1e-6);
    const mid = step(.44);
    for (let i = 0; i < fps; i++) assert.equal(step(.4 + .035 * Math.sin(i)).zoom, mid.zoom);
    for (let i = 0; i < 5 * fps; i++) step(.86);
    assert.equal(step(.81).zoom, 16);
    step(.08);
    for (let i = 0; i < fps; i++) step(.08);
    const shrinking = step(.09);
    assert.ok(shrinking.zoom < 10 && shrinking.zoom > 7);
    motion.update(undefined, t += 34);
    assert.equal(step(.09).zoom, shrinking.zoom, 'missing frames never accumulate zoom');
    for (let i = 0; i < fps * 5; i++) step(.1);
    assert.equal(step(.1).zoom, 1);
    motion.reset();
    assert.equal(step(.93).pinch, undefined);
  }
});

test('四指朝上可用拇指食指捏放，另三指自然张开也不打断手控', () => {
  for (const mirror of [false, true]) {
    const motion = createHandFocus();
    let t = 0;
    const step = (gap: number) => {
      const hand = pose(4, 0);
      hand.points[4] = { ...hand.points[8], x: .35 - gap * .2775 };
      return motion.update(readLandmarks(hand, 1), t += 40, mirror)!;
    };
    for (let i = 0; i < 10; i++) assert.equal(step(.8).pinch, undefined);
    step(.1);
    assert.equal(step(.15).pinch, 'out');
    const opened = step(.87);
    for (let i = 0; i < 30; i++) step(.85);
    const zoomed = step(.85);
    assert.ok(zoomed.zoom > 2 * opened.zoom);
    assert.equal(zoomed.pinch, 'in');
    assert.equal(zoomed.x, opened.x);
    assert.equal(zoomed.y, opened.y);
    for (let i = 0; i < 30; i++) step(.1);
    assert.ok(step(.15).zoom < zoomed.zoom * .6);
  }
});
