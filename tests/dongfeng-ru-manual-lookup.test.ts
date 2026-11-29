import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiagnosticReply } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('东风俄文手册可回答书中记录，保留排放和年款的适用限制', () => {
  loadKnowledgeBase();
  const scope = { brand: '东风', model: 'DF804' };
  for (const [question, suffix, fact] of [
    ['手册中离合器带负荷打滑有哪些可能原因？', '001', '压盘沾油'],
    ['发动机机油液位停机多久后读取，手册怎么说？', '027', '15分钟'],
  ] as const) {
    const retrieved = retrieve(question, 8, scope);
    const id = 'KB-DONGFENG-DF804-DF904-RU-' + suffix;
    assert.equal(retrieved[0]?.entryId, id);
    for (const [query, extra, cite] of [
      [question, '', true], [question, '；手册机型待核实', false],
      [question + '另外怎么拆卸？', '', false],
      [question.replace(/手册中|，手册怎么说/g, ''), '', false],
    ] as const) {
      const chunks = retrieved.map(c => ({ ...c, scopeBoundary: c.scopeBoundary + extra }));
      const input = { query, scope, currentQuery: query, retrieved: chunks, clarificationNeeded: false, llmConfigured: false };
      const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
      const reply = buildDiagnosticReply({ ...input, chunks, coordination });
      assert.equal(reply.understanding.includes(fact), cite, query + extra);
      if (cite) {
        assert.equal(reply.supportLevel, 'reference_only');
        assert.ok(reply.sourceNote.includes(id));
        assert.match(reply.sourceNote, /排放、生产年款和市场版次待核实/);
      }
    }
    assert.ok(retrieve('国四 ' + question, 8, scope).every(c => c.entryId !== id));
    assert.ok(retrieve(question, 8, { ...scope, model: 'DF904-6(G4)' }).every(c => c.entryId !== id));
  }
});
