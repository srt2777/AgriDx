import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('7M e19 tow-related fault codes require the original controller, configuration and serial range', () => {
  loadKnowledgeBase();
  const context = { brand: '约翰迪尔', model: '7M-2304', machineType: '拖拉机' };
  const findCode = (query: string, model = context.model) => retrieve(query, 10, { ...context, model })
    .filter(chunk => chunk.entryId?.startsWith('KB-JD-7M-OMAL249107-E19-PTP-'));
  const scope = '整机序列号 100105，配 e19 PowerShift，';
  const hit = findCode(scope + 'PTP 522198.31 含义是什么？');
  assert.deepEqual(hit.map(chunk => chunk.entryId), ['KB-JD-7M-OMAL249107-E19-PTP-522198-31']);
  assert.match(hit[0].text, /拨叉轴 2 卡在分离状态、朝向位置 2/);
  assert.match(hit[0].text, /12 至 13 挡/);
  for (const query of [
    scope + 'ECU 522198.31 含义是什么？',
    '整机序列号 100105，PTP 522198.31 含义是什么？',
    '整机序列号 100105，配 AutoPowr 而非 e19 PowerShift，PTP 522198.31 含义是什么？',
    '整机序列号 100000，配 e19 PowerShift，PTP 522198.31 含义是什么？',
  ]) assert.equal(findCode(query).length, 0, query);
  assert.equal(findCode(scope + 'PTP 522198.31 含义是什么？', '7M-2204').length, 0);
});
