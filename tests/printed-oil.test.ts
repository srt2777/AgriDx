import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manualReferenceQuestion, oilComparison } from '../shared/manual-reference';
import { printedOilTurn } from '../server/diagnosis/printed-oil';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { KnowledgeChunk } from '../server/knowledge/types';

const sourceId = oilComparison.source;
const selected = { brand: '约翰迪尔', model: '1054' };
const axle = '约翰迪尔1054，手册是 OMSJ16422 L4，机械前轮驱动前桥壳体到底加多少升油？';
const hub = '约翰迪尔1054 的 OMSJ16422 L4 手册里，单侧前轮轮毂加注量是多少？';
const user = (content: string) => ({ role: 'user' as const, content });
const assistant = (content: string) => ({ role: 'assistant' as const, content });
const locator = 'PDF物理第159页，印刷第125-3页；PDF物理第129页，印刷第95-8页';

function fixture(entryId: string, readings: string[]): KnowledgeChunk {
  const subject = entryId === oilComparison.housing ? '前桥壳体' : '同一侧前轮轮毂';
  const point = 'L4 原件对约翰迪尔 1054 的' + subject + '给出两处读数。技术规格页（PDF 159）为 ' +
    readings[0] + ' 升，润滑章节（PDF 129）为 ' + readings[1] + ' 升。请核对实车前桥铭牌及厂家对应技术资料后再确定加注量。';
  return { ...selected, entryId, sourceId, indexedReference: { entryId, sourceId }, heading: entryId + '｜1054 ' + subject,
    text: '- 手册要点：' + point + '\n- 图表边界：' + subject + '＋加注量｜' + point,
    models: ['1054'], requiredManualNumber: 'OMSJ16422', requiredManualIssue: 'L4', source: 'fixture.md', version: 'OMSJ16422 L4',
    entryType: '资料核验', status: '自动复核通过。原件图像目视核验两处读数，仅用于比对原印。',
    scopeBoundary: '针对1054型核对 OMSJ16422 L4 中两处原印。请核准实际前桥型号及对应的厂家技术资料。',
    locator, pages: { pdf: '159', printed: '125-3' } };
}

function reader(rows: KnowledgeChunk[], reads: string[] = []) {
  return createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('provider'); } }, {
    prepareRetrieval: async (query, scope) => { assert.deepEqual(scope, selected); reads.push(query); },
    manualEntries: () => rows, retrieve: () => { throw Error('do not search for substitutes'); },
  });
}

test('同册壳体、单侧轮毂读数仅作原印比对，直接取已核验原卡，不回填一个加注量', async () => {
  for (const [question, id, a, b] of [[axle, oilComparison.housing, '5.5', '5.0'], [hub, oilComparison.hub, '1.1', '0.8']]) {
    const row = fixture(id, [a, b]);
    const link = manualReferenceQuestion({ ...row, entryId: id, sourceId, entryType: '资料核验', status: row.status!, content: row.text }, 'zh', '');
    assert.ok(link);
    for (const prompt of [question, link]) {
      const reads: string[] = [];
      const response = await reader([row], reads)({ ...(prompt === link && selected), diagnosisMode: 'auto', history: [user(prompt)] });
      assert.deepEqual(reads, ['查阅 ' + id]);
      const message = response.choices[0].message.content;
      assert.match(message, /^.*先别/);
      for (const item of [a + ' 升', b + ' 升', locator, '前桥铭牌', '厂家对应技术资料']) assert.ok(message.includes(item));
      const [citation] = response.knowledgeSources;
      assert.equal(response.knowledgeSources.length, 1);
      assert.equal(citation.sourceId, sourceId);
      assert.equal(citation.entryId, id);
      assert.equal(citation.locator, locator);
      assert.equal(citation.usage, 'reference-only');
      assert.equal(citation.diagnosticEvidence, false);
      assert.equal(citation.applicability, 'pending');
      assert.equal(citation.referenceVerification, 'verified');
    }
  }
});

