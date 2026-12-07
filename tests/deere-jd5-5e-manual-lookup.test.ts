import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { loadKnowledgeBase } from '../server/knowledge/retriever';

test('迪尔两册按完整机型读取保养冲突和技术规格，保留表头条件', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local'); } });
  async function ask(model: string, query: string) {
    return diagnose(parseDiagnosticRequest({ diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '约翰迪尔', model,
      messages: [{ role: 'user', content: '约翰迪尔 ' + model + ' ' + query }] }));
  }
  const rows = [
    ['5E-904','离合器踏板自由行程是多少？','KB-JD-5E-OMSU55602-G9-CN-CK-83C46F66','15–25 mm','30–50 mm','25±2 mm'],
    ['JD5-904-1','离合器踏板自由行程是多少？','KB-JD-D7-REF-CLUTCH','25±2 mm','30–50 mm','15–25 mm'],
    ['JD5-850H-1','燃油箱标称容量是多少？','KB-JD-D7-REF-FUEL','120 L','实际补加量','140 L'],
    ['JD5-954-1','燃油箱标称容量是多少？','KB-JD-D7-REF-FUEL','140 L','实际补加量','120 L'],
    ['5E-954','燃油箱标称容量是多少？','KB-JD-G9-REF-FUEL','140 L','实际补加量','120 L'],
    ['JD5-950-2','动力输出轴最大输出功率是多少？','KB-JD-D7-REF-PTO-POWER','59.5–69.9 kW','发动机标定转速','≥59.5'],
    ['5E-954','动力输出轴最大输出功率是多少？','KB-JD-G9-REF-PTO-POWER','≥59.5 kW','发动机标定转速','69.9'],
    ['5E-1204','三点悬挂最大提升力是多少？','KB-JD-G9-REF-HITCH','≥21.2 kN','≥700 mm','16.8 kN'],
    ['JD5-954-1','最大牵引力是多少？','KB-JD-D7-REF-TRACTION','≥25 kN','620 mm','≥24 kN'],
    ['5E-1004','最大牵引力是多少？','KB-JD-G9-REF-TRACTION','安全架型 17 / ≥21','驾驶室型 19.5 / ≥24','≥25'],
  ];
  for (const [model, query, id, value, condition, excluded] of rows) {
    const result = await ask(model, query);
    const reply = result.diagnosticReply!;
    assert.ok(reply.sourceNote.includes(id) && reply.understanding.includes(value) &&
      reply.understanding.includes(condition) && !reply.understanding.includes(excluded), JSON.stringify({model,query,reply}));
  }
  const missing = await ask('JD5-850H-1', '三点悬挂最大提升力是多少？');
  assert.ok(!missing.diagnosticReply!.sourceNote.includes('KB-JD-D7-REF-HITCH'));
  const unsafe = await ask('5E-954','怎么带着负荷拆传动轴？动力输出轴最大输出功率是多少？');
  assert.ok(!unsafe.diagnosticReply!.understanding.includes('≥59.5 kW'));
});

test('5090R 的油箱容量按随车手册和油箱用途引用', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local'); } });
  const ask = async (manual: string, question: string) => (await diagnose(parseDiagnosticRequest({
    diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '约翰迪尔', model: '5090R',
    messages: [{ role: 'user', content: manual + '。' + question }],
  }))).diagnosticReply!;
  const northAmerica = '北美版，随车手册 OMSU53448 D8';
  const europe = '欧洲版，随车手册 OMSU56559 C1';
  const domestic = await ask(northAmerica, '油箱能装多少升？');
  assert.match(domestic.understanding, /143\.9 L/);
  assert.match(domestic.sourceNote, /OMSU53448.*PDF物理第266页/);
  const exportEdition = await ask(europe, '油箱有多少升？');
  assert.match(exportEdition.understanding, /178 L/);
  assert.match(exportEdition.sourceNote, /OMSU56559.*PDF物理第305页/);
  for (const question of ['液压油箱能装多少升？', '机油箱有多少升？', '尿素油箱的容量是多少？']) {
    assert.doesNotMatch((await ask(northAmerica, question)).understanding, /143\.9 L/);
  }
});
