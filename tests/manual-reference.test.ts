import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidenceLocation } from '../src/features/chat/evidence-review';
import { manualReferenceQuestion, parseManualReference } from '../shared/manual-reference';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { KnowledgeChunk } from '../server/knowledge/types';

const entryId = 'KB-JD-6M-OMAL226005-A0-RIM-P243-001';
const sourceId = 'SRC-JD-OMAL226005-A0-EU';
const selected = { brand: '约翰迪尔', model: '6135M' };
const status = '自动复核通过。已目视核对证据页表头、配置、单位和脚注，按原件页码校验本格读数。';
const content = '- 手册要点：交付时的前轮距为 185 cm（72.9 in.）。\n- 检索对象：轮辋栏0\n- 使用限制：限图示轮辋。';
const link = { entryId, sourceId, entryType: '机型资料', status, content };
const quote = manualReferenceQuestion(link, 'zh', 'CAB 4WD')!;
const data: KnowledgeChunk = {
  ...selected, status, source: 'cards/fixture.md', entryId, sourceId, entryType: '机型资料',
  indexedReference: { entryId, sourceId }, text: content, heading: entryId + '｜6135M、6145M 交付时前轮距',
  models: ['6135M', '6145M'], configuration: 'CAB', driveConfiguration: '4WD', version: 'OMAL226005 A0',
  requiredManualNumber: 'OMAL226005', requiredManualIssue: 'A0', requiredMarket: 'EU', engineModel: '4045U',
  locator: 'PDF物理第243页，印刷第80A-22页（6135M）；PDF物理第245页，印刷第80A-24页（6145M）',
  pages: { pdf: '243', printed: '80A-22' },
  scopeBoundary: '仅限约翰迪尔 6135M、6145M 的 OMAL226005 A0 英文欧洲版随车手册，4 缸 4045U，三段式前桥。适用年款及范围为 MY18–19。只查原表交付栏。',
};

function consult(rows: KnowledgeChunk[], question = quote, model = selected.model) {
  const service = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw Error('must not ask a provider'); },
  }, {
    prepareRetrieval: async (query, scope) => {
      assert.equal(query, '查阅 ' + entryId);
      assert.equal(scope.model, model);
    },
    manualEntries: id => id === entryId ? rows : [],
    retrieve: () => { throw Error('must not pick a similar row'); },
  });
  return service({ ...selected, model, diagnosisMode: 'auto', history: [{ role: 'user', content: question }] });
}

test('按条目和来源查阅同一表格的不同机型，逐机型保留对应页和限制，不改变快照', async () => {
  const original = JSON.stringify(data);
  assert.equal(quote, '查阅手册条目 ' + entryId + ' · ' + sourceId + ' · CAB 4WD');
  const other = { ...data, sourceId: 'SRC-DIFFERENT', text: '- 手册要点：另一本手册。' };
  for (const [model, page, printed, excluded] of [['6135M', '243', '80A-22', '245'], ['6145M', '245', '80A-24', '243']]) {
    const result = await consult([other, data], quote, model);
    const message = result.choices[0].message.content;
    assert.match(message, /185 cm（72\.9 in\.）/);
    assert.match(message, /限图示轮辋/);
    assert.ok(!message.includes(excluded + '页'));
    assert.doesNotMatch(message, /另一本手册|检索对象/);
    const [source] = result.knowledgeSources;
    assert.equal(result.knowledgeSources.length, 1);
    assert.equal(source.sourceId, sourceId);
    assert.equal(source.entryId, entryId);
    assert.equal(source.referenceVerification, 'verified');
    assert.equal(source.usage, 'reference-only');
    assert.equal(source.diagnosticEvidence, false);
    assert.equal(source.applicability, 'pending');
    assert.equal(source.scopeBoundary, data.scopeBoundary);
    assert.deepEqual(source.pages, { pdf: page, printed });
  }
  assert.equal(JSON.stringify(data), original);
});

