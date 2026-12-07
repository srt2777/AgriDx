import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';

const batchPrefix = 'KB-KB-';

test('Kubota US manuals keep shared fault codes scoped to the exact model and confirmed market', () => {
  loadKnowledgeBase();
  const search = (model: string, query: string) => retrieve(query, 20, {
    brand: '久保田', model, machineType: '拖拉机',
  }).filter(item => item.entryId?.startsWith(batchPrefix));

  const l3902 = search('L3902', '美国版，E-75 指什么？');
  assert.ok(l3902.some(item => item.heading.includes('加速传感器输出越界') && item.locator?.includes('物理第140页')));
  const lx3520 = search('LX3520', 'US edition, E-75 指什么？');
  assert.ok(lx3520.some(item => item.heading.includes('后 PTO 开关异常') && item.locator?.includes('物理第151页')));
  assert.ok(lx3520.every(item => item.sourceId === 'SRC-KB-LX3520-6F17063132'));

  for (const context of ['', '中国版，', '不确定是美国版，', '不是美版，', '美国版和加拿大版，', '美国版中文手册，', 'North American edition, ']) {
    assert.deepEqual(search('LX3520', context + 'E-75 指什么？'), [], context);
  }
  assert.deepEqual(search('LX2620', '美国版，E-75 指什么？'), []);
});

test('Kubota LX coolant capacities follow the exact CAB or ROPS model suffix', () => {
  const search = (model: string, configuration: string) => retrieve(
    '美国版，' + configuration + '，冷却液标称容量多少？', 20,
    { brand: '久保田', model, machineType: '拖拉机' },
  ).filter(item => item.sourceId === 'SRC-KB-LX3520-6F17063132' && item.heading.includes('冷却液标称容量'));

  const cab = search('LX3520SUHSDC', '驾驶室');
  assert.equal(cab.length, 1);
  assert.match(cab[0].text, /5\.8 L/);
  const rops = search('LX3520HSDRC', '防翻架');
  assert.equal(rops.length, 1);
  assert.match(rops[0].text, /4\.5 L/);
  assert.deepEqual(search('LX3520', '驾驶室'), []);
  assert.deepEqual(search('LX3520SUHSDC', '防翻架'), []);
});

test('Kubota glossary evidence can explain a named edition without treating it as machine configuration', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (model: string, content: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '久保田', model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const rightLeft = await ask('LX3520', '美国版说明书 6F170-6313-2。缩略语 RH/LH 的意思是什么？');
  assert.match(rightLeft.understanding, /前进方向.*右侧和左侧/);
  assert.match(rightLeft.sourceNote, /6F170-6313-2.*PDF物理第2页/);
  const wrongMarket = await ask('M5-091', '澳大利亚版说明书 3B791-9972-4。缩略语 ASABE 的意思是什么？');
  assert.doesNotMatch(wrongMarket.sourceNote ?? '', /KB-KUBOTA-US-MANUAL-TERM-004/);
  const originalMarket = await ask('M5-091', '美国版说明书 3B791-9972-4。缩略语 ASABE 的意思是什么？');
  assert.match(originalMarket.understanding, /美国农业与生物工程师学会/);
  assert.match(originalMarket.sourceNote, /3B791-9972-4.*PDF物理第2页/);
  const existing = retrieve('久保田 M5-091 2WD 禁止短接起动端子', 100);
  assert.ok(existing.some(chunk => chunk.entryId === 'KB-KB-M5-001'));
});
