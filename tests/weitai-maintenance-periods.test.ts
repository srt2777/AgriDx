import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDiagnosticReply } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('潍泰英文册保养周期按机型、部件、提问意图和版次分别核对', () => {
  loadKnowledgeBase();
  const scope = { brand: '潍泰', model: 'TT304' };
  const cases = [
    ['风扇皮带多久检查一次？', '001', /50工作小时/],
    ['变速箱油位检查周期是多少？', '002', /200小时.*400小时/],
    ['防冻液更换周期是多久？', '003', /2年或1600工作小时/],
    ['手册上防冻液的有效期是多少？', '003', /2年或1600工作小时/],
  ] as const;
  for (const [query, suffix, expected] of cases) {
    const retrieved = retrieve(query, 8, scope);
    const id = 'KB-WT-TYTE-MT-' + suffix;
    assert.equal(retrieved[0]?.entryId, id, query);
    for (const [question, extra, cite] of [
      [query, '', true], [query, '；市场待确认', false],
      [query + '另有漏油，怎么拆？', '', false],
      [query + '同时请查另一个部件的周期。', '', false],
    ] as const) {
      const chunks = retrieved.map(chunk => ({ ...chunk, scopeBoundary: (chunk.scopeBoundary ?? '') + extra }));
      const input = { query: question, currentQuery: question, scope, retrieved: chunks, clarificationNeeded: false, llmConfigured: false };
      const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
      const reply = buildDiagnosticReply({ ...input, chunks, coordination });
      assert.equal(expected.test(reply.understanding), cite, question + ' ' + extra + ' ' + reply.understanding);
      if (cite) {
        assert.equal(reply.supportLevel, 'reference_only');
        assert.ok(reply.sourceNote.includes(id));
        assert.match(reply.sourceNote, /PDF物理第.*序列号/);
      }
    }
    assert.ok(retrieve(query, 8, { ...scope, model: 'TT304(G4)' }).every(chunk => chunk.entryId !== id));
  }
});
