import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { buildDiagnosticReply } from '../server/diagnosis/reply';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { rankOperatorEvidence } from '../server/diagnosis/observation-ranking';
import { observeTurn, observedTerms } from '../server/diagnosis/field-observations';
import { decideCoordination } from '../server/knowledge/coordination';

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

test('同版的升降与起动近似问题按用户观察排序，保留参考证据等级和被排除项', () => {
  const scope = { machineType: '拖拉机', brand: '约翰迪尔', model: '6E-1004 (G4)' };
  for (const [text, first, alternative] of [
    ['提升器升得很慢', 'KB-JD-6E-G4-OMTR115296-032', 'KB-JD-6E-G4-OMTR115296-031'],
    ['打火的时候马达没转', 'TF1000-JD6E-005', 'TF1000-JD6E-001'],
    ['能听见马达转，发动机没着', 'TF1000-JD6E-001', 'TF1000-JD6E-005'],
  ]) {
    const report = observeTurn(undefined, text);
    assert.ok(report);
    const query = text + ' ' + observedTerms(report);
    const rows = retrieve(query, 18, scope);
    const one = rows.find(r => r.entryId === first), two = rows.find(r => r.entryId === alternative);
    assert.ok(one && two, text);
    // Force the unhelpful order to check both directions independently
    // of the ID tie break. Score and reference metadata come from the KB.
    const input = { query, currentQuery: text, scope, retrieved: [two, one], clarificationNeeded: false,
      llmConfigured: false, requestedMode: 'knowledge_only' as const };
    const before = decideCoordination(input);
    const after = rankOperatorEvidence(input, before, report);
    assert.deepEqual(input.retrieved.map(row => row.entryId), [first, alternative], text);
    assert.equal(after.route, before.route);
    assert.equal(after.reason, before.reason);
    assert.deepEqual(new Set(after.referenceOnlyIds), new Set(before.referenceOnlyIds));
    assert.deepEqual(new Set(after.directEligibleIds), new Set(before.directEligibleIds));
    assert.deepEqual(new Set(after.excludedKnowledgeIds), new Set(before.excludedKnowledgeIds));
    assert.deepEqual(after.candidates?.map(item => item.entryId), [first, alternative]);
    input.retrieved = [two, one];
    assert.equal(rankOperatorEvidence(input, { ...before, route: 'safe' }, report).route, 'safe');
    assert.deepEqual(input.retrieved.map(row => row.entryId), [alternative, first]);
    for (const change of [{ status: '待核验' }, { version: '其他版次' }, { sourceId: '另一册' },
      { scopeBoundary: '配置待定' }, { trialSample: one.trialSample, faultCodes: ['P1234'] }]) {
      const altered = { ...input, retrieved: [two, { ...one, ...change }] };
      const routed = decideCoordination(altered);
      assert.equal(rankOperatorEvidence(altered, routed, report), routed);
      assert.deepEqual(altered.retrieved.map(row => row.entryId), [alternative, first]);
    }
  }
});

