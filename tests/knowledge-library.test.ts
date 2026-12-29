import assert from 'node:assert/strict';
import fs from 'node:fs';
import { observeSnapshotReads } from './helpers/snapshot-read';
import path from 'node:path';
import { test } from 'node:test';
import { iterateArchiveLines } from '../server/knowledge/archive-index.mjs';
import { getKnowledgeCatalog } from '../server/knowledge/catalog';
import { CatalogWindow } from '../server/knowledge/catalog-window';
import { loadKnowledgeSnapshot, reloadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { LEARNING_INDEXES } from '../server/knowledge/learning';
import { retrieve, stats } from '../server/knowledge/retriever';
import { parseKnowledgeCatalog } from '../src/features/knowledge/catalog-api';

const archiveIndex = '知识库/整理后的知识库/农用拖拉机知识库';
let archiveCount = 0;
for (const line of iterateArchiveLines(archiveIndex)) {
  assert.ok(line.trim());
  archiveCount++;
}
const learningCount = LEARNING_INDEXES.reduce((count, file) => count + fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).length, 0);
const totalCount = archiveCount + learningCount;

// Use a separate, literal Markdown reader as the test oracle. Searching the
// whole card for each row could find a neighbour's identical body. Splitting
// the remainder of a large card for every edition was also quadratic.
function archiveSections(file: string) {
  const sections = new Map<string, string>();
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const block of text.split(/^## /m).slice(1)) {
    const end = block.indexOf('\n');
    if (end < 0) continue;
    const heading = block.slice(0, end);
    if (!heading.includes('｜')) continue;
    assert.ok(!sections.has(heading), heading);
    sections.set(heading, block.slice(end + 1).trim());
  }
  return sections;
}

