import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { batchReaders, catalogReaders, manualReaders } from '../scripts/lib/manual-readers.mjs';
import { rootDir } from '../scripts/lib/process.mjs';
import { testWorkers } from '../scripts/run-tests.mjs';

const readerFiles = [...manualReaders, ...batchReaders, ...catalogReaders].map((name) => path.join(rootDir, 'tests', name));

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
  assert.equal(workers.at(-1), added);
  assert.equal(new Set(readerFiles).size, readerFiles.length);
  assert.deepEqual([...readerFiles, ...workers.slice(3)].sort(), [...complete].sort());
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
  assert.deepEqual(workers.slice(3), isolated);
});
