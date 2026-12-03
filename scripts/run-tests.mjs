import { readdirSync } from 'node:fs';
import path from 'node:path';
import { isMain, main, rootDir, run } from './lib/process.mjs';

export function runTests() {
  const testsDir = path.join(rootDir, 'tests');
  const names = readdirSync(testsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.test\.(ts|mjs)$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  // Start the full-corpus tests early so the last worker is not left processing
  // a sequence of snapshot reloads after the rest of the suite has finished.
  const early = ['retrieval-tiers.test.ts', 'dev-preview.test.ts', 'knowledge-library.test.ts'];
  const ordered = [...early.filter((name) => names.includes(name)), ...names.filter((name) => !early.includes(name))];
  const files = ordered.map((name) => path.join(testsDir, name));
  if (files.length === 0) throw new Error('tests/ 中没有找到 *.test.ts 或 *.test.mjs 文件。');
  // 显式传文件列表，Windows/Unix 都不依赖 shell 展开通配符。
  run(process.execPath, ['--import', 'tsx', '--test', ...files]);
}

if (isMain(import.meta.url)) main(runTests, 'test');

