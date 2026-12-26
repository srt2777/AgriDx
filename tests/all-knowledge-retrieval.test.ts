import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve, describeSource, deriveDiagnosticMetadata } from '../server/knowledge/retriever';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { hasIndexedReference, referenceVerification } from '../server/knowledge/evidence';
import { buildSystemPrompt, hasDiagnosticEvidence } from '../server/knowledge/systemPrompt';
import { createDiagnosticService } from '../server/diagnosis/service';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { isGuidanceCitation } from '../shared/guidance';
import { loadArchive } from '../server/knowledge/archive';

loadKnowledgeBase();

test('6971条学习资料逐条可按编号检索，区分6000条原理通识、875条术语参考与96条小型拖拉机通识', () => {
  const snapshot = loadKnowledgeSnapshot();
  const learning = snapshot.chunks.filter(chunk => chunk.entryType === '通识学习');
  assert.equal(learning.length, 6971);
  for (const original of learning) {
    const found = retrieve(`查阅 ${original.entryId!.toLowerCase()}`);
    assert.equal(found.length, 1, original.entryId);
    const chunk = found[0];
    assert.equal(chunk.entryId, original.entryId);
    assert.equal(chunk.text, original.text);
    assert.equal(chunk.status, original.status);
    assert.ok(chunk.locator?.includes(chunk.entryId!));
    assert.equal(chunk.diagnosticEvidence, false);
    assert.equal(hasIndexedReference(chunk), false);
    // 2026-10-22: an open (no brand/model) lookup uses TK as 通识 evidence; the data flag stays false.
    assert.equal(chunk.generalEvidence, chunk.learningKind === 'terminology' ? undefined : true);
    assert.equal(hasDiagnosticEvidence([chunk]), chunk.learningKind !== 'terminology');
    assert.equal(hasDiagnosticEvidence([{ ...chunk, generalEvidence: undefined }]), false);
    assert.equal(referenceVerification(chunk.status), 'unverified');
    assert.ok(Object.values(deriveDiagnosticMetadata(chunk).coverage).every(value => value === false));
    assert.match(describeSource(chunk), chunk.learningKind === 'terminology' ? /FAO AGROVOC术语关系参考/ : /通识（无手册页码）/);
    assert.match(describeSource({ ...chunk, generalEvidence: undefined }), /不是原厂手册证据/);
  }
  assert.deepEqual(retrieve('TK-9999'), []);
  assert.equal(retrieve('KB-YTO-LF-MANUAL-007', 6, { brand: '东方红', model: 'LF804S' })[0]?.entryId, 'KB-YTO-LF-MANUAL-007');
  assert.deepEqual(retrieve('KB-YTO-LF-MANUAL-007', 6, { brand: '久保田', model: 'LX2620' }), []);
});

test('案例来源显示为资料且数字型号不影响同编号的通识条目', async () => {
  const learning = retrieve('查阅 TK-1002');
  assert.equal(learning[0]?.entryId, 'TK-1002');
  assert.equal(learning[0]?.generalEvidence, true);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw new Error('unused'); } },
    { config: { logDecisions: false } });
  const answer = await diagnose({ history: [{ role: 'user', content: '东方红1002履带行走向左偏，拉右转向杆停住' }], diagnosisMode: 'knowledge_only' });
  const entry = answer.knowledgeSources.find(source => source.entryId === 'KB-YTO-1002-CASE202103050-001');
  assert.ok(entry);
  assert.match(entry.evidenceLabel!, /^资料：/);
  assert.equal(entry.applicability, 'matched');
  assert.equal(entry.pages?.pdf, '2');
});