test('口述起动、提升方向和下沉条件在最终回答中与实际引用一致', async () => {
  const { createDiagnosticService } = await import('../server/diagnosis/service');
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false,
    chat: async () => assert.fail('本地回答不应请求外部模型'),
  }, { config: { logDecisions: false } });
  const ask = (content: string, model = '6E-1004 (G4)', brand = '约翰迪尔') => diagnose({
    history: [{ role: 'user', content }], machineType: '拖拉机', model, brand, diagnosisMode: 'knowledge_only',
  });
  const starter = await ask('打火的时候马达没转');
  assert.match(starter.choices[0].message.content, /起动机没转/);
  assert.doesNotMatch(starter.choices[0].message.content, /油箱没有燃油/);
  assert.equal(starter.knowledgeSources[0]?.entryId, 'TF1000-JD6E-005');
  const turns = await ask('能听见马达转，发动机没着');
  assert.equal(turns.knowledgeSources[0]?.entryId, 'TF1000-JD6E-001');
  assert.ok(!turns.knowledgeSources.some(s => s.entryId === 'TF1000-JD6E-005'));
  const lift = await ask('提升器升得很慢');
  assert.equal(lift.knowledgeSources[0]?.entryId, 'KB-JD-6E-G4-OMTR115296-032');
  const causes = lift.diagnosticReply!.causes;
  assert.equal(causes.filter(c => c.text.includes('悬挂负荷过大')).length, 1);
  assert.equal(causes.find(c => c.text.includes('悬挂负荷过大'))?.evidenceIds.length, 2);
  assert.ok(causes.every(c => c.evidenceIds.every(id => lift.knowledgeSources.some(s => s.entryId === id))));
  const drop = await ask('农具抬起来自己往下掉', 'LF804S', '东方红');
  assert.match(drop.diagnosticReply!.understanding, /自行下沉.*远离.*\n.*频繁点头，停机后沉降快/);
  assert.match(drop.diagnosticReply!.questions[0].text, /停机后才下沉/);
  assert.ok(drop.knowledgeSources.some(s => s.entryId === 'TF1000-YTOLF-024'));

  const question = '我是说马达有声音，空转，没带动发动机，能看看手册怎么说';
  const first = await ask(question, '3045B');
  assert.equal(first.knowledgeSources.length, 9);
  const follow = (answer: string) => diagnose({
    machineType: '拖拉机', model: '3045B', brand: '约翰迪尔', diagnosisMode: 'knowledge_only',
    history: [{ role: 'user', content: question }, { role: 'assistant', content: answer },
      { role: 'user', content: '那你说的第三条是什么？' }],
  });
  const original = first.choices[0].message.content;
  const third = await follow(original);
  assert.deepEqual(third.knowledgeSources.map(s => s.entryId), ['KB-JD-OMSU47928-I8-CAUSE-054-03']);
  assert.match(third.choices[0].message.content, /换向器表面烧伤或有油污/);
  const tampered = await follow(original.replace('换向器表面烧伤或有油污', '虚构的第三项'));
  assert.equal(tampered.knowledgeSources.length, 0);
  assert.doesNotMatch(tampered.choices[0].message.content, /虚构|表面烧伤/);
});

test('东方红同机型区分发动机无力与制动力不足，故障表只读原因并保留安全提示', async () => {
  const { createDiagnosticService } = await import('../server/diagnosis/service');
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false,
    chat: async () => assert.fail('不应调用外部模型') }, { config: { logDecisions: false } });
  const ask = (content: string) => diagnose({ machineType: '拖拉机', model: 'LF804S', brand: '东方红',
    history: [{ role: 'user', content }], diagnosisMode: 'knowledge_only' });
  const power = await ask('现在倒是能跑，带着负荷转速就往下掉，黑烟挺大');
  assert.match(power.diagnosticReply!.understanding, /转速下降.*冒黑烟/);
  assert.ok(!power.knowledgeSources.some(row => row.heading.includes('制动')));
  assert.doesNotMatch(power.choices[0].message.content, /制动|摩擦片|刹车/);
  const braking = await ask('我这台制动力不足，手册里列了哪些可能的原因？');
  assert.equal(braking.coordination?.route, 'safe');
  assert.equal(braking.diagnosticReply?.supportLevel, 'reference_only');
  const cited = braking.knowledgeSources.filter(s => s.usage === 'answer-evidence');
  assert.deepEqual(cited.map(s => s.entryId), ['010', '051', '086', '110'].map(n => 'TF1000-YTOLF-' + n));
  assert.ok(cited.every(s => s.pages?.pdf === '64' && s.referenceVerification === 'verified'));
  assert.match(braking.diagnosticReply!.understanding, /停止危险作业.*\n+.*制动力不足.*\n.*原始配置/);
  assert.doesNotMatch(braking.choices[0].message.content, /转速也上不去|更换摩擦片|清洗制动泵|排出管内空气/);
  const spoken = await diagnose({ machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    history: [{ role: 'user', content: '东方红LF804S，制动力不足，手册里列了哪些可能的原因？' }] });
  assert.equal(spoken.coordination?.route, 'safe');
  assert.deepEqual(spoken.diagnosticReply?.background, braking.diagnosticReply?.background);
  assert.deepEqual(spoken.knowledgeSources.filter(s => s.usage === 'answer-evidence').map(s => s.entryId),
    cited.map(s => s.entryId));
  const one = await ask('我想看看手册里写的 TF1000-YTOLF-010');
  assert.equal(one.coordination?.route, 'safe');
  assert.deepEqual(one.knowledgeSources.map(s => s.entryId), ['TF1000-YTOLF-010']);
  assert.match(one.choices[0].message.content, /摩擦片严重磨损或偏磨/);
  const mixed = await ask('踩刹车刹不住，还冒黑烟，发动机也感觉没劲');
  assert.equal(mixed.coordination?.route, 'safe');
  assert.doesNotMatch(mixed.choices[0].message.content, /摩擦片严重磨损或偏磨/);
});
