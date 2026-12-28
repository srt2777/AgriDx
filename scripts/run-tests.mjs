import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { availableParallelism, tmpdir, totalmem } from 'node:os';
import { batchReaders, calculationReaders, catalogReaders, manualReaders, sessionReaders } from './lib/manual-readers.mjs';
import { appendSummary } from './lib/github-test-summary.mjs';
import { isMain, rootDir } from './lib/process.mjs';

export function testWorkers(files, isolated = false) {
  if (isolated) return files;
  const readers = new Set([...manualReaders, ...batchReaders, ...catalogReaders, ...calculationReaders, ...sessionReaders].map(name => path.join(rootDir, 'tests', name)));
  if (readers.size !== manualReaders.length + batchReaders.length + catalogReaders.length + calculationReaders.length + sessionReaders.length || [...readers].some(file => !files.includes(file))) {
    throw new Error('只读手册测试清单有重复或缺失的文件，请核对 scripts/lib/manual-readers.mjs');
  }
  return [path.join(rootDir, 'scripts/test-manual-readers.mjs'), path.join(rootDir, 'scripts/test-batch-readers.mjs'),
    path.join(rootDir, 'scripts/test-catalog-readers.mjs'), path.join(rootDir, 'scripts/test-pure-readers.mjs'),
    path.join(rootDir, 'scripts/test-session-readers.mjs'), ...files.filter(file => !readers.has(file))];
}

// Node sorts the --test paths after expansion. Start the full browser
// preview and both reload suites early, so lighter files can finish in
// parallel. Each entry point imports exactly one suite in its own process.
export function scheduleWorkers(workers) {
  const early = new Map([
    ['dev-preview.test.ts', 'test-browser-preview.mjs'],
    // Start the other long full-archive checks before the short API tail.
    ['archive-retrieval-tiers.test.ts', 'test-manual-tiers.mjs'],
    ['knowledge-library.test.ts', 'test-manual-view.mjs'],
    ['knowledge-catalog.test.ts', 'test-model-catalog.mjs'],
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
  // Keep one serial slot for the low-memory tests while the browser and
  // archive workers are live. Each file still gets its own process. Full
  // snapshot readers and the two large build fixtures belong to pass 2.
  const large = new Set([
    'archive-validation.test.ts', 'build-identity.test.ts', 'knowledge-hybrid-retrieval.test.ts', 'literature-agent.test.ts',
  ]);
  const tests = path.join(rootDir, 'tests');
  const small = file => file === path.join(rootDir, 'scripts/test-pure-readers.mjs') ||
    path.dirname(file) === tests && !large.has(path.basename(file));
  const fixtures = workers.filter(file => small(file));
  const later = workers.filter(file => !early.has(file) && !small(file));
  if (!later.length) return [normal];
  return [{ files, fixtures, heap: ['--max-semi-space-size=48', '--v8-pool-size=2'], parallel: ['--test-concurrency=2'] },
    { ...normal, files: later }];
}

function testProcess(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: rootDir, stdio: 'inherit', shell: false, env });
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (status === 0) resolve();
      else reject(new Error('测试进程失败 (' + (signal ?? status) + ')'));
    });
  });
}

export async function runTests({ isolated = false } = {}) {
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
  async function runAll(env) {
    const failures = [];
    for (const [index, pass] of passes.entries()) {
      const { heap, parallel, files: paths, fixtures } = pass;
      if (capacity.ci) console.log('[test] cores=%d memoryMiB=%d workers=%s pass=%d/%d files=%d',
        capacity.cores, Math.floor(capacity.bytes / (1024 ** 2)), parallel[0]?.split('=')[1] ?? 'auto',
        index + 1, passes.length, paths.length);
      if (passes.length > 1 && process.env.GITHUB_STEP_SUMMARY) {
        appendSummary(index === 0 ? '## 浏览器预览、历史快照和独立测试夹具' : '## 其余独立与集成测试');
      }
      const args = [...heap, '--import', 'tsx', ...costs, '--test'];
      const tasks = [testProcess([...args, ...parallel, ...reporters, ...paths], env)];
      if (fixtures?.length) {
        console.log('[test] isolated fixture workers=1 files=%d', fixtures.length);
        tasks.push(testProcess([...args, '--test-concurrency=1', ...reporters, ...fixtures], env));
      }
      // Wait for both reporters, including cleanup after an assertion or a
      // killed worker. Run later files too, then propagate every failure.
      for (const result of await Promise.allSettled(tasks)) {
        if (result.status === 'rejected') failures.push(result.reason);
      }
    }
    if (failures.length) throw new AggregateError(failures, failures.map(error => error.message).join(' / '));
  }
  // Each worker still has a fresh heap and module graph. Share only V8's
  // compiled code within this run, and leave coverage instrumentation alone.
  if (process.env.NODE_COMPILE_CACHE || process.env.NODE_DISABLE_COMPILE_CACHE ||
      process.env.NODE_V8_COVERAGE || process.env.NODE_OPTIONS?.includes('test-coverage')) {
    await runAll(process.env);
    return;
  }
  const cache = mkdtempSync(path.join(tmpdir(), 'agridx-test-compile-'));
  try {
    await runAll({ ...process.env, NODE_COMPILE_CACHE: cache });
  } finally {
    rmSync(cache, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (isMain(import.meta.url)) {
  try { await runTests({ isolated: process.argv.includes('--isolated') }); }
  catch (error) { console.error('[test]', error.message); process.exitCode = 1; }
}

