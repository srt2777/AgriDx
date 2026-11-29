import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase, retrieve, retrieveWithDiagnostics } from '../server/knowledge/retriever';

const publication = '1815-912-105-0-EN';
const family = 'ISEKI-TG6407-TG6507-TG6557-TG6687-' + publication;
const models = ['TG6407', 'TG6507', 'TG6557', 'TG6687'];
const context = { brand: '井关', model: 'TG6407', machineType: '拖拉机' };
test('a pressure unit before a decimal does not trigger an SPN/FMI clarification', () => {
  for (const query of ['压力单位 MPa 1.25，液压油滤芯的更换周期是多少？', '胎压单位 bar 1.80，如何查轮胎规格？']) {
    assert.equal(retrieveWithDiagnostics(query, 6, context).faultCodeClarification, undefined, query);
  }
  assert.ok(retrieveWithDiagnostics('仪表报码 9501.00', 6, context).faultCodeClarification);
});
const agent = new ToolExecutor(buildContextRegistry());
const diagnose = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected external model call'); } },
  { config: { logDecisions: false } });
const ask = (question: string, model = context.model, faultCodes?: string[]) => diagnose({ ...context, model, faultCodes, diagnosisMode: 'auto',
  history: [{ role: 'user', content: question }] });
const rows = [
  ['SPN 3071 FMI 01', '023', '33', '低于规定值', '150', '149'],
  ['SPN 3071 FMI 02', '023', '34', '高于规定值', '150', '149'],
  ['SPN 3071 FMI 03', '023', '35', '读数异常', '150', '149'],
  ['SPN 9501 FMI 00', '024', '60', '车型分类设定数据', '151', '150'],
  ['SPN 9502 FMI 00', '025', '61', '轮胎直径设定数据', '152', '151'],
];

before(() => loadKnowledgeBase());

test('the Agent returns only the printed ISEKI row for each cover model and cites both page numbers', async () => {
  for (const model of models) {
    for (const [code, suffix, number, meaning, pdf, printed] of rows) {
      const query = `手册 ${publication}，仪表显示 ${code}，这行是什么意思？`;
      const result = await agent.execute('search_knowledge', { query, context: { ...context, model }, limit: 5 });
      assert.ok(result.ok, result.content);
      const { chunks } = JSON.parse(result.content);
      assert.equal(chunks.length, 1);
      const [hit] = chunks;
      const id = 'KB-' + family + '-' + suffix;
      assert.equal(hit.entryId, id);
      assert.equal(hit.sourceId, 'SRC-' + family);
      assert.deepEqual(hit.faultCodes, [code]);
      assert.deepEqual(hit.pages, { pdf, printed });
      assert.equal(hit.retrieval.referenceOnly, false);
      assert.ok(hit.text.includes('第' + number + '行') && hit.text.includes(meaning));
      assert.doesNotMatch(hit.text, /开路|断路|5\s*V|\b(?:ECU|ACU|TCU)\b/i);
      for (const [otherCode,,, otherMeaning] of rows) {
        if (otherCode !== code) assert.ok(!hit.text.includes(otherMeaning), `${model} ${code} 引入了 ${otherCode}`);
      }
      const reply = await ask(query, model);
      assert.equal(reply.coordination?.route, 'local');
      assert.equal(reply.diagnosisTrace?.aiAttempts, 0);
      assert.equal(reply.knowledgeSources?.[0]?.entryId, id);
      assert.ok(reply.diagnosticReply?.understanding.includes(meaning));
      assert.ok(reply.diagnosticReply.sourceNote.includes('PDF物理第' + pdf + '页'));
      assert.ok(reply.diagnosticReply.sourceNote.includes('印刷第' + printed + '页'));
    }
  }
  const structured = await ask('仪表报错，这一行什么意思？', 'TG6557', ['FMI 2，SPN 003071']);
  assert.match(structured.diagnosticReply?.understanding ?? '', /第34行.*高于规定值/);
});

