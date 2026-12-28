import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { batchReaders, calculationReaders, catalogReaders, manualReaders, sessionReaders } from '../scripts/lib/manual-readers.mjs';
import { rootDir } from '../scripts/lib/process.mjs';
import { verificationPasses, scheduleWorkers, testHeapOptions, testParallelism, testWorkers } from '../scripts/run-tests.mjs';

const readerFiles = [...manualReaders, ...batchReaders, ...catalogReaders, ...calculationReaders, ...sessionReaders].map((name) => path.join(rootDir, 'tests', name));

test('只读手册测试分组覆盖原清单一次，其他文件和新增文件默认单独运行', () => {
  const files = readdirSync(path.join(rootDir, 'tests'))
    .filter((name) => /\.test\.(ts|mjs)$/.test(name))
    .map((name) => path.join(rootDir, 'tests', name));
  const added = path.join(rootDir, 'tests', 'knowledge-new-reader.test.ts');
  const complete = [...files, added];
  const workers = testWorkers(complete);
  assert.equal(workers[0], path.join(rootDir, 'scripts/test-manual-readers.mjs'));
  assert.equal(workers[1], path.join(rootDir, 'scripts/test-batch-readers.mjs'));
  assert.equal(workers[2], path.join(rootDir, 'scripts/test-catalog-readers.mjs'));
  assert.equal(workers[3], path.join(rootDir, 'scripts/test-pure-readers.mjs'));
  assert.equal(workers[4], path.join(rootDir, 'scripts/test-session-readers.mjs'));
  assert.deepEqual(sessionReaders, ['knowledge-agrovoc-20261029.test.ts', 'retrieval-metadata.test.ts',
    'chat-api.test.ts', 'memory-api.test.ts']);
  assert.equal(workers.at(-1), added);
  assert.equal(new Set(readerFiles).size, readerFiles.length);
  assert.deepEqual([...readerFiles, ...workers.slice(5)].sort(), [...complete].sort());
  assert.deepEqual(testWorkers(complete, true), complete);
});

test('清单中的测试缺失时必须报错，不能静默跳过该套件', () => {
  for (const removed of readerFiles) {
    assert.throws(() => testWorkers(readerFiles.filter(file => file !== removed)), /缺失/);
  }
});

test('重新加载、冷启动和修改全局配置的测试保留进程隔离', () => {
  const isolated = [
    'knowledge-hybrid-retrieval.test.ts', 'knowledge-snapshot.test.ts', 'knowledge-snapshot-version.test.ts', 'archive-retrieval-tiers.test.ts',
    'knowledge-library.test.ts', 'dep-security-body-parser.test.ts', 'dev-preview.test.ts', 'literature-agent.test.ts',
  ].map(name => path.join(rootDir, 'tests', name));
  const workers = testWorkers([...readerFiles, ...isolated]);
  assert.deepEqual(workers.slice(5), isolated);
});

test('前置预览和重载测试仍各自隔离，入口逐一映射，不漏跑或重复任何文件', () => {
  const tests = path.join(rootDir, 'tests');
  const files = readdirSync(tests).filter(name => /\.test\.(ts|mjs)$/.test(name)).map(name => path.join(tests, name));
  const workers = testWorkers(files);
  const scheduled = scheduleWorkers(workers);
  assert.equal(new Set(scheduled).size, workers.length);
  assert.equal(scheduled.length, workers.length);
  const changed = scheduled.filter((file, i) => file !== workers[i]);
  assert.deepEqual(changed.map(file => path.basename(file)).sort(), [
    'test-browser-preview.mjs', 'test-manual-snapshot.mjs', 'test-manual-tiers.mjs',
    'test-manual-view.mjs', 'test-version-snapshot.mjs',
  ]);
  for (const [index, file] of scheduled.entries()) {
    if (file === workers[index]) continue;
    assert.equal(path.dirname(file), path.join(rootDir, 'scripts'));
    const entry = readFileSync(file, 'utf8').replace(/^\/\/.*$/gm, '').trim();
    assert.equal(entry, "import '../tests/" + path.basename(workers[index]) + "';");
  }
  assert.equal(path.basename([...scheduled].sort()[0]), 'test-batch-readers.mjs');
  assert.equal(path.basename([...scheduled].sort()[1]), 'test-browser-preview.mjs');
});

