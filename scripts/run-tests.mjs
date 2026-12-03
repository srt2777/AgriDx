import { readdirSync } from 'node:fs';
import path from 'node:path';
import { isMain, main, rootDir, run } from './lib/process.mjs';

// Start the exhaustive archive retrieval and browser parity checks alongside the
// rest of the suite, so a late start cannot leave either one running on its own.
const longRunningTests = new Set(['dev-preview.test.ts', 'knowledge.test.ts']);

export function runTests() {
  const testsDir = path.join(rootDir, 'tests');
  const files = readdirSync(testsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.test\.(ts|mjs)$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .sort((a, b) => Number(longRunningTests.has(b)) - Number(longRunningTests.has(a)))
    .map((name) => path.join(testsDir, name));
  if (files.length === 0) throw new Error('tests/ 中没有找到 *.test.ts 或 *.test.mjs 文件。');
  // 显式传文件列表，Windows/Unix 都不依赖 shell 展开通配符。
  run(process.execPath, ['--import', 'tsx', '--test', ...files]);
}

if (isMain(import.meta.url)) main(runTests, 'test');