test('从“前桥加几升油”依次问部位和印次。补齐前不取数，确认后使用当前快照', async () => {
  const reads: string[] = [];
  const ask = reader([fixture(oilComparison.hub, ['1.1', '0.8'])], reads);
  const first = { ...selected, diagnosisMode: 'auto' as const, history: [user('前桥加几升油？')] };
  const clarification = (await ask(first)).choices[0].message.content;
  assert.match(clarification, /前桥壳体.*单侧前轮轮毂/);
  const second = { ...first, history: [...first.history, assistant(clarification), user('单侧前轮轮毂')] };
  const edition = (await ask(second)).choices[0].message.content;
  assert.match(edition, /封面.*印次/);
  assert.equal(reads.length, 0);
  const history = [...second.history, assistant(edition), user('OMSJ16422 L4')];
  assert.equal((await ask({ ...second, history })).knowledgeSources[0].entryId, oilComparison.hub);
  const partial = [...history.slice(0, -1), user('L4')];
  const number = printedOilTurn(partial, selected)?.clarification;
  assert.ok(number?.includes('手册号'));
  assert.equal(printedOilTurn([...partial, assistant(number!), user('OMSJ16422')], selected)?.entryId, oilComparison.hub);
  for (const correction of ['不是 L4，是 L5', 'OMSJ16422 L5', 'OMAL112048 D7']) {
    const turn = printedOilTurn([...history.slice(0, -1), user(correction)], selected);
    assert.match(turn?.clarification ?? '', /1054.*印次.*先别加油/);
    assert.equal(turn?.entryId, undefined);
  }
  assert.equal(printedOilTurn([...history.slice(0, -1), user('OMSJ16422 L4，还有漏油')], selected), undefined);
  assert.equal(printedOilTurn(history, { ...selected, model: '904' }), undefined);
});

test('已选 1054 缺少印次时，资料模式保留结构化回答，不引用默认印次', async () => {
  const reply = await reader([])({ ...selected, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    history: [user('1054 前桥壳体加注量是多少？')] });
  assert.ok(reply.diagnosticReply);
  assert.equal(reply.diagnosticReply.understanding, reply.choices[0].message.content);
  assert.equal(reply.diagnosticReply.supportLevel, 'none');
  assert.equal(reply.diagnosticReply.sourceNote, '');
  assert.match(reply.diagnosticReply.understanding, /编号和印次/);
});

test('未知印次、错机、夹带故障或操作请求继续走正常诊断，不触发原印比对', () => {
  for (const text of [axle + '已经有异响', '漏油，' + hub, hub.replace('L4', 'L5'), axle.replace('1054', '1204'),
    '怎么换油？' + axle, hub + '怎么拆？', hub.replace('单侧前轮', '后轮'), axle.replace('1054', '1054A'),
    '不要查' + hub, '我的沃得1054前桥壳体到底加几升？']) {
    assert.equal(printedOilTurn([user(text)], selected), undefined, text);
  }
  for (const scope of [{ model: '1204' }, { brand: '东方红' }, { engineModel: '4045' },
    { machineType: '收割机' }, { faultCodes: ['123.45'] }]) assert.equal(printedOilTurn([user(axle)], scope), undefined);
});

test('缺失或失配的记录不显示任一数值，不按疑似相关页补齐', async () => {
  const row = fixture(oilComparison.housing, ['5.5', '5.0']);
  const mutations: Partial<KnowledgeChunk>[] = [{ status: '待复核' }, { sourceId: 'SRC-OTHER' }, { models: ['904'] },
    { requiredManualIssue: 'L6' }, { locator: 'PDF物理第159页' }, { pages: undefined }, { scopeBoundary: '另一个范围' },
    { entryType: '机型资料' }, { text: row.text.replace('5.5', '7.0') }, { text: row.text.split('\n')[0] },
    { riskLevel: 'high' }, { indexedReference: undefined }, { text: row.text.replaceAll('5.5', '5.0') }];
  for (const rows of [[], [row, row], ...mutations.map(change => [{ ...row, ...change }])]) {
    const response = await reader(rows)({ diagnosisMode: 'auto', history: [user(axle)] });
    assert.equal(response.knowledgeSources.length, 0);
    assert.doesNotMatch(response.choices[0].message.content, /\d+\.\d+ 升/);
  }
});