test('an incomplete field locates only a page and asks for its counterpart; conflicts cannot identify a row', async () => {
  for (const [query, missing] of [['SPN 3071 油门手柄传感器告警', 'FMI'], ['只看到 SPN 9501', 'FMI'], ['FMI 00', 'SPN']]) {
    const reply = await ask(query);
    assert.equal(reply.coordination?.route, 'clarify');
    assert.ok(reply.diagnosticReply?.questions[0]?.text.includes(missing));
    assert.ok(reply.knowledgeSources?.every(hit => hit.retrieval?.referenceOnly && !hit.faultCodes));
    assert.doesNotMatch(JSON.stringify(reply.diagnosticReply), /第(?:33|34|35|60|61)行|设定数据|高于|低于/);
  }
  const [page] = retrieve('SPN 3071 油门手柄传感器告警', 5, context);
  assert.equal(page.entryId, 'KB-' + family + '-023');
  assert.equal(page.applicability, 'pending');
  assert.match(page.text, /FMI.*\n.*物理第150页.*印刷第149页/);
  assert.doesNotMatch(page.text, /数值异常|读数异常|高于|低于|FMI 0\d/);
  const subject = retrieve('想看手册里油门手柄传感器告警的表格', 5, context).find(hit => hit.entryId === 'KB-' + family + '-023');
  assert.ok(subject?.retrieval?.referenceOnly);
  assert.doesNotMatch(subject.text, /低于|高于|读数异常|FMI 0\d/);
  for (const query of [
    'SPN 9501 FMI 01', 'SPN 9502 FMI 02', 'SPN 3071 FMI 00', 'SPN 3071 FMI 04',
    'ECU SPN 9501 FMI 00', 'SPN 9501 FMI 00，控制器是 ACU', '变速箱控制器报 SPN 9502 FMI 00',
    'SPN 9501 FMI 00；另外还有 SPN 9502 FMI 00', 'SPN 3071 FMI 01/02/03', 'SPN 3071 FMI 02，03',
    'SPN 9501 FMI 00，另有 SPN 3071 没抄 FMI', 'SPN 9502 FMI 00 和 P9999',
    '随车手册 1815-912-104-0-EN，SPN 9501 FMI 00', '日本版 TG6407，SPN 9501 FMI 00', '中文版手册，SPN 9501 FMI 00',
  ]) {
    const reply = await ask(query);
    assert.equal(reply.coordination?.route, 'clarify', query);
    assert.deepEqual(reply.knowledgeSources, [], query);
    assert.deepEqual(reply.diagnosticReply?.causes, [], query);
    assert.ok(reply.diagnosticReply?.questions.length, query);
  }
  for (const [query, codes] of [
    ['仪表报码', ['SPN 9502 FMI 00，P9999']],
    ['仪表报码', ['SPN 9502 FMI 00', 'ECU']],
    ['仪表报码', ['SPN 9502 FMI 00', 'E-999']],
    ['控制器是 ECU', ['SPN 9502 FMI 00']],
    ['SPN 9501 FMI 00', ['SPN 9502 FMI 00']],
  ] as const) {
    const reply = await ask(query, 'TG6507', [...codes]);
    assert.deepEqual(reply.knowledgeSources, []);
    assert.equal(reply.coordination?.route, 'clarify');
  }
});

test('a field-only follow-up completes the previous user report on the same machine, never an assistant example', async () => {
  for (const [previous, current] of [['井关 TG6507，仪表只有 SPN 3071', 'FMI 02'], ['井关 TG6507，仪表只记了 FMI 02', '补充，SPN 是 3071']]) {
    const reply = await diagnose({ diagnosisMode: 'auto', history: [
      { role: 'user', content: previous }, { role: 'assistant', content: '请抄录缺少的字段。' }, { role: 'user', content: current },
    ] });
    assert.equal(reply.coordination?.route, 'local');
    assert.match(reply.diagnosticReply?.understanding ?? '', /第34行.*高于规定值/);
    assert.match(reply.diagnosticReply?.sourceNote ?? '', /物理第150页.*印刷第149页/);
  }
  const fromAssistant = await diagnose({ ...context, diagnosisMode: 'auto', history: [
    { role: 'user', content: '仪表报码' }, { role: 'assistant', content: '例如 SPN 3071。' }, { role: 'user', content: 'FMI 02' },
  ] });
  assert.equal(fromAssistant.coordination?.route, 'clarify');
  assert.deepEqual(fromAssistant.knowledgeSources, []);
  assert.match(fromAssistant.diagnosticReply?.questions[0]?.text ?? '', /SPN/);
});

test('a different brand, nearby model, machine suffix or contradicted identity cannot borrow the ISEKI table', () => {
  const q = 'SPN 9501 FMI 00 车型分类设定数据';
  for (const [brand, model, query] of [
    ['久保田', 'TG6407', q], ['约翰迪尔', '7M-2204', q],
    ['井关', 'TG6657', q], ['ISEKI', 'TG6407(G4A)', q],
    ['井关', 'TG6407', '实际上是约翰迪尔，' + q], ['井关', 'TG6407', 'TG6657 报 ' + q],
    ['ISEKI', 'TG6507', '国四，' + q],
  ]) {
    assert.ok(retrieve(query, 5, { ...context, brand, model }).every(hit => hit.sourceId !== 'SRC-' + family), query);
  }
});