test('全库验证仅在内存充足的 CI 上调整新生代和并行回收，保留显式参数和覆盖率运行环境', () => {
  const options = { ci: true, bytes: 16 * 1024 ** 3, cores: 4, flags: '', isolated: false, coverage: false };
  assert.deepEqual(testHeapOptions(options), ['--max-semi-space-size=48', '--v8-pool-size=1']);
  assert.deepEqual(testHeapOptions({ ...options, cores: 2 }), ['--max-semi-space-size=32']);
  for (const patch of [
    { ci: false }, { isolated: true }, { coverage: true }, { bytes: 8 * 1024 ** 3 }, { cores: 8 },
    { flags: '--v8-pool-size=2' }, { flags: '--v8_pool_size=1' }, { flags: '--max_semi_space_size=12' }, { flags: '--max-old-space-size=2048' }, { flags: '--experimental-test-coverage' },
  ]) assert.deepEqual(testHeapOptions({ ...options, ...patch }), []);
});

test('只在内存充足的四核 CI 上使用四个独立测试进程', () => {
  const runner = { ci: true, bytes: 20 * 1024 ** 3, cores: 4, flags: '', isolated: false, coverage: false };
  assert.deepEqual(testParallelism(runner), ['--test-concurrency=4']);
  for (const patch of [
    { ci: false }, { isolated: true }, { coverage: true }, { bytes: 16 * 1024 ** 3 }, { cores: 2 }, { cores: 8 },
    { flags: '--test-concurrency=2' }, { flags: '--max_old_space_size=2048' }, { flags: '--experimental-test-coverage' },
  ]) assert.deepEqual(testParallelism({ ...runner, ...patch }), []);
});

test('内存受限的 Linux 执行机分开验证浏览器和其他大目录，仍逐一执行全部入口', () => {
  const runner = { ci: true, platform: 'linux', bytes: 16 * 1024 ** 3, cores: 4, flags: '', isolated: false, coverage: false };
  const tests = path.join(rootDir, 'tests');
  const files = readdirSync(tests).filter(name => /\.test\.(ts|mjs)$/.test(name)).map(name => path.join(tests, name));
  const workers = scheduleWorkers(testWorkers(files));
  const passes = verificationPasses(workers, runner);
  assert.equal(passes.length, 2);
  assert.deepEqual(passes.flatMap(pass => [...pass.files, ...(pass.fixtures ?? [])]).sort(), [...workers].sort());
  assert.equal(catalogReaders[0], 'knowledge-catalog.test.ts');
  assert.ok(!workers.includes(path.join(tests, catalogReaders[0])));
  const light = passes[0].fixtures.map(file => path.basename(file));
  for (const name of ['tencent-deploy.test.ts', 'test-pure-readers.mjs', 'dep-security-body-parser.test.ts']) {
    assert.ok(light.includes(name), name);
  }
  for (const name of ['test-manual-readers.mjs', 'test-catalog-readers.mjs', 'test-session-readers.mjs',
    'test-version-snapshot.mjs', 'test-manual-tiers.mjs', 'build-identity.test.ts',
    'knowledge-hybrid-retrieval.test.ts', 'test-manual-view.mjs',
    'literature-agent.test.ts']) {
    assert.ok(passes[1].files.some(file => path.basename(file) === name), name);
    assert.ok(!light.includes(name), name);
  }
  assert.equal(passes[1].fixtures, undefined);
  assert.deepEqual(passes[0].files.map(file => path.basename(file)).sort(),
    ['test-batch-readers.mjs', 'test-browser-preview.mjs', 'test-manual-snapshot.mjs']);
  assert.deepEqual(passes[0].parallel, ['--test-concurrency=2']);
  assert.deepEqual(passes[1].parallel, []);
  for (const patch of [
    { ci: false }, { platform: 'win32' }, { coverage: true }, { isolated: true },
    { bytes: 20 * 1024 ** 3 }, { cores: 8 }, { flags: '--test-concurrency=3' }, { flags: '--v8-pool-size=2' },
  ]) {
    const result = verificationPasses(workers, { ...runner, ...patch });
    assert.equal(result.length, 1);
    assert.deepEqual(result[0].files, workers);
  }
});
