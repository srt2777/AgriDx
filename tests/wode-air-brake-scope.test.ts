import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { archiveApplicability, resolveScope } from '../server/knowledge/scope';
import { buildDiagnosticReply, hasReliableManualEvidence } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';

test('沃得气刹压力故障表区分缺气与未配气刹，并排除国四机型', () => {
  loadKnowledgeBase();
  const context = { brand: '沃得', model: 'WF1804' };
  const id = 'KB-WD-WF22-FT-015';
  const page = retrieve('气刹系统气压不足', 8, context).find(c => c.entryId === id);
  assert.ok(page);
  assert.equal(page.requiredBrakeSystem, 'air');
  for (const query of ['气刹没有压力', '气制动无气压', '制动气压太低', '气压制动的安全阀关不严']) {
    assert.equal(archiveApplicability(page, resolveScope(query, context)), 'matched', query);
  }
  for (const query of ['没有安装气刹，气刹系统气压不足这一行可以用吗？',
    '本车只有液压制动，仪表显示气压不足，是否更换气泵？', '没有气刹，怎么检查气压表？', '无气制动，断气制动阀的表适用吗？',
    '未安装气刹，只有油刹', '本车没配气制动', 'without air brakes', '轮胎打不进气', '国四拖拉机气刹压力不足']) {
    assert.equal(archiveApplicability(page, resolveScope(query, context)), undefined, query);
    assert.ok(retrieve(query, 8, context).every(c => c.entryId !== id), query);
  }
});

test('已知封面机型且版次覆盖未核实时可引用故障表原页，其他身份疑点仍需澄清', () => {
  loadKnowledgeBase();
  const scope = { brand: '沃得', model: 'WF1804' };
  const query = '变速箱底下的检查窗盖滴油，是曲轴后油封还是输入轴油封？';
  const chunk = retrieve(query, 8, scope)[0];
  assert.equal(chunk.entryId, 'KB-WD-WF22-FT-003');
  assert.equal(hasReliableManualEvidence([chunk]), false);
  for (const [extra, allowed] of [['', true], ['；市场待核实', false], ['；发动机适配未知', false]] as const) {
    const retrieved = [{ ...chunk, scopeBoundary: chunk.scopeBoundary + extra }];
    const input = { query, currentQuery: query, scope, retrieved, clarificationNeeded: false, llmConfigured: false };
    const coordination = decideDiagnosisRoute({ ...input, requestedMode: 'knowledge_only' });
    const reply = buildDiagnosticReply({ ...input, chunks: retrieved, coordination });
    assert.deepEqual(reply.causes, []);
    assert.equal(reply.understanding.includes('输入轴轴承座'), allowed);
    if (allowed) {
      assert.equal(reply.supportLevel, 'reference_only');
      assert.match(reply.sourceNote, /物理第71页.*序列号覆盖仍须核实/);
      assert.doesNotMatch(reply.understanding, /涂胶|重新密封装配/);
    }
  }
});
