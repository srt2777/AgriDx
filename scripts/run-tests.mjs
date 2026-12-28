import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { availableParallelism, tmpdir, totalmem } from 'node:os';
import { batchReaders, calculationReaders, catalogReaders, manualReaders } from './lib/manual-readers.mjs';
import { appendSummary } from './lib/github-test-summary.mjs';
import { isMain, main, rootDir, run } from './lib/process.mjs';

export function testWorkers(files, isolated = false) {
  if (isolated) return files;
  const readers = new Set([...manualReaders, ...batchReaders, ...catalogReaders, ...calculationReaders].map(name => path.join(rootDir, 'tests', name)));
  if (readers.size !== manualReaders.length + batchReaders.length + catalogReaders.length + calculationReaders.length || [...readers].some(file => !files.includes(file))) {
    throw new Error('只读手册测试清单有重复或缺失的文件，请核对 scripts/lib/manual-readers.mjs');
  }
  return [path.join(rootDir, 'scripts/test-manual-readers.mjs'), path.join(rootDir, 'scripts/test-batch-readers.mjs'),
    path.join(rootDir, 'scripts/test-catalog-readers.mjs'), path.join(rootDir, 'scripts/test-pure-readers.mjs'),
    ...files.filter(file => !readers.has(file))];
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

// Full archive tests allocate many short-lived objects while verifying
// each independent generation. Leave small machines, user heap settings,
// coverage and isolated runs alone. This changes neither test selection
// nor the number of workers, their deadlines or their old-space limits.
// Each 4-core Actions runner executes three test processes concurrently.
// Give each one a GC helper, not another entire machine's thread pool.
export function testHeapOptions({ ci, bytes, cores, flags, coverage, isolated }) {
  const workers = Math.max(1, cores - 1);
  if (!ci || isolated || coverage || /(?:max[-_](?:semi|old)[-_]space[-_]size|test[-_]coverage|v8[-_]pool[-_]size)/.test(flags)) return [];
  if (bytes < Math.max(10, 5 * workers) * 1024 ** 3) return [];
  if (cores === 4) return ['--max-semi-space-size=48', '--v8-pool-size=1'];
  return ['--max-semi-space-size=32'];
}

// A standard four-core Actions runner otherwise leaves a core idle for
// the parent test reporter. Limit this to large workers with room for
// four independent processes and the preview worker. Respect explicit
// machine, heap and coverage settings, including a local isolated run.
export function testParallelism({ ci, bytes, cores, flags, coverage, isolated }) {
  if (!ci || isolated || coverage || cores !== 4 || bytes < 20 * 1024 ** 3) return [];
  if (/(?:test[-_]concurrency|test[-_]coverage|max[-_](?:semi|old)[-_]space[-_]size)/.test(flags)) return [];
  return ['--test-concurrency=4'];
}

// On the 16 GiB Linux runner, the raw preview owns two independent
// runtimes. Its 6–7 GiB peak can coincide with two other 5 GiB readers.
// Keep one additional reader active until the preview exits. Other files
// retain their default concurrency, ordered by node:test in each pass.
export function verificationPasses(workers, capacity) {
  const { ci, platform, bytes, cores, flags, isolated, coverage } = capacity;
  const normal = { files: workers, heap: testHeapOptions(capacity), parallel: testParallelism(capacity) };
  if (!ci || platform !== 'linux' || isolated || coverage || cores !== 4 ||
      bytes < 14 * 1024 ** 3 || bytes >= 19 * 1024 ** 3 ||
      /(?:test[-_]concurrency|test[-_]coverage|max[-_](?:semi|old)[-_]space[-_]size|v8[-_]pool[-_]size)/.test(flags)) return [normal];
  const names = ['test-browser-preview.mjs', 'test-batch-readers.mjs', 'test-manual-snapshot.mjs'];
  const early = new Set(names.map(file => path.join(rootDir, 'scripts', file)));
  const files = workers.filter(file => early.has(file));
  if (files.length !== names.length || files.length === workers.length) return [normal];
  return [{ files, heap: ['--max-semi-space-size=48', '--v8-pool-size=2'], parallel: ['--test-concurrency=2'] },
    { ...normal, files: workers.filter(file => !early.has(file)) }];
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
  const memory = totalmem();
  const capacity = {
    ci: process.env.GITHUB_ACTIONS === 'true',
    bytes: Math.min(memory, process.constrainedMemory?.() || memory),
    cores: availableParallelism(),
    platform: process.platform,
    flags: [process.env.NODE_OPTIONS, ...process.execArgv].join(' '),
    coverage: !!process.env.NODE_V8_COVERAGE,
    isolated,
  };
  const passes = verificationPasses(isolated ? workers : scheduleWorkers(workers), capacity);
  const costs = capacity.ci && !isolated && !capacity.coverage
    ? ['--import', './scripts/lib/test-cost.mjs'] : [];
  function runAll(env) {
    const failures = [];
    for (const [index, pass] of passes.entries()) {
      const { heap, parallel, files: paths } = pass;
      if (capacity.ci) console.log('[test] cores=%d memoryMiB=%d workers=%s pass=%d/%d files=%d',
        capacity.cores, Math.floor(capacity.bytes / (1024 ** 2)), parallel[0]?.split('=')[1] ?? 'auto',
        index + 1, passes.length, paths.length);
      if (passes.length > 1 && process.env.GITHUB_STEP_SUMMARY) {
        appendSummary(index === 0 ? '## 浏览器预览和历史快照' : '## 其余独立与集成测试');
      }
      const args = [...heap, '--import', 'tsx', ...costs, '--test', ...parallel, ...reporters, ...paths];
      try { run(process.execPath, args, { env }); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw failures[0];
  }
  // Each worker still has a fresh heap and module graph. Share only V8's
  // compiled code within this run, and leave coverage instrumentation alone.
  if (process.env.NODE_COMPILE_CACHE || process.env.NODE_DISABLE_COMPILE_CACHE ||
      process.env.NODE_V8_COVERAGE || process.env.NODE_OPTIONS?.includes('test-coverage')) {
    runAll(process.env);
    return;
  }
  const cache = mkdtempSync(path.join(tmpdir(), 'agridx-test-compile-'));
  try {
    runAll({ ...process.env, NODE_COMPILE_CACHE: cache });
  } finally {
    rmSync(cache, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (isMain(import.meta.url)) main(() => runTests({ isolated: process.argv.includes('--isolated') }), 'test');

