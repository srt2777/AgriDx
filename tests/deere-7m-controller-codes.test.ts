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

const cnG9 = '随车手册 OMRE594847 G9，中国版，整机序列号 006416，';
const cnI7 = '随车手册 OMRE589196 I7，中国版，整机序列号 004001，';
const lookup = createDiagnosticService({
  hasAnyConfigured: () => true,
  chat: async () => { throw Error('a controller lookup must be resolved locally'); },
}, { config: { logDecisions: false } });

async function dialog(model: string, ...turns: string[]) {
  const history: { role: 'user' | 'assistant'; content: string }[] = [];
  const responses: Awaited<ReturnType<typeof lookup>>[] = [];
  for (const content of turns) {
    history.push({ role: 'user', content });
    const response = await lookup({ ...machine, model, diagnosisMode: 'auto', history });
    responses.push(response);
    history.push({ role: 'assistant', content: response.choices[0].message.content });
  }
  return responses;
}

test('同一控制器行跨印次共用编号，答案绑定这本手册的来源与物理页', async () => {
  const question = '仪表报 ACU 002000.09 是什么意思？';
  const rows = [];
  for (const [book, number, page, lower] of [
    [cnG9, 'OMRE594847-G9', '312', '006416'], [cnI7, 'OMRE589196-I7', '310', '004001'],
  ]) {
    const reply = await ask(book + question);
    assert.match(reply.diagnosticReply?.understanding ?? '', /未收到 ECU 的信息.*F24/);
    const facts = reply.knowledgeSources?.filter(item => item.usage === 'answer-evidence') ?? [];
    assert.equal(facts.length, 1);
    assert.equal(facts[0].sourceId, 'SRC-JD-' + number + '-CN');
    assert.equal(facts[0].locator, 'PDF物理第' + page + '页，印刷第155-2页');
    assert.ok(reply.diagnosticReply?.sourceNote?.includes(lower));
    rows.push(facts[0].entryId);
  }
  assert.equal(new Set(rows).size, 1);
});

test('报码组按实际询问的号码引用，不朗读同一栏其他 27 个码', async () => {
  for (const [reading, other] of [['000656.13', '000651.05'], ['000651.05', '000656.13']]) {
    const [answer] = await dialog(machine.model, cnG9 + '仪表报 ECU ' + reading + ' 是什么意思？');
    const content = answer.choices[0].message.content;
    assert.match(content, /电子喷油器故障.*经销商/);
    assert.ok(content.includes('ECU ' + reading));
    assert.ok(!content.includes(other));
    assert.ok(content.includes('PDF物理第319页，印刷第155-9页'));
  }
});

test('先报现象再补充中文手册、号段及实车变速箱，每一步沿用同一报码', async () => {
  const responses = await dialog('7630', '我这个 7630 啊，仪表上报 PTI 000126.15，这是啥意思？',
    '随车手册 OMRE299306 C1，简体中文出口版', '整机序列号 020000', '实车配备 IVT 无级变速箱');
  for (const response of responses.slice(0, -1)) {
    assert.ok(!response.knowledgeSources?.some(item => item.usage === 'answer-evidence'));
    assert.doesNotMatch(response.choices[0].message.content, /变速箱油过滤器堵塞/);
  }
  assert.match(responses.at(-1)!.choices[0].message.content, /变速箱油过滤器堵塞.*保养间隔/);
  assert.equal(responses.at(-1)!.knowledgeSources?.[0].sourceId, 'SRC-JD-OMRE299306-C1-EXPORT');
});

test('手册与报码同轮给出后，只有用户本人的确定回答能补全整机号', async () => {
  const start = '约翰迪尔 7M-2204，中国版，随车手册 OMRE594847 G9，仪表报 ACU 002000.09 是什么意思？';
  const [prompt, answer] = await dialog(machine.model, start, '006416');
  assert.match(prompt.choices[0].message.content, /整机序列号/);
  assert.match(answer.choices[0].message.content, /未收到 ECU 的信息/);
  for (const text of ['大概是006416吧', '整机序列号 006415', '发动机号 006416', '我这换成了 7830']) {
    const [, reply] = await dialog(machine.model, start, text);
    assert.ok(!reply.knowledgeSources?.some(s => s.sourceId === 'SRC-JD-OMRE594847-G9-CN' && s.usage === 'answer-evidence'));
  }
});

test('控制器缺位、后缀错误、印次或市场冲突、序列号不确定时不套用中国版', async () => {
  const code = '仪表报 ECU 000656.13 是什么意思？';
  for (const q of [
    cnG9 + code.replace('ECU ', ''), cnG9 + code.replace('ECU', 'ZQY'),
    cnG9 + code.replace('.13', '.99'), cnG9.replace('G9', 'Z9') + code,
    cnG9.replace('中国版', '出口版') + code, cnG9.replace('中国版', '北美版') + code,
    cnG9.replace('整机序列号', '没确认整机序列号') + code,
    cnG9.replace('006416', '006416不确定') + code, cnG9.replace('006416', '006415') + code,
    cnG9 + '这是自制改装拖拉机，' + code,
  ]) {
    const [r] = await dialog(machine.model, q);
    assert.ok(!r.knowledgeSources?.some(row => row.usage === 'answer-evidence'), q);
    assert.doesNotMatch(r.choices[0].message.content, /电子喷油器故障/, q);
  }
});

test('中国版未给书号时不拿旧版兜底，猜测装有空调不能满足选装条件', async () => {
  const [unidentified] = await dialog(machine.model, '中国版，整机序列号 006416，仪表报 CAB 000091.02 是什么意思？');
  assert.match(unidentified.choices[0].message.content, /手册|说明书/);
  assert.ok(!unidentified.knowledgeSources?.some(item => item.entryId?.includes('7M-K5-DTC')));
  const q = '简体中文出口版，随车手册 OMRE560330 L2，整机序列号 907101，';
  const code = '，仪表报 VLC 1550.5 是什么意思？';
  const [verified] = await dialog('8360RT', q + '实车配备空调' + code);
  assert.match(verified.choices[0].message.content, /检查压缩机/);
  for (const option of ['有没有空调', '不确定是否配备空调', '未装空调', '空调配没配', '手册里提到空调']) {
    const [unknown] = await dialog('8360RT', q + option + code);
    assert.doesNotMatch(unknown.choices[0].message.content, /检查压缩机/, option);
    assert.ok(!unknown.knowledgeSources?.some(item => item.usage === 'answer-evidence'), option);
  }
});

test('驾驶员说这台车没装时终止选装核对，不重复逼问变速箱', async () => {
  for (const [code, option] of [['PTQ 000084.14', /变速箱/], ['ACU 000158.04', /后动力输出轴/]] as const) {
    const [question, answer] = await dialog(machine.model, cnG9 + '仪表报 ' + code + ' 是什么意思？', '这台车没装');
    assert.match(question.choices[0].message.content, option);
    assert.doesNotMatch(answer.choices[0].message.content, option);
    assert.ok(!answer.knowledgeSources?.some(item => item.usage === 'answer-evidence'));
  }
});
