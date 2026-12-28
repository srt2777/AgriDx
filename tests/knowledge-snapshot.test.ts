import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { observeSnapshotReads } from './helpers/snapshot-read';
import { archiveEntryFiles, archiveHierarchyFiles } from '../server/knowledge/archive-index.mjs';
import { evidenceEditions } from '../server/knowledge/types';
import { loadKnowledgeBase, manualEntryViews, prepareChunk, retrieve, stats } from '../server/knowledge/retriever';
import { getKnowledgeCatalog, loadKnowledgeCatalog } from '../server/knowledge/catalog';
import { loadKnowledgeSnapshot, reloadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { queryWithoutIdentity } from '../server/knowledge/scope';

const index = path.resolve('知识库/整理后的知识库/农用拖拉机知识库');
const question = '东方红 LF804S 启动机不转';

test('检索、目录和统计初始化共用一次归档读取，重复入口不再读取文件', t => {
  const reads = new Map<string, number>();
  const original = fs.readFileSync;
  observeSnapshotReads(t, (...args) => {
    const file = String(args[0]);
    reads.set(file, (reads.get(file) ?? 0) + 1);
    return original(...args);
  });
  const snapshot = reloadKnowledgeSnapshot();
  const initialReadCount = [...reads.values()].reduce((a, b) => a + b, 0);
  const loaded = loadKnowledgeBase();
  const catalog = loadKnowledgeCatalog();
  loadKnowledgeBase(); loadKnowledgeCatalog();
  const matches = retrieve(question);
  assert.ok(matches.length > 0);
  assert.equal(loadKnowledgeSnapshot(), snapshot);
  assert.equal(loaded.chunkCount, stats().chunks);
  assert.equal(stats().archivedEntries, catalog.totals.archivedEntries);
  assert.equal(stats().totalEntries, catalog.totals.entries);
  assert.equal(stats().learningEntries, catalog.totals.learningEntries);
  assert.equal(catalog.totals.mappedEntries, stats().archivedEntries);
  assert.equal([...reads.values()].reduce((a, b) => a + b, 0), initialReadCount);
  for (const name of [...archiveEntryFiles(index), 'sources.json', ...archiveHierarchyFiles(index), 'kb-version.json']) assert.equal(reads.get(path.join(index, name)), 1, name);
  for (const [file, count] of reads) assert.equal(count, 1, `repeated read: ${file}`);
});

test('共享证据保留正文、引用、型号与配置，调用方不能污染缓存', () => {
  const snapshot = loadKnowledgeSnapshot();
  const catalog = getKnowledgeCatalog();
  assert.throws(() => { catalog.totals.entries = 0; }, TypeError);
  assert.throws(() => { snapshot.chunks[0].text = 'corrupted'; }, TypeError);
  const symptom = snapshot.retrievalOrganization.symptoms.find(item => item.id === 'coolant-hot')!;
  assert.ok(symptom.componentIds.includes('cooling'));
  assert.throws(() => { (symptom.terms as string[]).push('corrupted'); }, TypeError);
  assert.throws(() => { (snapshot.manualSourceIds as string[]).push('corrupted'); }, TypeError);
  const selected = getKnowledgeCatalog({ brand: '东方红', model: 'LF804S' }).selected!;
  for (const entry of selected.entries) {
    const original = snapshot.chunks.find(chunk => chunk.entryId === entry.entryId)!;
    assert.equal(entry.content, original.text);
    assert.equal(entry.sourceId, original.sourceId);
    assert.equal(entry.locator, original.locator);
    assert.equal(entry.scopeBoundary, original.scopeBoundary);
    assert.equal(entry.version, original.version);
  }
  const su = getKnowledgeCatalog({ brand: '久保田', model: 'LX2620SUHSD', component: 'cab' }).selected!;
  assert.ok(su.entries.some(entry => entry.configuration === 'ROPS'));
  assert.ok(su.entries.every(entry => entry.configuration !== 'CAB'));
  assert.throws(() => getKnowledgeCatalog({ brand: '久保田', model: 'LX2620HSDCX' }), RangeError);
  assert.equal(stats().archivedEntries, catalog.totals.archivedEntries);
});

test('按编号和预编译取得的机型资料保留相同的风险、引用和适用范围', () => {
  const row = loadKnowledgeSnapshot().chunks.find(c => c.entryId && c.entryType === '机型资料' &&
    !c.diagnosticMetadata && !c.faultCodes && !/现象|症状|原因/.test(c.text) && c.pages && c.editionEvidence?.length);
  assert.ok(row?.entryId);
  const views = manualEntryViews(row.entryId);
  const records = evidenceEditions(row);
  assert.equal(views.length, records.length);
  for (const record of records) {
    const result = views.find(view => view.sourceId === record.sourceId);
    assert.ok(result?.diagnosticMetadata);
    assert.deepEqual(result, prepareChunk(record).chunk);
    if (record.pages) assert.ok(Object.isFrozen(record.pages));
  }
  assert.equal(row.diagnosticMetadata, undefined);
});

test('目录校验失败不会切换检索、统计、目录或型号识别，修复后可整体重载', t => {
  const previous = loadKnowledgeSnapshot();
  const beforeReply = retrieve(question);
  const targetSource = beforeReply.find(chunk => chunk.sourceId)!.sourceId;
  const crossBook = previous.chunks.find(c => c.editionEvidence?.some(e => e.sourceId !== targetSource))!;
  const secondary = crossBook.editionEvidence!.find(e => e.sourceId !== targetSource)!;
  const unrelated = previous.chunks.find(c => c.entryId && c.sourceId && c.sourceId !== targetSource &&
    c.sourceId !== secondary.sourceId && !c.editionEvidence?.length)!;
  const beforeStats = stats();
  const beforeScope = queryWithoutIdentity('SM-SNAPSHOT.98765 启动困难');
  const original = fs.readFileSync;
  let invalid = true;
  const mock = observeSnapshotReads(t, (...args) => {
    const file = String(args[0]);
    const data = original(...args);
    if (file === path.join(index, 'sources.json')) {
      const sources = JSON.parse(String(data));
      sources.find((source: { source_id: string }) => source.source_id === targetSource).version = 'SM-SNAPSHOT.98765';
      sources.find((source: { source_id: string }) => source.source_id === secondary.sourceId).title = '分册标题变更';
      return JSON.stringify(sources);
    }
    if (invalid && file === path.join(index, 'hierarchy.json')) {
      const hierarchy = JSON.parse(String(data));
      hierarchy.entries.pop();
      return JSON.stringify(hierarchy);
    }
    return data;
  });
  assert.throws(() => reloadKnowledgeSnapshot(), /尚未维护分层导航/);
  assert.equal(loadKnowledgeSnapshot(), previous);
  assert.deepEqual(retrieve(question), beforeReply);
  assert.deepEqual(stats(), beforeStats);
  assert.equal(getKnowledgeCatalog(), previous.getCatalog());
  assert.equal(queryWithoutIdentity('SM-SNAPSHOT.98765 启动困难'), beforeScope);
  invalid = false;
  const next = reloadKnowledgeSnapshot();
  assert.notEqual(next, previous);
  const changed = next.getEntry(crossBook.entryId!)?.editionEvidence?.find(e => e.sourceId === secondary.sourceId);
  assert.equal(changed?.sourceTitle, '分册标题变更');
  assert.notEqual(secondary.sourceTitle, changed?.sourceTitle);
  assert.equal(next.getEntry(unrelated.entryId!), unrelated);
  assert.equal(getKnowledgeCatalog(), next.getCatalog());
  assert.equal(stats().archivedEntries, next.getCatalog().totals.archivedEntries);
  assert.ok(retrieve(question).some(chunk => chunk.sourceId === targetSource && chunk.version === 'SM-SNAPSHOT.98765'),
    'a successful reload invalidates router metadata and retrieval cache together');
  assert.equal(queryWithoutIdentity('SM-SNAPSHOT.98765 启动困难').trim(), '启动困难');
  mock.mock.restore();
  reloadKnowledgeSnapshot();
});

test('通用框架校验失败同样保留目录、诊断缓存及健康统计的完整快照', t => {
  const previous = loadKnowledgeSnapshot();
  const reply = retrieve(question);
  const previousStats = stats();
  const original = fs.readFileSync;
  observeSnapshotReads(t, (...args) => {
    const data = original(...args);
    if (String(args[0]) !== path.join(index, '通用框架.json')) return data;
    const framework = JSON.parse(String(data));
    framework.links[0].entryId = 'KB-MISSING-COMMON-ENTRY';
    return JSON.stringify(framework);
  });
  assert.throws(() => reloadKnowledgeSnapshot(), /通用关联/);
  assert.equal(loadKnowledgeSnapshot(), previous);
  assert.deepEqual(stats(), previousStats);
  assert.deepEqual(retrieve(question), reply);
  assert.equal(getKnowledgeCatalog(), previous.getCatalog());
});

test('归档损坏和普通知识读取失败均保留上一个完整快照', t => {
  const previous = loadKnowledgeSnapshot();
  const original = fs.readFileSync;
  let failure = 'archive';
  observeSnapshotReads(t, (...args) => {
    const file = String(args[0]);
    if (failure === 'archive' && file === path.join(index, 'entries.jsonl')) return '{ invalid JSON';
    if (failure === 'generic' && file.includes('01_通用原理') && file.endsWith('.md')) throw new Error('simulated read failure');
    return original(...args);
  });
  assert.throws(() => reloadKnowledgeSnapshot(), SyntaxError);
  assert.equal(loadKnowledgeSnapshot(), previous);
  failure = 'generic';
  assert.throws(() => reloadKnowledgeSnapshot(), /simulated read failure/);
  assert.equal(loadKnowledgeSnapshot(), previous);
});

test('重载只共享输入一致的已核数据，正文和角色变化须重新校验', t => {
  const previous = loadKnowledgeSnapshot();
  const original = fs.readFileSync;
  const entry = previous.chunks.find(row => row.sourceId && row.entryId)!;
  const body = path.resolve(entry.source);
  const roleFile = path.join(index, 'entry-roles.jsonl');
  let mode = 'unchanged';
  let bodyReads = 0;
  observeSnapshotReads(t, (...args) => {
    const file = String(args[0]);
    if (file === body) {
      bodyReads++;
      if (mode === 'body') return '## NOT-THE-SAME｜编号变化\n待核实';
    }
    if (mode === 'roles' && file === roleFile) return '{"entry_id":"NOT-AN-ENTRY","unknown":true}';
    return original(...args);
  });
  const next = reloadKnowledgeSnapshot();
  assert.notEqual(next, previous);
  assert.equal(next.getEntry(entry.entryId!), entry);
  assert.equal(bodyReads, 1);
  assert.equal(next.snapshotSha, previous.snapshotSha);
  assert.equal(next.snapshotSha256, previous.snapshotSha256);
  mode = 'body';
  assert.throws(() => reloadKnowledgeSnapshot(), /知识章节缺失/);
  assert.equal(bodyReads, 2);
  mode = 'roles';
  assert.throws(() => reloadKnowledgeSnapshot(), /entry-roles.jsonl含未知字段/);
  assert.equal(loadKnowledgeSnapshot(), next);
  assert.equal(next.getEntry(entry.entryId!), entry);
});
