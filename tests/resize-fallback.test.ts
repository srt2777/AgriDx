import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installResizeFallback } from '../src/lib/resize-fallback';

function harness() {
  let id = 0;
  let width = 358;
  const frames = new Map<number, FrameRequestCallback>();
  const element = { getBoundingClientRect: () => ({ width, height: 229 }) } as Element;
  const host = {
    ResizeObserver: undefined as unknown as typeof ResizeObserver,
    requestAnimationFrame(cb: FrameRequestCallback) { frames.set(++id, cb); return id; },
    cancelAnimationFrame(handle: number) { frames.delete(handle); },
  };
  function frame() {
    const work = Array.from(frames.values());
    frames.clear();
    for (const run of work) run(width);
  }
  return { host, element, frames, frame, resize(value: number) { width = value; } };
}

test('画布尺寸始终不变也会收到首帧，取消与恢复观察不会留下轮询', () => {
  const { host, element, frame, frames, resize } = harness();
  installResizeFallback(host, element);
  const sizes: number[] = [];
  const observer = new host.ResizeObserver(([entry], source) => {
    assert.equal(entry.target, element);
    assert.equal(source, observer);
    sizes.push(entry.contentRect.width);
    if (sizes.length === 3) source.disconnect();
  });
  observer.observe(element);
  assert.equal(sizes.length, 0);
  frame();
  frame();
  observer.observe(element);
  frame();
  assert.deepEqual(sizes, [358]);
  resize(960);
  frame();
  observer.unobserve(element);
  assert.equal(frames.size, 0);
  observer.observe(element);
  frame();
  assert.deepEqual(sizes, [358, 960, 960]);
  assert.equal(frames.size, 0);
});

test('浏览器首绘较慢时保留能通知尺寸的原生观察器，静默时才替换', () => {
  for (const silent of [false, true]) {
    const { host, element, frame, frames } = harness();
    let stopped = false;
    class Native implements ResizeObserver {
      constructor(private readonly notify: ResizeObserverCallback) {}
      observe() { if (!silent) host.requestAnimationFrame(() => this.notify([], this)); }
      unobserve() {}
      disconnect() { stopped = true; }
    }
    host.ResizeObserver = Native;
    installResizeFallback(host, element);
    frame();
    assert.equal(host.ResizeObserver, Native);
    frame();
    assert.equal(host.ResizeObserver === Native, !silent);
    assert.ok(stopped);
    assert.equal(frames.size, 0);
  }
});
