import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('7M-2204 K5 isolates shared diagnostic-code numbers by controller', () => {
  loadKnowledgeBase();
  const context = { brand: '约翰迪尔', model: '7M-2204', machineType: '拖拉机' };
  const matching = (query: string) => retrieve(query, 15, context)
    .filter(chunk => chunk.entryId?.startsWith('KB-JD-7M-K5-ROW-'));
  for (const [controller, label] of [['HCU', '悬挂架控制单元'], ['SCU', '选择控制阀控制单元']]) {
    const result = matching(`整机序列号 004005，${controller} 523910.02 含义是什么？`);
    assert.deepEqual(result.map(r => r.entryId), [`KB-JD-7M-K5-ROW-${controller}-523910-02`]);
    assert.ok(result[0].text.includes(label), controller);
  }
  assert.equal(matching('整机序列号 004005，523910.02 含义是什么？').length, 0);
  assert.equal(matching('整机序列号 004000，HCU 523910.02 含义是什么？').length, 0);
});
