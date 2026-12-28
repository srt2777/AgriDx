import { parseArchiveSections } from '../server/knowledge/archive';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { rawArchiveRows } from './helpers/raw-archive-rows';
import { isPublicationEntry } from '../shared/manual-reference';
import { referenceVerification } from '../server/knowledge/evidence';
import { loadKnowledgeBase, retrieve, stats } from '../server/knowledge/retriever';
import { archiveApplicability, resolveScope } from '../server/knowledge/scope';
import { peekKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { archiveRecords, evidenceEditions, type KnowledgeChunk } from '../server/knowledge/types';
import { marketContext, equipmentContext, serviceOptionContext } from '../scripts/knowledge-review/manual-query-context';

const attachmentQuestions: Partial<Record<NonNullable<KnowledgeChunk['requiredAttachment']>, string>> = {
  front_hitch: '已装前置三点悬挂',
  front_pto: '已装前置动力输出轴',
  front_axle_suspension: '已装前桥悬架',
  air_conditioning: '已装驾驶室空调',
};

// Compare the immutable generation with a separate parse of every index row.
test('indexes each archived entry exactly once and preserves the 9 existing chunks', () => {
  loadKnowledgeBase();
  let rowCount = 0;
  const sources = JSON.parse(fs.readFileSync('知识库/整理后的知识库/农用拖拉机知识库/sources.json', 'utf8')) as {
    source_id: string; models?: string[]; minimum_machine_serial?: string; required_market?: string; required_manual_issue?: string;
    verified_html_chapters?: Record<string, { url: string }>;
  }[];
  const sourceModels = new Map(sources.map((source) => [source.source_id, source.models]));
  const serialLimits = new Map(sources.map(source => [source.source_id, source.minimum_machine_serial]));
  const sourceById = new Map(sources.map(source => [source.source_id, source]));
  const archived = peekKnowledgeSnapshot()!.chunks.filter(chunk => chunk.indexedReference && chunk.entryType !== '通识学习');
  const archiveById = new Map(archived.map(chunk => [chunk.entryId, chunk]));
  assert.equal(archiveById.size, archived.length);
  // Source model ranges repeat across entries. Scope aliases are fixed for this snapshot.
  const rangeModelsBySource = new Map<string, Set<string>>();
  const scopes = new Map<string, ReturnType<typeof resolveScope>>();
  const checkedLookups = new Set<string>();
  for (const { entry_id, source_id, title, brand, model, models, entry_type, required_manual_number, required_brake_system } of rawArchiveRows()) {
    rowCount++;
    const record = archiveById.get(entry_id);
    assert.ok(record, `Expected exactly one indexed record for ${entry_id}`);
    archiveById.delete(entry_id);
    assert.deepEqual(record.indexedReference, { entryId: entry_id, sourceId: source_id });
    const views = evidenceEditions(record);
    for (const view of views) {
      assert.ok(view.sourceId && view.sourceUrl && view.originalPath && view.locator && view.version && view.scopeBoundary && view.status, entry_id);
      assert.deepEqual(view.indexedReference, { entryId: entry_id, sourceId: view.sourceId });
      const chapters = sourceById.get(view.sourceId)?.verified_html_chapters;
      if (chapters) {
        assert.equal(view.sourceUrl, chapters[view.locator]?.url, entry_id);
        assert.ok(view.text.includes(view.sourceUrl), entry_id);
      }
    }
    let exactModel = models?.[0] ?? sourceModels.get(source_id)?.[0] ?? model;
    const minimum = serialLimits.get(source_id);
    const source = sourceById.get(source_id);
    const market = marketContext({ ...source, required_market: record.requiredMarket });
    const manualNumber = required_manual_number ?? record.requiredManualNumber;
    const issue = record.requiredManualIssue;
    const attachment = record.requiredAttachment && attachmentQuestions[record.requiredAttachment];
    const configuration = serviceOptionContext(record.requiredServiceOption, manualNumber, exactModel);
    const engineSerial = record.requiredEngineSerialRange?.first ?? record.requiredEngineSerialRange?.last;
    const equipment = [
      manualNumber && '随车手册 ' + [manualNumber, issue].filter(Boolean).join(' '),
      !manualNumber && issue && !(market && source?.required_manual_issue === issue) && '版次 ' + issue, attachment, configuration,
      minimum && '整机序列号 ' + minimum, engineSerial && '发动机序列号 ' + engineSerial, required_brake_system === 'air' && '实车装有气制动',
      equipmentContext(title, record.text)].filter(Boolean).join('，');
    const context = { machineType: '拖拉机', brand, model: exactModel };
    const question = market + ['查阅 ' + entry_id, equipment].filter(Boolean).join('，');
    if (views.every(view => referenceVerification(view.status) === 'failed')) {
      // Keep the immutable identity for audits, but never return it from
      // the public retriever, even if the caller names its ID and title.
      assert.deepEqual(retrieve(question, 3, context), [], entry_id);
      assert.deepEqual(retrieve(question + '，' + title, 3, context), [], entry_id);
      continue;
    }
    if (isPublicationEntry(entry_id) && !record.models?.length) {
      // A cover description (e.g. a range with options) is not an
      // individual machine. The ID must open the source, never establish
      // fit for a machine inferred from the cover.
      const key = JSON.stringify([source_id, entry_type, exactModel]);
      if (!checkedLookups.has(key)) {
        const standalone = '查阅 ' + entry_id;
        const [found] = retrieve(standalone, 1, { machineType: '拖拉机', brand });
        assert.equal(found?.entryId, entry_id, entry_id);
        assert.equal(found.retrieval?.referenceOnly, true, entry_id);
        assert.equal(found.diagnosticEvidence, false, entry_id);
        assert.deepEqual(retrieve(standalone, 1, context), [], entry_id);
        checkedLookups.add(key);
      }
      continue;
    }
    const scopeKey = JSON.stringify([brand, exactModel, market, equipment]);
    let scope = scopes.get(scopeKey);
    if (!scope) {
      scope = resolveScope(question, context);
      scopes.set(scopeKey, scope);
    }
    const applicable = views.some(view => referenceVerification(view.status) !== 'failed' && archiveApplicability(view, scope) !== undefined);
    const lookupKey = JSON.stringify([source_id, entry_type, scopeKey]);
    if (!applicable) {
      // Some earlier cards express the applicable equipment in the title.
      // Use it only for that fallback: decal and figure numbers in titles can
      // otherwise be interpreted as a requested publication or machine model.
      const range = sourceModels.get(source_id);
      const titleModels = resolveScope(title, {}).models.filter(item => !['国三', '国四'].includes(item));
      let rangeModels = rangeModelsBySource.get(source_id);
      if (range && titleModels.length > 1 && !rangeModels) {
        rangeModels = new Set(range.flatMap(item => resolveScope('', { model: item }).models));
        rangeModelsBySource.set(source_id, rangeModels);
      }
      if (range && titleModels.length > 1 && titleModels.every(item => rangeModels?.has(item))) {
        exactModel = (entry_type === '资料索引' ? range : titleModels).join('/');
      }
      const result = retrieve(question + '，' + title, 1, { ...context, model: exactModel });
      assert.equal(result[0]?.entryId, entry_id, `Expected archived entry ${entry_id} for ${brand} ${exactModel}`);
    } else if (!checkedLookups.has(lookupKey) || record.editionEvidence) {
      // Exercise the public lookup for each source, scope and kind, and every
      // multi-edition record. The loaded index and scope check cover each row.
      const result = retrieve(question, 1, context);
      assert.equal(result[0]?.entryId, entry_id, `Expected archived entry ${entry_id} for ${brand} ${exactModel}`);
      checkedLookups.add(lookupKey);
    }
  }
  assert.equal(stats().archivedEntries, rowCount);
  assert.equal(stats().chunks, rowCount + stats().learningEntries + 9);
  assert.equal(archived.length, rowCount);
  assert.equal(archiveById.size, 0);
});

test('主机号与版次完整时可按编号打开中文轴荷表，附加查值问题不能绕过表格选择', () => {
  loadKnowledgeBase();
  const context = { machineType: '拖拉机', brand: '约翰迪尔', model: '7M-2204' };
  const id = 'KB-JD-OMRE594847-G9-AXP-P165-001';
  const query = '中国版，版次 G9，查阅 ' + id + '，随车手册 OMRE594847 G9，整机序列号 006416';
  assert.equal(retrieve(query, 1, context)[0]?.entryId, id);
  for (const q of [query + '，胎压是多少？', query.replace('中国版', '简体中文出口版'),
    query.replace('006416', '006415'), query.replaceAll('G9', 'G8')]) {
    assert.deepEqual(retrieve(q, 1, context), [], q);
  }
});

test('6110M 查阅原编号时区分印次与实车型号，旧版次和未通过的摘要不出值', () => {
  loadKnowledgeBase();
  const model = { brand: '约翰迪尔', model: '6110M', machineType: '拖拉机' };
  const id = 'KB-JD-6110M-002';
  const question = '北美版，版次 L4，查阅 ' + id;
  for (const query of [question, question + '，版次 L4', '北美版，随车手册 OMAL219620 L4，查阅 ' + id]) {
    assert.equal(retrieve(query, 1, model)[0]?.entryId, id, query);
  }
  for (const query of ['北美版，查阅 ' + id, question.replace('L4', 'D0'), question + '，版次 D0',
    question + '，机型 6135M', question.replace('北美', '欧洲'), question.replace('002', '312')]) {
    assert.deepEqual(retrieve(query, 3, model), [], query);
  }
});

test('挡泥板条目只允许按完整适用范围单独查阅，不能用 ID 代替查表条件', () => {
  loadKnowledgeBase();
  const model = { brand: '约翰迪尔', model: '6110R', machineType: '拖拉机' };
  const id = 'KB-JD-6R-OMAL225902-L1-RIM-FND-P428-001';
  const question = '欧洲版，查阅 ' + id + '，随车手册 OMAL225902 L1';
  assert.equal(retrieve(question, 1, model)[0]?.entryId, id);
  assert.equal(retrieve('版次 L1，' + question, 1, model)[0]?.entryId, id);
  for (const query of ['版次 L2，' + question, question + '，怎么拆', question + '，要调多少', question + '，前轮距 174 厘米',
    question.replace('欧洲版', '北美版'), question.replace(' L1', ' L2'), '查阅 ' + id]) {
    assert.deepEqual(retrieve(query, 3, model), [], query);
  }
});

test('card scanner preserves boundaries, exact bodies, CRLF and duplicate rejection', () => {
  const card = '序言\r\n## AB｜名称｜描述\r\n内文\r\n### 小标题\r\n# 字段\r\n##x\r\n\r\n##   CD\n## EF\n尾注\n## 无正文';
  assert.deepEqual([...parseArchiveSections(card)], [
    ['AB', { heading: 'AB｜名称｜描述', text: '内文\n### 小标题\n# 字段\n##x' }],
    ['CD', { heading: 'CD', text: '' }],
    ['EF', { heading: 'EF', text: '尾注' }],
  ]);
  assert.deepEqual([...parseArchiveSections('## X\n说明\u2028## Y\n第二段\u2029##\tZ\n末条').keys()], ['X', 'Y', 'Z']);
  assert.equal(parseArchiveSections('无标题\n # 一\n').size, 0);
  assert.throws(() => parseArchiveSections('## A｜图\n一\n## A｜表\n二'), /知识章节重复：A/);
  const long = '△#🛠'.repeat(50000);
  assert.equal(parseArchiveSections('## K\n' + long + '\n## J\n末').get('K')?.text, long);
});

test('同条的目录读取按主册和分册顺序展开，对外证据独立且不携带相邻手册', () => {
  const row = (entryId: string, sourceId: string, text: string): KnowledgeChunk =>
    ({ entryId, sourceId, text, heading: entryId, source: sourceId });
  const first = row('A', 'primary', '原表');
  const second = row('A', 'edition', '补充表');
  const other = row('B', 'another', '不同的资料');
  first.editionEvidence = [second];
  Object.freeze(first);
  const input = [first, other];
  const records = archiveRecords(input);
  assert.equal(records[0], first);
  assert.equal(records[1], second);
  assert.equal(records[2], other);
  const publicRows = input.flatMap(evidenceEditions);
  assert.deepEqual(records.map(({ entryId, sourceId, text }) => [entryId, sourceId, text]),
    publicRows.map(({ entryId, sourceId, text }) => [entryId, sourceId, text]));
  for (const item of publicRows) assert.equal(item.editionEvidence, undefined);
});
