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

test('查变速箱卡空挡的原因只引用对应原表和页码', () => {
  loadKnowledgeBase();
  const scope = { brand: '约翰迪尔', model: '6E-1404' };
  const query = '变速箱卡在空挡，很难换入其他挡，联动机构可能是什么问题？';
  const chunks = retrieve(query, 8, scope);
  const input = { query, currentQuery: query, scope, retrieved: chunks, clarificationNeeded: false, llmConfigured: false };
  const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
  const reply = buildDiagnosticReply({ ...input, coordination, chunks });
  assert.equal(coordination.route, 'local');
  assert.equal(chunks[0].entryId, 'KB-JD-6E-C2-FT-014');
  assert.match(reply.causes.map(c => c.text).join(' '), /联动装置/);
  assert.ok(reply.causes.every(c => c.evidenceIds.every(id => id === chunks[0].entryId)));
  assert.equal(reply.background, undefined);
  assert.match(reply.sourceNote, /300-4/);
  assert.doesNotMatch(JSON.stringify(reply), /空气滤清器|发动机正时|黏度过高/);
});
