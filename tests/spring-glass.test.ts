import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SCROLL_COUNT_MS, scrollCountFrame } from '../src/lib/scroll-count';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('count-up eases out once and respects reduced motion', () => {
  assert.ok(SCROLL_COUNT_MS >= 1200 && SCROLL_COUNT_MS <= 1400);
  assert.equal(scrollCountFrame(100, 0, false), 0);
  assert.equal(scrollCountFrame(100, SCROLL_COUNT_MS, false), 100);
  assert.equal(scrollCountFrame(100, SCROLL_COUNT_MS / 2, false) > 50, true);
  assert.equal(scrollCountFrame(80, 0, true), 80);
  assert.equal(scrollCountFrame(Number.NaN, 10, false), 0);
});

test('spring glass stays off the premium-motion flag and keeps reduced motion', () => {
  const flag = read('src/components/motion/flag.ts');
  const css = read('src/spring-glass.css');
  const workbench = read('src/pages/WorkbenchPage/WorkbenchPage.tsx');
  assert.match(flag, /PREMIUM_MOTION_ENABLED = false/);
  assert.match(css, /backdrop-filter: blur\(16px\) saturate\(1\.45\)/);
  assert.match(css, /translate3d\(130%, 0, 0\)/);
  assert.match(css, /scale\(0\.97\)/);
  assert.match(css, /cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/);
  assert.match(css, /font-variant-numeric: tabular-nums/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(workbench, /IntersectionObserver/);
  assert.doesNotMatch(workbench, /scrollTo\(/);
  const tools = read('src/pages/ExhibitionPage/field-desk.css');
  assert.match(tools, /prefers-reduced-motion: no-preference/);
  assert.match(tools, /\.art-detail/);
  assert.match(read('src/components/Layout.tsx'), /MotionConfig reducedMotion="user"/);
});
