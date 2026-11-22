import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { retrieve } from '../server/knowledge/retriever';

const id = 'KB-JD-7M2204-OMRE578526-K5-CN-001';
const symptom = '整个液压系统不工作时检查供油和吸网';

test('a fault-table symptom outranks generic wording in unrelated manual headings', () => {
  loadKnowledgeSnapshot();
  const machine = { brand: '约翰迪尔', model: '7M-2204' };
  for (const [question, expected] of [
    ['停机后悬挂快速下沉，手册列出的可能原因是什么？', 'KB-JD-7M-K5-TS-007'],
    ['机油消耗量高，手册有哪些可能原因？', 'KB-JD-7M-K5-TS-026'],
  ]) {
    const results = retrieve('整机序列号 004001 ' + question, 6, machine);
    assert.equal(results[0].entryId, expected);
    assert.equal(results[0].applicability, 'matched');
    assert.ok(!retrieve('整机序列号 004000 ' + question, 6, machine).some(chunk => chunk.entryId === expected));
  }
});

test('one manual entry supports general reference and exact-model retrieval with its source scope', async () => {
  loadKnowledgeSnapshot();
  const general = retrieve(symptom, 30).find(chunk => chunk.entryId === id);
  assert.ok(general);
  assert.equal(general.applicability, 'pending');
  assert.equal(general.retrieval?.referenceOnly, true);
  assert.match(general.retrieval!.basis.join(' '), /机型专用资料可作为通用排查参考/);
  assert.match(general.scopeBoundary!, /004001/);

  const machine = { brand: '约翰迪尔', model: '7M-2204' };
  for (const query of [symptom, '零件号 004001，' + symptom]) {
    const candidate = retrieve(query, 10, machine).find(chunk => chunk.entryId === id);
    assert.equal(candidate?.applicability, 'pending');
    assert.equal(candidate?.retrieval?.referenceOnly, true);
  }
  assert.ok(!retrieve('整机序列号 004000，' + symptom, 30, machine).some(chunk => chunk.entryId === id));
  const specific = retrieve('整机序列号 004001，' + symptom, 10, machine).find(chunk => chunk.entryId === id);
  assert.ok(specific);
  assert.equal(specific.applicability, 'matched');
  assert.ok(!retrieve(symptom, 30, { brand: '约翰迪尔', model: '6M-2104(G4)' }).some(chunk => chunk.entryId === id));

  const executor = new ToolExecutor(buildContextRegistry());
  for (const context of [{}, { brand: '约翰迪尔', model: '7M-2204' }]) {
    const result = await executor.execute('search_knowledge', { query: symptom, context, limit: 5 });
    assert.equal(result.ok, true);
    assert.ok(JSON.parse(result.content).chunks.some((chunk: { entryId: string }) => chunk.entryId === id));
  }
  const response = await executor.execute('get_knowledge_entry', { entryId: id });
  assert.equal(response.ok, true);
  const detail = JSON.parse(response.content);
  assert.equal(detail.sourceId, 'SRC-JD-7M2204-OMRE578526-K5-CN');
  assert.match(detail.content, /第294页/);
  assert.match(detail.content, /004001/);
});