test('目录查阅遇到待核、来源不符、页码缺失、配置冲突或不唯一时不展示数值', async () => {
  const mismatches: Partial<KnowledgeChunk>[] = [
    { status: '核验失败' }, { status: '未经核验' }, { indexedReference: undefined }, { sourceId: 'SRC-OTHER' },
    { brand: '东方红' }, { models: ['6155M'], model: '6155M' }, { pages: undefined },
    { locator: 'PDF物理第245页，印刷第80A-24页（6145M）' }, { scopeBoundary: '' },
    { riskLevel: 'high' }, { configuration: 'ROPS' }, { driveConfiguration: '2WD' }, { text: content + '\n' + content },
  ];
  for (const rows of [[], [data, data], ...mismatches.map(patch => [{ ...data, ...patch }])]) {
    const result = await consult(rows);
    assert.equal(result.knowledgeSources.length, 0, JSON.stringify(rows));
    assert.doesNotMatch(result.choices[0].message.content, /185|72\.9/);
  }
});

test('仅完整的中英文目录指令才进入查阅通道，自由追问和现场危险描述保留原分流', () => {
  assert.equal(parseManualReference(manualReferenceQuestion(link, 'en', '')!)?.english, true);
  for (const userText of [quote + '，现在冒烟了', '刹不住 ' + quote, quote + '\n怎么调', entryId, quote + ' 123']) {
    assert.equal(parseManualReference(userText), undefined);
  }
  assert.equal(manualReferenceQuestion({ ...link, status: '证据不符' }, 'zh', ''), undefined);
  assert.equal(manualReferenceQuestion({ ...link, entryType: '故障诊断' }, 'zh', ''), undefined);
});


test('原文定位仅显示一遍页码，保留图表或其他附加定位', () => {
  const zh = (text: string) => text;
  const locator = 'PDF物理第243页，印刷第80A-22页，表 3';
  assert.equal(evidenceLocation({ pages: data.pages, locator }, zh), locator);
  assert.equal(evidenceLocation({ pages: data.pages, locator: '表 3' }, zh), 'PDF第243页 · 印刷第80A-22页 · 表 3');
  assert.equal(evidenceLocation({ pages: data.pages, locator: 'PDF 第243页' }, zh), '印刷第80A-22页 · PDF 第243页');
});

test('仅允许已复核且父卡、整理边界齐全的操作分项生成目录查阅请求', () => {
  const parent = 'KB-JD-1023E-036';
  const item = { ...link, entryId: parent + '-RISK-002', entryType: '安全操作',
    status: '证据页文本已核验。已审手册选页分项，按原摘要、机型、版次及物理页自动复核通过。',
    content: '- 手册要点：牵引负载过重可能导致失控。\n- 汇总条目：' + parent + '。\n- 整理边界：只限本机型。' };
  assert.ok(manualReferenceQuestion(item, 'zh', ''));
  for (const patch of [{ content: item.content.replace(parent, 'KB-JD-1023E-037') },
    { content: item.content.split('\n- 整理边界')[0] }, { riskLevel: 'high' as const },
    { status: '待核实' }, { entryType: '维护/故障知识' }]) {
    assert.equal(manualReferenceQuestion({ ...item, ...patch }, 'zh', ''), undefined);
  }
});

test('并列分项缺少依据、原工况或上下文时不生成手册问题', () => {
  const parent = 'KB-JD-1023E-036';
  const excerpt = { ...link, entryId: parent + '-FOCUS-002',
    status: '证据页文本已核验。已审手册分项，按机型、原段、印次和所引页自动复核通过。',
    content: '- 手册要点：检查灯具是否完好\n- 本句条件：每日检查，〔本项〕。\n- 同段提示：〔本句〕\n- 汇总条目：' + parent + '。\n- 整理边界：随车手册。' };
  for (const entryType of ['安全操作', '机型资料', '操作/维护知识']) {
    assert.ok(manualReferenceQuestion({ ...excerpt, entryType }, 'zh', ''));
    for (const token of ['- 手册要点：', '检查灯具是否完好', '〔本项〕', '每日检查，', '〔本句〕', parent, '整理边界']) {
      const content = excerpt.content.replace(token, '');
      assert.equal(manualReferenceQuestion({ ...excerpt, entryType, content }, 'zh', ''), undefined);
    }
    for (const line of excerpt.content.split('\n').slice(0, 3)) {
      const content = excerpt.content + '\n' + line;
      assert.equal(manualReferenceQuestion({ ...excerpt, entryType, content }, 'zh', ''), undefined);
    }
  }
});
