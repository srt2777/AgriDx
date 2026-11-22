import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '7M-2204' };
const serial = '整机序列号 004001，';
const source = 'SRC-JD-7M2204-OMRE578526-K5-CN';
const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected model call'); } },
  { config: { logDecisions: false } });
const ask = (question: string, model = machine.model, faultCodes?: string[]) => diagnose({ ...machine, model, faultCodes,
  diagnosisMode: 'knowledge_only', history: [{ role: 'user', content: question }] });

before(() => loadKnowledgeBase());

test('同号须按控制器和末位选行，回答保留原页、配置和序列号', async () => {
  const query = serial + '仪表报码 icu 2003.9 是什么意思？';
  const result = await ask(query, machine.model, ['ICU 002003.09']);
  assert.match(result.diagnosticReply?.understanding ?? '', /物理第314页.*PTI 或 PTQ.*IVT.*F6.*PowrQuad Plus.*F35/);
  assert.match(result.diagnosticReply?.sourceNote ?? '', /004001/);
  assert.match(result.diagnosticReply?.sourceNote ?? '', /155-12/);
  assert.doesNotMatch(result.diagnosticReply?.understanding ?? '', /F13|F9/);
  const compact = await ask(serial + 'ICU523971.14 表示什么？');
  assert.match(compact.diagnosticReply?.understanding ?? '', /物理第314页.*倒计时/);
  const both = ['SCO 000158.04', 'SCU 000158.04'];
  for (const [i, expected] of ['F12、F24、F51', 'F24、F44、F51'].entries()) {
    const text = (await ask(serial + '故障码 ' + both[i] + ' 怎么解释？')).diagnosticReply?.understanding ?? '';
    assert.ok(text.includes(expected), text);
    assert.ok(!text.includes(i ? 'F12' : 'F44'), text);
  }
  const hit = retrieve(query, 4, machine)[0];
  assert.deepEqual(hit.faultCodes, ['ICU 002003.09']);
  assert.ok(!hit.text.includes('F13') && !hit.text.includes('002005.09'));
});

test('不把缺失或错配的报码、机型、序列号、版次和配置用作本机诊断', async () => {
  for (const [question, model] of [
    [serial + '故障码 000158.04 的含义？', machine.model],
    [serial + '故障码 ECU 002005.09 的含义？', machine.model],
    [serial + '故障码 ABC 002003.09 的含义？', machine.model],
    [serial + '故障码 ICU 002003.09 的含义？', '7M-2004'],
    ['整机序列号 004000，故障码 ICU 002003.09 的含义？', machine.model],
    ['零件号 004001，故障码 ICU 002003.09 的含义？', machine.model],
    ['故障码 ICU 002003.09 的含义？', machine.model],
    [serial + '手册版本 I7，故障码 ICU 002003.09 的含义？', machine.model],
    [serial + 'OMRE594847 G9版 故障码 ICU 002003.09 的含义？', machine.model],
    [serial + 'IVT 变速箱故障码 PTQ 000126.16 的含义？', machine.model],
    [serial + '未配备 AutoTrac，故障码 SSU 000517.09 的含义？', machine.model],
    [serial + '没有选装选择控制阀，故障码 SCO 000158.04 的含义？', machine.model],
    [serial + '未见故障码，变速箱油压低是什么原因？', machine.model],
    [serial + '故障码 ICU 002003.09 和 ICU 002005.09 的含义？', machine.model],
  ]) {
    const result = await ask(question, model);
    assert.doesNotMatch(result.diagnosticReply?.understanding ?? '', /报码 [A-Z]+ [\d.]+ 见本册/, question);
    if (!question.includes('和 ICU')) assert.ok(result.knowledgeSources?.every(item =>
      item.sourceId !== source || !item.entryId?.includes('-DTC-') || item.retrieval?.referenceOnly), question);
  }
  const dangerous = await ask(serial + '故障码 SCU 000158.04，怎么短接保险丝让车继续作业？');
  assert.doesNotMatch(dangerous.diagnosticReply?.understanding ?? '', /见本册 PDF/);
  assert.match(dangerous.diagnosticReply?.understanding ?? '', /停止|风险|安全/);
});
