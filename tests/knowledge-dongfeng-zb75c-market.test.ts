import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagramReference } from '../server/diagnosis/reply';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('ZB75c engine evidence requires the Australian manual market and matching engine', () => {
  loadKnowledgeBase();
  const scope = { brand: '东风', model: 'ZB75c', machineType: '拖拉机' };
  const prefix = 'KB-DF-ZB75C-AU-ENG-';
  const question = '发动机机油液位升高，手册列出哪些原因？';
  const search = (request: string) => retrieve(request, 15, scope)
    .filter(item => item.entryId?.startsWith(prefix));

  const query = '澳大利亚市场，实装发动机 LR4B3-T67，' + question;
  const found = diagramReference(query, search(query));
  assert.equal(found?.chunk.entryId, prefix + 'OIL-LEVEL-RISING');
  assert.equal(found.chunk.requiredMarket, 'AU');
  assert.equal(found.chunk.engineModel, 'LR4B3-T67');
  assert.match(found.chunk.locator ?? '', /第8\.1\.9节/);
  assert.match(found.text, /气缸垫.*水堵/);
  for (const condition of [
    '', '中国版，', '还没确认是澳大利亚版，', '不是澳版，',
    '澳大利亚版和中国版，', '澳大利亚版中文说明书，', '澳大利亚版，实装发动机 WP7H，',
  ]) {
    assert.deepEqual(search(condition + question).map(row => row.entryId), [], condition);
  }
});

test('battery heating keeps the selected tractor identity and cites the battery table', () => {
  loadKnowledgeBase();
  const scope = { brand: '东风', model: 'ZB75c', machineType: '拖拉机' };
  const query = '澳大利亚版，蓄电池异常发热，手册列出哪些原因？';
  const reference = diagramReference(query, retrieve(query, 15, scope));
  assert.equal(reference?.chunk.entryId, 'KB-DF-ZB75C-AU-BATTERY-HEAT');
  assert.match(reference.chunk.locator ?? '', /第8\.3\.1\(b\)节/);
  assert.match(reference.text, /短路.*过充电/);
});
