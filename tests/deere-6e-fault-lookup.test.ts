import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { buildDiagnosticReply } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';

test('天津 6E 故障表的风险提示同时保留原页，错误机型和危险操作不能借用原因字段', () => {
  loadKnowledgeBase();
  const scope = { brand: '约翰迪尔', model: '6E-1404-PL' };
  const query = '制动踏板会慢慢下沉，手册提到后制动器活塞密封圈泄漏吗？';
  const chunks = retrieve(query, 8, scope);
  assert.equal(chunks[0]?.entryId, 'KB-JD-6E-OMSU64123-C2-CN-024');
  for (const [question, show] of [[query, true], [query + '如何拆掉制动器？', false],
    ['手册里这个问题的原因是什么？', false]] as const) {
    const input = { query: question, currentQuery: question, scope, retrieved: chunks, clarificationNeeded: false, llmConfigured: false };
    const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
    const reply = buildDiagnosticReply({ ...input, coordination: { ...coordination, route: 'safe' }, chunks });
    assert.equal(reply.understanding.includes('原表') || reply.understanding.includes('手册对这一现象'), show);
    assert.match(reply.understanding, /停止危险作业/);
    assert.deepEqual(reply.causes, []);
    if (show) {
      assert.match(reply.understanding, /密封圈/);
      assert.match(reply.sourceNote, /300-5/);
    }
  }
  const outOfScope = retrieve(query, 8, { ...scope, model: '6E-1404-N' });
  assert.ok(outOfScope.every(c => c.sourceId !== 'SRC-JD-6E-OMSU64123-C2-CN'));
});