test('已知型号优先匹配手册，覆盖不足的通识仅参考，未知型号不套用手册', () => {
  const found = retrieve('东方红 LF804S 启动机不转');
  assert.equal(found[0].entryId, 'KB-YTO-LF-MANUAL-007');
  assert.ok(found.filter(chunk => chunk.entryType === '通识学习').every(chunk => chunk.retrieval?.referenceOnly && !chunk.generalEvidence && !chunk.sourceId));
  const unknown = retrieve('发动机启动困难', 6, { machineType: '拖拉机', brand: '久保田', model: 'LX9999' });
  assert.ok(unknown.every(chunk => chunk.entryType === '通识学习' && chunk.retrieval?.referenceOnly));
  assert.deepEqual(retrieve('东方红 LF804S 启动困难', 6, { brand: '久保田', model: 'LX2620' }), []);
  assert.deepEqual(retrieve('TK-1001', 6, { machineType: '联合收割机' }), []);
  assert.deepEqual(retrieve('电动拖拉机 柴油机启动困难'), []);
});

test('纯通识及归档信息参与AI上下文，但不升级为直接维修证据', async () => {
  const previousMode = process.env.DIAGNOSIS_MODE;
  const previousExternal = process.env.ALLOW_EXTERNAL_AI;
  process.env.DIAGNOSIS_MODE = 'auto';
  process.env.ALLOW_EXTERNAL_AI = 'true';
  try {
    const sent: string[] = [];
    const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async messages => {
      sent.push(messages[0].content);
      return { result: { content: '通识原理参考，待验证。', model: 'test', provider: 'deepseek' }, primary: 'deepseek', fellBack: false };
    } }, { config: { logDecisions: false } });
    const response = await service({ history: [{ role: 'user', content: '解释 TK-1001 的原理' }] });
    assert.equal(sent.length, 1);
    assert.match(sent[0], /有效效率以燃料低热值为分母/);
    assert.match(sent[0], /通识知识参与分析/);
    assert.deepEqual(response.diagnosisTrace?.sentKnowledgeIds, ['TK-1001']);
    assert.equal(response.answerMode, 'knowledge-grounded', '2026-10-22: open question counts TK as 通识 evidence');
    assert.deepEqual(response.coordination?.directEligibleIds, []);
    const info = loadArchive().chunks.find(chunk => chunk.entryType === '资料索引')!;
    const indexed = { ...info, applicability: 'matched' as const, relevance: { score: 100, method: 'keyword-weighted-overlap' as const, calibrated: false as const } };
    const decision = decideDiagnosisRoute({ query: '资料来源', currentQuery: '资料来源', scope: { brand: info.brand, model: info.models?.[0] ?? info.model }, retrieved: [indexed], clarificationNeeded: false, llmConfigured: true });
    assert.ok(!decision.excludedKnowledgeIds?.includes(info.entryId!));
    assert.equal(decision.evidenceLevel, 'none');
    assert.ok(!decision.directEligibleIds?.length);
    const prompt = buildSystemPrompt({ query: 'TK-1001' });
    assert.match(prompt.message.content, /TK-1001/);
    assert.match(prompt.message.content, /通识（无手册页码）/);
    assert.equal(prompt.answerMode, 'knowledge-grounded');
  } finally {
    if (previousMode === undefined) delete process.env.DIAGNOSIS_MODE; else process.env.DIAGNOSIS_MODE = previousMode;
    if (previousExternal === undefined) delete process.env.ALLOW_EXTERNAL_AI; else process.env.ALLOW_EXTERNAL_AI = previousExternal;
  }
});

test('不启用模型时实际展示通识正文，危险操作继续走安全回复', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw new Error('must not call AI'); } }, { config: { logDecisions: false } });
  const response = await service({ history: [{ role: 'user', content: '拖拉机有效效率的燃料能量基准' }], diagnosisMode: 'knowledge_only' });
  assert.match(response.choices[0].message.content, /有效效率以燃料低热值为分母/);
  assert.match(response.localSummary!, /TK-1001/);
  assert.match(response.localSummary!, /未逐条完成/);
  const unsafe = await service({ history: [{ role: 'user', content: '查阅TK-1001，高压共轨怎么拆卸' }], diagnosisMode: 'ai_assisted' });
  assert.equal(unsafe.coordination?.route, 'safe');
  assert.doesNotMatch(unsafe.choices[0].message.content, /有效效率以燃料低热值为分母/);
});