function verifyLibraryRecords() {
  // Each collection preserves its original index order even when the two
  // collections are interleaved. Compare every row to its corresponding
  // record immediately and retain only IDs for the global duplicate check.
  interface Reference {
    entry_id: string;
    title: string;
    knowledge_path: string;
    models: string[];
    edition_evidence?: { source_id: string; locator: string; summary: string; models: string[] }[];
  }
  function* learningLines() {
    for (const file of LEARNING_INDEXES) {
      for (const line of fs.readFileSync(file, 'utf8').trim().split(/\r?\n/)) yield line;
    }
  }
  const records = { archive: iterateArchiveLines(archiveIndex), learning: learningLines() };
  const ids = new Set<string>();
  const collections = { archive: 0, learning: 0 };
  const documents = new Map<string, Map<string, string>>();
  const learning = new Map<string, string>();
  const first = getKnowledgeCatalog({ collection: 'all' });
  assert.equal(parseKnowledgeCatalog(first), first);
  assert.equal(first.totals.entries, totalCount);
  assert.equal(first.library!.total, first.totals.entries);
  assert.deepEqual(new Set(first.library!.entries.map(entry => entry.collection)), new Set(['archive', 'learning']));
  for (let page = 1; page <= Math.ceil(first.library!.total / first.library!.pageSize); page++) {
    const catalog = getKnowledgeCatalog({ collection: 'all', page: String(page) });
    // Every page shares the already validated snapshot tree and common framework.
    // Check their identity, then validate the changing page data independently.
    assert.equal(catalog.brands, first.brands);
    assert.equal(catalog.common, first.common);
    const pageCatalog = { ...catalog, brands: [], common: undefined };
    assert.equal(parseKnowledgeCatalog(pageCatalog), pageCatalog);
    const library = catalog.library!;
    assert.equal(library.page, page);
    for (const entry of library.entries) {
      assert.ok(!ids.has(entry.entryId), entry.entryId);
      ids.add(entry.entryId);
      collections[entry.collection]++;
      const record = records[entry.collection].next();
      assert.ok(!record.done, entry.entryId);
      const index: Reference = JSON.parse(record.value);
      assert.equal(entry.entryId, index.entry_id);
      assert.equal(entry.title, index.title);
      assert.equal(entry.knowledgePath, index.knowledge_path);
      const body = entry.content.replace(/\r\n/g, '\n');
      const file = entry.knowledgePath;
      if (entry.collection === 'learning') {
        if (!learning.has(file)) learning.set(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
        assert.ok(learning.get(file)!.includes(body), entry.entryId);
        assert.equal(entry.diagnosticEvidence, false);
        continue;
      }
      if (!documents.has(file)) documents.set(file, archiveSections(file));
      const sections = documents.get(file)!;
      const heading = entry.entryId + '｜' + entry.title;
      const section = sections.get(heading);
      assert.ok(section, heading);
      sections.delete(heading);
      if (index.edition_evidence?.length) {
        const lines = section.split('\n');
        const citations = lines.filter(line => line.startsWith('- 分册依据：'));
        assert.equal(citations.length, index.edition_evidence.length);
        for (const edition of index.edition_evidence) {
          const reference = `- 分册依据：${edition.source_id}｜${edition.locator}`;
          assert.ok(citations.some(line => line === reference || line.startsWith(reference + '｜')), reference);
          if (citations.includes(reference + '｜同表同值')) {
            const figures = lines.filter(line => line.startsWith('- 图表查值：'));
            assert.equal(figures.length, 1, reference);
            assert.equal(figures[0].split('｜')[1], edition.summary, reference);
            assert.ok(edition.models.every((name: string) => index.models.includes(name)), reference);
          }
        }
        const otherFigures = lines.filter(line => /^- 分册图表(?:查值|边界)：/.test(line));
        for (const line of otherFigures) {
          const [sourceId, , answer] = line.replace(/^- 分册图表(?:查值|边界)：/, '').split('｜');
          assert.ok(index.edition_evidence.some((view: {source_id: string; summary: string}) => view.source_id === sourceId && answer && view.summary.includes(answer)), line);
        }
        const otherFaultRows = lines.filter(line => line.startsWith('- 分册故障表：'));
        for (const row of otherFaultRows) {
          const [sourceId, ...fields] = row.slice('- 分册故障表：'.length).split('｜');
          assert.ok(index.edition_evidence.some((view: { source_id: string }) => view.source_id === sourceId), row);
          assert.equal(fields.length, 5, row);
          assert.ok(fields.every(text => text.trim()), row);
        }
        const editionLines = new Set([...citations, ...otherFigures, ...otherFaultRows]);
        const primary = lines.filter(line => !editionLines.has(line)).join('\n').trim();
        assert.equal(body, primary, entry.entryId);
      } else {
        assert.equal(body, section, entry.entryId);
      }
    }
  }
  assert.equal(records.archive.next().done, true);
  assert.equal(records.learning.next().done, true);
  assert.equal(ids.size, totalCount);
  assert.deepEqual(collections, { archive: archiveCount, learning: learningCount });
}


test('轮换目录缓存同时限制数量与长度，超限内容仍给当前请求', () => {
  const text = new CatalogWindow<object, string>(2, 6);
  const keys = Array.from({ length: 6 }, () => ({}));
  for (let i = 0; i < 4; i++) assert.equal(text.remember(keys[i], '车' + i), '车' + i);
  assert.equal(text.get(keys[0]), '车0');
  assert.equal(text.get(keys[3]), '车3');
  assert.equal(text.get({}), undefined);
  text.remember(keys[4], '机型甲');
  assert.equal(text.get(keys[0]), undefined);
  assert.equal(text.get(keys[2]), '车2');
  text.remember(keys[5], '拖拉机乙');
  assert.equal(text.get(keys[2]), undefined);
  assert.equal(text.get(keys[4]), '机型甲');
  assert.equal(text.remember(keys[0], '1234567'), '1234567');
  assert.equal(text.get(keys[0]), undefined);
  assert.equal(text.get(keys[5]), '拖拉机乙');
});

test('统一目录在原始换行及强制CRLF加载下逐页覆盖全部原编号、唯一正文和类别', t => {
  verifyLibraryRecords();
  const before = loadKnowledgeSnapshot();
  const entry = before.chunks.find(row => row.entryId && row.sourceId)!;
  const digest = before.snapshotSha256;
  const rawRegistry = fs.readFileSync(path.join(archiveIndex, 'sources.json'), 'utf8');
  const read = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = read(...args);
    return typeof data === 'string' ? data.replace(/\r?\n/g, '\r\n') : data;
  });
  try {
    const after = reloadKnowledgeSnapshot();
    assert.notEqual(after, before);
    assert.equal(after.getEntry(entry.entryId!), entry);
    assert.equal(before.snapshotSha256, digest);
    assert.equal(after.snapshotSha256 === digest, rawRegistry === rawRegistry.replace(/\r?\n/g, '\r\n'));
    verifyLibraryRecords();
  } finally {
    mock.mock.restore();
    reloadKnowledgeSnapshot();
  }
});

test('翻页后按编号区分主册、分册与通识，继续按机型过滤', () => {
  const id = 'KB-JD-6R-OMAL211531-L3-RIM-FND-P290-001';
  const learning = getKnowledgeCatalog({ collection: 'learning', q: 'TK-0001' }).library!;
  assert.equal(learning.entries[0].entryId, 'TK-0001');
  assert.equal(getKnowledgeCatalog({ collection: 'learning', entry: id }).library!.total, 0);
  const primary = getKnowledgeCatalog({ entry: id }).library!.entries[0];
  const q = id + ' SRC-JD-OMETN78776-L3-EU';
  const alternate = getKnowledgeCatalog({ q, brand: '约翰迪尔', model: '6140R' }).library!.entries[0];
  if (primary.collection !== 'archive' || alternate.collection !== 'archive') assert.fail('应保留分册证据');
  assert.equal(primary.entryId, alternate.entryId);
  assert.equal(primary.sourceId, 'SRC-JD-OMAL211531-L3-NA');
  assert.match(primary.locator, /物理第290/);
  assert.equal(alternate.sourceId, 'SRC-JD-OMETN78776-L3-EU');
  assert.match(alternate.locator, /物理第300/);
  assert.equal(getKnowledgeCatalog({ q, brand: '约翰迪尔', model: '6110M' }).library!.total, 0);
  assert.equal(getKnowledgeCatalog({ entry: id }).library!.entries[0].entryId, id);
});

