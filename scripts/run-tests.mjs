import { readdirSync } from 'node:fs';
import path from 'node:path';
import { batchReaders, catalogReaders, manualReaders } from './lib/manual-readers.mjs';
import { isMain, main, rootDir, run } from './lib/process.mjs';

export function testWorkers(files, isolated = false) {
  if (isolated) return files;
  const readers = new Set([...manualReaders, ...batchReaders, ...catalogReaders].map(name => path.join(rootDir, 'tests', name)));
  if (readers.size !== manualReaders.length + batchReaders.length + catalogReaders.length || [...readers].some(file => !files.includes(file))) {
    throw new Error('只读手册测试清单有重复或缺失的文件，请核对 scripts/lib/manual-readers.mjs');
  }
  return [path.join(rootDir, 'scripts/test-manual-readers.mjs'), path.join(rootDir, 'scripts/test-batch-readers.mjs'),
    path.join(rootDir, 'scripts/test-catalog-readers.mjs'), ...files.filter(file => !readers.has(file))];
}

// Node sorts the --test paths after expansion. Start the full browser
// preview and both reload suites early, so lighter files can finish in
// parallel. Each entry point imports exactly one suite in its own process.
export function scheduleWorkers(workers) {
  const early = new Map([
    ['dev-preview.test.ts', 'test-browser-preview.mjs'],
    ['knowledge-snapshot.test.ts', 'test-manual-snapshot.mjs'],
    ['knowledge-snapshot-version.test.ts', 'test-version-snapshot.mjs'],
  ].map(([file, entry]) => [path.join(rootDir, 'tests', file), path.join(rootDir, 'scripts', entry)]));
  return workers.map(file => early.get(file) ?? file);
}

export function runTests({ isolated = false } = {}) {
  const testsDir = path.join(rootDir, 'tests');
  const files = readdirSync(testsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.test\.(ts|mjs)$/.test(entry.name))
    .map((entry) => path.join(testsDir, entry.name))
    .sort();
  if (files.length === 0) throw new Error('tests/ 中没有找到 *.test.ts 或 *.test.mjs 文件。');
  // 显式传文件列表，Windows/Unix 都不依赖 shell 展开通配符。
  const reporters = process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY
    ? ['--test-reporter=spec', '--test-reporter-destination=stdout',
      '--test-reporter=./scripts/lib/github-test-summary.mjs', '--test-reporter-destination=stdout'] : [];
  const workers = testWorkers(files, isolated);
  run(process.execPath, ['--import', 'tsx', '--test', ...reporters, ...(isolated ? workers : scheduleWorkers(workers))]);
}

if (isMain(import.meta.url)) main(() => runTests({ isolated: process.argv.includes('--isolated') }), 'test');

