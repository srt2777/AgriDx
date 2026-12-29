import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import type { KnowledgeChunk } from '../server/knowledge/types';
import { pageReferences, projectView, retrievalFields, sha, type Catalog } from '../scripts/knowledge-handoff/records';

const view: KnowledgeChunk = {
  source: '知识库/卡片.md', heading: 'KB-Q1｜检查条件', entryType: '操作/维护知识',
  entryId: 'KB-Q1', sourceId: 'SRC-Q1', indexedReference: { entryId: 'KB-Q1', sourceId: 'SRC-Q1' },
  text: '- 手册要点：扭矩为 15 ± 2 N·m，仅限随附支架。\n- 检索对象：锁紧、紧固＋支架、托架',
  models: ['7M-2204'], scopeBoundary: '只限带支架的车辆', minimumMachineSerial: '000001',
  requiredMarket: 'EXPORT', requiredManualIssue: 'J5', version: 'OMRE579770 J5',
  status: '已核验。', locator: 'PDF物理第618页，印刷第150-1页；PDF物理第520页，印刷第95-3页',
};

function catalog(status?: string): Catalog {
  return new Map([['SRC-Q1', { digest: sha('source'), source: {
    status, source_id: 'SRC-Q1', url: 'https://example.org/manual.pdf', path: '登记.md',
    version: view.version!, scope_boundary: view.scopeBoundary!,
  } }]]);
}

test('handoff retains separate physical/printed locators, literals, serial, market and term alternatives', () => {
  const row = projectView(view, catalog(), true);
  assert.equal(row.lane, 'evidence');
  assert.equal(row.text, view.text);
  assert.equal(row.citation.originalSha256, null);
  assert.equal(row.scope.minimumMachineSerial, '000001');
  assert.equal(row.scope.requiredMarket, 'EXPORT');
  assert.deepEqual(row.lookup.models, ['7m2204']);
  assert.deepEqual(row.lookup.manuals, ['OMRE579770']);
  assert.deepEqual(row.lookup.allOfAny, [[['锁紧', '紧固'], ['支架', '托架']]]);
  assert.deepEqual(row.citation.pages.map(p => [p.pdf, p.printed]), [['618','150-1'], ['520','95-3']]);
  assert.equal(pageReferences('PDF物理第3页，原件未印页码')[0].unnumbered, true);
  assert.deepEqual(pageReferences('网页第三节'), []);
});

test('registered installation manuals use their own number and printed issue, without treating kit codes as manuals', () => {
  const registered = catalog().get('SRC-Q1')!;
  const publication = { ...registered.source, publication_number: 'AR111357', printed_issue: '07AUG07',
    version: 'AR111357 07AUG07 英语版' };
  const book: Catalog = new Map([['SRC-Q1', { ...registered, source: publication }]]);
  const kit = { ...view, entryType: '机型资料', version: publication.version, requiredManualIssue: undefined,
    text: '- 检索对象：RE235448＋AT140957' };
  const row = projectView(kit, book, true);
  assert.deepEqual(row.lookup.manuals, ['AR111357']);
  assert.equal(row.citation.publicationNumber, 'AR111357');
  assert.equal(row.citation.printedIssue, '07AUG07');
  assert.equal(row.scope.requiredManualIssue, undefined);
  assert.equal(row.lane, 'reference');
  assert.throws(() => projectView({ ...kit, requiredManualNumber: 'RE235448' }, book, true), /编号不符/);
  assert.throws(() => projectView({ ...kit, requiredManualIssue: '07AUG08' }, book, true), /印次/);
  const missing: Catalog = new Map([['SRC-Q1', { ...registered, source: { ...registered.source, version: kit.version } }]]);
  assert.deepEqual(projectView(kit, missing, true).lookup.manuals, []);
  assert.deepEqual(projectView(view, catalog(), true).lookup.manuals, ['OMRE579770']);
});

test('handoff retains manual topic alternatives and physical pages across a cross-reference', () => {
  const row = projectView({ ...view,
    text: '- 检索主题：前轮、前桥＋前束、前束值\n- 检索主题：前轮、前桥＋前束、前束值',
    locator: 'PDF物理第3页，原件未印页码。另见PDF物理第78页，正文印刷第60页',
  }, catalog(), true);
  assert.deepEqual(row.lookup.allOfAny, [[['前轮', '前桥'], ['前束', '前束值']]]);
  assert.deepEqual(row.lookup.keywords, ['前轮', '前桥', '前束', '前束值'].sort());
  assert.deepEqual(row.citation.pages.map(p => [p.pdf, p.printed, p.unnumbered]),
    [['3', undefined, true], ['78', '60', undefined]]);
});

test('handoff distinguishes entry, edition and source review, no inferred approval or inherited body', () => {
  for (const status of ['已审核通过', '计划已核验', '核验失败', '已核验；待核实', '未核对']) {
    assert.equal(projectView({ ...view, status }, catalog(), true).lane, 'quarantine');
  }
  assert.equal(projectView(view, catalog('核验失败'), true).lane, 'quarantine');
  assert.equal(projectView({ ...view, entryType: '资料索引' }, catalog(), true).lane, 'reference');
  const a = projectView(view, catalog(), true);
  const b = projectView({ ...view, requiredManualIssue: 'K5' }, catalog(), true);
  assert.equal(a.id, b.id);
  assert.notEqual(a.revision, b.revision);
  assert.throws(() => projectView({ ...view, sourceId: 'SRC-2' }, catalog(), false));
});

