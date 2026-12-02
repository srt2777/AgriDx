import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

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