test('小型拖拉机通识可回到公开原始资料，既不冒充原厂手册也不借用具体车的参数', async () => {
  const docs = loadKnowledgeSnapshot().chunks.filter(x => x.guidance !== undefined);
  assert.equal(docs.length, 96);
  const used = new Set<string>();
  for (const k of docs) {
    assert.ok(k.entryId && isGuidanceCitation(k.guidance));
    used.add(k.guidance.id);
    assert.equal(k.sourceId, undefined);
    assert.equal(k.pages, undefined);
    assert.equal(k.diagnosticEvidence, false);
    assert.equal(k.generalEvidence, undefined);
    assert.equal(retrieve('查阅 ' + k.entryId)[0].generalEvidence, true);
    assert.equal(isGuidanceCitation({ ...k.guidance, url: 'https://evil.example.org' }), false);
  }
  assert.equal(used.size, 8);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('provider') },
    { config: { logDecisions: false } });
  for (const [content, id] of [
    ['手扶机起步能捏一边转向吗', 'TK-6900'], ['手搓拖拉机能下地干活吗', 'TK-6879'],
    ['传动轴那个护罩都坏了，还能转一会儿吗', 'TK-6938'], ['手扶机挂拖斗能不能拉人', 'TK-6911'],
    ['小四轮的差速锁锁着能拐弯吗', 'TK-6959'], ['手扶拖拉机旋耕刀还在土里能转弯吗', 'TK-6967'],
    ['我家手扶拖拉机拉绳启动，绳子能绕手上吗', 'TK-6951'], ['小厂的四轮拖拉机怎么保养啊', 'TK-6888'],
  ]) {
    const d = await diagnose({ history: [{ role: 'user', content }], diagnosisMode: 'auto' });
    assert.deepEqual(d.knowledgeSources.map(s => [s.entryId, s.usage]), [[id, 'answer-evidence']], content);
    assert.ok(isGuidanceCitation(d.knowledgeSources[0].guidance), content);
    assert.equal(d.diagnosticReply?.supportLevel, 'general');
    assert.match(d.diagnosticReply!.sourceNote!, /无手册页码/);
    assert.equal(d.diagnosticReply?.understanding, retrieve('查阅 ' + id)[0].text.trim());
  }
  for (const content of ['久保田 LX2620 手扶起步要注意什么', '东方红 LF804S 能不能用火烤油底壳',
    '手扶拖拉机起步要不要捏一边转向把，有人被卷住了', '小拖拉机，油管又爆了，要不要调高安全阀',
    '小四轮油底壳被烤着火了怎么灭火', '我家这个小四轮 000123.04 能不能绕过联锁']) {
    const d = await diagnose({ history: [{ role: 'user', content }], diagnosisMode: 'auto' });
    assert.equal(d.knowledgeSources.some(s => s.guidance && s.usage === 'answer-evidence'), false, content);
  }
});

test('已启用模型时单条通识仍在本地回复，手册核验门槛保持不变', async () => {
  let attempts = 0;
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { attempts++; assert.fail('provider'); },
  }, { config: { logDecisions: false } });
  for (const content of ['查阅 TK-6876', '小厂的四轮拖拉机怎么保养啊', '小四轮的差速锁锁着能拐弯吗']) {
    const result = await diagnose({ history: [{ role: 'user', content }], diagnosisMode: 'auto' });
    assert.equal(result.coordination?.route, 'local');
    assert.equal(result.coordination?.reason, 'public_guidance');
    assert.notEqual(result.coordination?.evidenceLevel, 'direct_reference');
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    assert.equal(result.knowledgeSources.length, 1);
    assert.equal(result.knowledgeSources[0].usage, 'answer-evidence');
    assert.equal(result.knowledgeSources[0].diagnosticEvidence, false);
  }
  assert.equal(attempts, 0);
});