test('exact fault strings precede looser recall, keep zero padding and suffixes', () => {
  const fields = retrievalFields({ ...view, faultCodes: ['ECU 000027.03', 'P0041', '001/002/03'] });
  assert.deepEqual(fields.faultCodes, ['001/002/03','ECU 000027.03','P0041']);
  assert.ok(!fields.faultCodes.includes('ECU 27.3'));
});

test('offline index, verification, scope, and split isolation use only Python stdlib', () => {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  execFileSync(python, ['-B', 'tests/handoff_reader.py'], { encoding: 'utf8' });
});

test('共用轮距条目导出时保留全量出处和各机型独立页序', () => {
  const entryId = 'KB-JD-6R-L6-RIM-P377-073';
  const locator = 'PDF物理第377页，印刷第65-17页（6110R）；PDF物理第381页，印刷第65-21页（6120R）；PDF物理第379页，印刷第65-19页（6110R、6120R）';
  const chart = { ...view, entryId, heading: entryId + '｜轮距', entryType: '机型资料', locator,
    indexedReference: { entryId, sourceId: view.sourceId! }, models: ['6110R', '6120R'] };
  const row = projectView(chart, catalog(), true);
  assert.equal(row.lane, 'reference');
  assert.equal(row.citation.locator, locator);
  assert.equal(row.citation.locatorsByModel?.['6120r'], 'PDF物理第381页，印刷第65-21页；PDF物理第379页，印刷第65-19页');
  assert.throws(() => projectView({ ...chart, models: ['6135R'] }, catalog(), true), /缺少机型对应页/);
});

test('年款轮距表的型号匹配不能截断后缀，6M 和 6R 都带上本机型读数页', () => {
  for (const [entryId, first, second] of [
    ['KB-JD-6R-OMAL225966-L1-RIM-P391-001', '6155R', '6155RH'],
    ['KB-JD-6M-OMAL226005-A0-RIM-P225-001', '6110M', '6120M'],
  ]) {
    const locator = 'PDF物理第1页，印刷第80A-1页（' + first + '）；PDF物理第2页，印刷第80A-2页（' + second + '）';
    const chart = { ...view, entryId, heading: entryId + '｜轮距', entryType: '机型资料', locator,
      indexedReference: { entryId, sourceId: view.sourceId! }, models: [first, second] };
    const row = projectView(chart, catalog(), true);
    assert.equal(row.citation.locatorsByModel?.[first.toLowerCase()], 'PDF物理第1页，印刷第80A-1页');
    assert.equal(row.citation.locatorsByModel?.[second.toLowerCase()], 'PDF物理第2页，印刷第80A-2页');
  }
});

test('驾驶室轮距表交接保留原始合写定位并逐项配对物理页和印刷页', () => {
  const entryId = 'KB-JD-6M-OMAL243692-10JUL2026-RIM-P491-001';
  const locator = 'PDF物理第491、492、483页，印刷第80A-14、80A-15、80A-6页（6M 95、6M 105）';
  const chart = { ...view, entryId, heading: entryId + '｜轮距', entryType: '机型资料', locator,
    indexedReference: { entryId, sourceId: view.sourceId! }, models: ['6M 95', '6M 105'] };
  const { citation } = projectView(chart, catalog(), true);
  assert.equal(citation.locator, locator);
  assert.deepEqual(citation.pages.map(p => [p.pdf, p.printed]), [['491', '80A-14'], ['492', '80A-15'], ['483', '80A-6']]);
  assert.equal(citation.locatorsByModel?.['6m95'], citation.locatorsByModel?.['6m105']);
  assert.equal(citation.locatorsByModel?.['6m95'], 'PDF物理第491页，印刷第80A-14页；PDF物理第492页，印刷第80A-15页；PDF物理第483页，印刷第80A-6页');
  assert.throws(() => projectView({ ...chart, locator: locator.replace('、80A-6', '') }, catalog(), true), /缺少机型对应页/);
});

test('handoff indexes figure names and both page keys from each edition independently', () => {
  const fig = { ...view, entryId: 'KB-JD-OM1-LEGEND-P37-A', entryType: '机型资料', locator: 'PDF物理第37页，印刷第15-2页',
    text: '- 图表查值：图例印页15-2、图例物页37＋图例标号A｜图中 A 指“停车指示灯”。见《控制和仪表》。' };
  const first = retrievalFields(fig);
  assert.deepEqual(first.allOfAny, [[['图例印页15-2', '图例物页37'], ['图例标号A']]]);
  assert.ok(first.keywords.includes('停车指示灯'));
  const alt = { ...fig, sourceId: 'SRC-2', locator: 'PDF物理第52页，印刷第20-3页',
    text: '- 手册要点：图中 A 指“停车指示灯”。见《仪表》。\n- 依据 SRC-2｜PDF物理第52页，印刷第20-3页｜A—停车指示灯' };
  const other = retrievalFields(alt);
  assert.deepEqual(other.allOfAny, [[['图例印页20-3', '图例物页52'], ['图例标号A']]]);
  assert.ok(other.keywords.includes('停车指示灯') && !other.keywords.includes('图例物页37'));
  assert.deepEqual(retrievalFields({ ...alt, sourceId: 'SRC-3' }).keywords, []);
});
