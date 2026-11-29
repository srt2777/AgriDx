import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiagnosticReply } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('沭河双语手册保留踏板行程分歧，读数条件与高风险问答分别核对', () => {
  loadKnowledgeBase();
  const scope = { brand: '沭河', model: 'SH804' };
  for (const [query, suffix, value] of [
    ['手册中主离合器踏板自由行程有哪几个范围？', '062', /25至30.*28至40.*30至40/],
    ['主变速杆右侧油尺何时读取传动油位，手册怎么说？', '057', /5分钟/],
  ] as const) {
    const chunks = retrieve(query, 8, scope);
    assert.equal(chunks[0]?.entryId, 'KB-SHUHE-SH90-AGRISON-' + suffix);
    for (const [question, allowed] of [[query, true], [query + '另外怎么拆？', false], [query + '同时发动机冒烟。', false]] as const) {
      const input = { query: question, currentQuery: question, scope, retrieved: chunks, clarificationNeeded: false, llmConfigured: false };
      const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
      const reply = buildDiagnosticReply({ ...input, chunks, coordination: { ...coordination, route: 'safe' } });
      assert.equal(value.test(reply.understanding), allowed, question);
      assert.match(reply.understanding, /停止危险作业/);
      if (allowed) {
        assert.equal(reply.supportLevel, 'reference_only');
        assert.match(reply.sourceNote, /PDF物理第/);
      }
    }
  }
});