test('共同正文搜索保留类别隔离、中文关键词、大小写不敏感的编号及空结果分页', () => {
  for (const id of ['TK-0001', 'TK-1001', 'TK-6000', 'TK-6875', 'TK-6876', 'KB-YTO-LF-MANUAL-007']) {
    const library = getKnowledgeCatalog({ collection: 'all', q: id.toLowerCase() }).library!;
    assert.equal(library.total, 1, id);
    assert.equal(library.entries[0].entryId, id);
  }
  const body = getKnowledgeCatalog({ collection: 'learning', q: '牵引装置 动力输出轴' }).library!;
  assert.ok(body.entries.some(entry => entry.entryId === 'TK-0001'));
  assert.equal(getKnowledgeCatalog({ collection: 'archive', q: 'TK-6000' }).library!.total, 0);
  const empty = getKnowledgeCatalog({ collection: 'all', q: '不存在的知识UNIFIED-LIBRARY-TEST', page: '999999' }).library!;
  assert.deepEqual([empty.page, empty.total, empty.entries.length], [1, 0, 0]);
  const last = getKnowledgeCatalog({ collection: 'learning', page: '999999' }).library!;
  assert.equal(last.page, Math.ceil(learningCount / last.pageSize));
  assert.equal(last.entries.at(-1)!.entryId, 'TK-7019');
});

test('累计统计包含通识检索，保留维修证据集合与具体机型优先级', () => {
  const snapshot = loadKnowledgeSnapshot();
  assert.deepEqual(stats(), { chunks: totalCount + 9, archivedEntries: archiveCount, learningEntries: learningCount, totalEntries: totalCount });
  assert.equal(snapshot.chunks.filter(chunk => chunk.entryType === '通识学习').length, learningCount);
  const reply = retrieve('东方红 LF804S 启动机不转');
  assert.ok(reply.some(chunk => chunk.entryId === 'KB-YTO-LF-MANUAL-007'));
  assert.ok(reply.filter(chunk => chunk.entryId?.startsWith('TK-')).every(chunk => chunk.diagnosticEvidence === false));
  const entry = getKnowledgeCatalog({ collection: 'learning', q: 'TK-0001' }).library!.entries[0];
  assert.throws(() => { entry.content = 'corrupted'; }, TypeError);
});

test('通识索引用途或正文损坏时原子重载失败，继续提供上一份完整目录', t => {
  const previous = loadKnowledgeSnapshot();
  const previousStats = stats();
  const read = fs.readFileSync;
  let failure = 'purpose';
  observeSnapshotReads(t, (...args) => {
    const file = String(args[0]);
    const data = read(...args);
    if (failure === 'purpose' && file === path.resolve(LEARNING_INDEXES[0])) {
      return String(data).replace('"diagnostic_evidence": false', '"diagnostic_evidence": true');
    }
    if (failure === 'body' && file === fs.realpathSync(path.resolve('docs/tractor-knowledge/01.md'))) {
      return String(data).replace('### TK-0001', '### TK-9999');
    }
    return data;
  });
  assert.throws(() => reloadKnowledgeSnapshot(), /用途无效/);
  failure = 'body';
  assert.throws(() => reloadKnowledgeSnapshot(), /正文缺失/);
  assert.equal(loadKnowledgeSnapshot(), previous);
  assert.deepEqual(stats(), previousStats);
  assert.equal(getKnowledgeCatalog({ collection: 'all' }).library!.total, totalCount);
});

test('前端拒绝累计数字不符、学习用途升级、混入其他类别及错误分页的目录', () => {
  const catalog = getKnowledgeCatalog({ collection: 'learning', q: 'TK-6000' });
  assert.equal(parseKnowledgeCatalog(catalog), catalog);
  assert.throws(() => parseKnowledgeCatalog({ ...catalog, totals: { ...catalog.totals, entries: 4853 } }));
  const invalid = structuredClone(catalog);
  const entry = invalid.library!.entries[0];
  assert.equal(entry.collection, 'learning');
  Object.assign(entry, { diagnosticEvidence: true });
  assert.throws(() => parseKnowledgeCatalog(invalid));
  assert.throws(() => parseKnowledgeCatalog({ ...catalog, library: { ...catalog.library, collection: 'archive' } }));
  assert.throws(() => parseKnowledgeCatalog({ ...catalog, library: { ...catalog.library, page: 2 } }));
});
