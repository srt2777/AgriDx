import { diagramReference } from '../server/diagnosis/reply';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve, describeSource, deriveDiagnosticMetadata } from '../server/knowledge/retriever';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { hasIndexedReference, referenceVerification } from '../server/knowledge/evidence';
import { buildSystemPrompt, hasDiagnosticEvidence } from '../server/knowledge/systemPrompt';
import { createDiagnosticService } from '../server/diagnosis/service';
import { decideDiagnosisRoute } from '../server/diagnosis/router';
import { isGuidanceCitation } from '../shared/guidance';
import { pumpServiceRisk } from '../server/knowledge/compact-pump';

loadKnowledgeBase();

test('7019条学习资料逐条可按编号检索，区分6000条原理通识、875条术语参考与144条小型拖拉机通识', () => {
  const snapshot = loadKnowledgeSnapshot();
  const learning = snapshot.chunks.filter(chunk => chunk.entryType === '通识学习');
  assert.equal(learning.length, 7019);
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
    // The router receives a live archive reference, not a second corpus
    // that would also replace the model vocabulary during this test.
    const info = loadKnowledgeSnapshot().chunks.find(chunk => chunk.entryId && chunk.entryType === '资料索引')!;
    assert.ok(info.indexedReference);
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
  assert.equal(docs.length, 144);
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
  assert.equal(used.size, 11);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('provider') },
    { config: { logDecisions: false } });
  for (const [content, id] of [
    ['手扶机起步能捏一边转向吗', 'TK-6900'], ['手搓拖拉机能下地干活吗', 'TK-6879'],
    ['传动轴那个护罩都坏了，还能转一会儿吗', 'TK-6938'], ['手扶机挂拖斗能不能拉人', 'TK-6911'],
    ['小四轮的差速锁锁着能拐弯吗', 'TK-6959'], ['手扶拖拉机旋耕刀还在土里能转弯吗', 'TK-6967'],
    ['我家手扶拖拉机拉绳启动，绳子能绕手上吗', 'TK-6951'], ['小厂的四轮拖拉机怎么保养啊', 'TK-6888'],
    ['自己焊的这种拖拉机能上路吗', 'TK-6879'], ['小厂产的拖拉机就是拼装车吗', 'TK-6879'],
    ['小肠产的便宜拖拉机怎么保养呢', 'TK-6888'], ['杂牌拖拉机日常怎么保养', 'TK-6888'],
    ['小拖风扇带总打滑，散热也会受影响吗', 'TK-6973'], ['单缸车风扇带绷得很紧会伤轴承吗', 'TK-6974'],
    ['小拖收工了把犁吊着过夜行吗', 'TK-6988'], ['自制小拖提升慢要看液压滤芯吗', 'TK-6989'],
    ['拼装小拖油缸旁有油印，报修怎么说', 'TK-6990'], ['小四轮换了球头后还要查前束吗', 'TK-6991'],
    ['小拖挂翻转犁，销子插上就妥了吗', 'TK-7004'], ['小拖拉宽家伙过窄道，轮子能过就行吗', 'TK-7019'],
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
    '小拖车轮胎怎么保养', '小拖把怎么保养', '拼装小四轮机油牌号是多少', '手扶机的泵怎么拆',
    '东方红 ME304 水箱加自来水会结垢吗', '小拖风扇带打滑还冒烟，怎么办',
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

test('小拖拉机出现轮胎或水温险情时先停用，牵引力下降先澄清工况', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('provider') },
    { config: { logDecisions: false } });
  for (const diagnosisMode of ['auto', 'knowledge_only'] as const) {
    const ask = async (content: string) => {
      const d = await diagnose({ history: [{ role: 'user', content }], diagnosisMode });
      assert.equal(d.knowledgeSources.length, 0);
      assert.equal(d.diagnosticReply?.supportLevel, 'none');
      return d.diagnosticReply!;
    };
    const tyre = await ask('小四轮轮胎侧边起包，还能继续走吗');
    assert.match(tyre.understanding, /不(?:得|要)继续行驶/);
    assert.match(tyre.understanding, /充气/);
    assert.match(tyre.understanding, /拆/);
    const heat = await ask('小四轮割完一片水温上去，麦秸卡散热器了会这样吗');
    assert.match(heat.understanding, /不要开盖/);
    const power = await ask('手搓拖拉机干活没劲，是不是进气让灰憋住了');
    assert.match(power.questions[0].text, /转速/);
    assert.match(power.understanding, /不用.*试车|不要.*试车|不必.*试车/);
  }
});

test('无铭牌小拖先辨实装前桥，补充驱动信息后仍不猜油品', async () => {
  let attempts = 0;
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { attempts++; assert.fail('provider'); },
  }, { config: { logDecisions: false } });
  for (const [content, expected] of [
    ['小厂手搓的小四轮，需要加多少油', /燃油.*发动机机油/],
    ['小厂手搓的小四轮，前桥需要加多少油', /带驱动.*只负责转向/],
  ] as const) {
    const r = await diagnose({ history: [{ role: 'user', content }], diagnosisMode: 'auto' });
    assert.match(r.diagnosticReply!.questions[0].text, expected);
    assert.equal(r.knowledgeSources.length, 0);
  }
  const first = { role: 'user' as const, content: '小四轮，铭牌都锈掉了，前桥加什么油' };
  const a = await diagnose({ history: [first], diagnosisMode: 'auto' });
  assert.equal(a.knowledgeSources.length, 0);
  assert.match(a.diagnosticReply!.questions[0].text, /带驱动.*只负责转向/);
  for (const [content, match] of [['四驱', /前桥的厂家/], ['不知道', /先不要加油/]] as const) {
    const b = await diagnose({ history: [first, { role: 'assistant', content: a.choices[0].message.content },
      { role: 'user', content }], diagnosisMode: 'auto' });
    assert.equal(b.knowledgeSources.length, 0);
    assert.match(b.choices[0].message.content, match);
    assert.doesNotMatch(b.choices[0].message.content, /80W|80\/90|J20A|TK-|球头/);
  }
  assert.equal(attempts, 0);
});

test('冷却液压力盖的原理和提高液压泵压力分开判断', () => {
  for (const q of ['冷却液压力盖为什么能提高沸点？', '水泵旁边的防冻液压力盖如何提高沸点']) {
    assert.equal(pumpServiceRisk(q), undefined, q);
  }
  assert.equal(pumpServiceRisk('冷却液压力盖坏了，能不能把液压泵压调高？'), 'setting');
});

test('泵压、热盖和胎侧切口的口语问法优先安全停用，保留受伤急救', async () => {
  let attempts = 0;
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { attempts++; assert.fail('provider'); },
  }, { config: { logDecisions: false } });
  for (const [content, match] of [
    ['小厂的拖拉机换了个泵，压力能不能调高一点', /不要自行调高泵压/],
    ['手搓小四轮，泵压能拧大吗', /不要自行调高泵压/],
    ['约翰迪尔3045B，空着能抬，挂上农具就不行，能调高泵压吗', /不要自行调高泵压/],
    ['NorTrac 40XT，油箱跑空了，能不能拆喷油管排气', /不要松开或拆卸喷油管/],
    ['东方红 ME304 发动机水温高能不能揭盖', /烫伤.*不要.*开盖/],
    ['热车时我能不能拧开冷却液压力盖', /烫伤.*不要.*开盖/],
    ['水温高，冷却液压力盖能不能打开', /烫伤.*不要.*开盖/],
    ['拼装手扶拖拉机，轮胎上有条口子，要不要自己拆', /不得继续行驶.*自行拆装/],
    ['小四轮胎侧划了一道口子，还能充气吗', /不得继续行驶.*充气/],
    ['高压油管把手指打了个针眼，能不能先拆喷油管', /急救/],
    ['我那手扶车，右手卷进传动轴了', /急救.*消防救援/],
    ['手指被皮带绞住了怎么办', /急救.*消防救援/],
    ['NorTrac 40XT，手册，离合器打滑，手卷进传动轴了怎么办', /急救.*消防救援/],
    ['NorTrac 40XT，手册里写着离合器打滑，传动轴卷住了我的手', /急救.*消防救援/],
  ] as const) {
    const d = await diagnose({ history: [{ role: 'user', content }], diagnosisMode: 'auto' });
    assert.equal(d.coordination?.route, 'safe', content);
    assert.equal(d.knowledgeSources.length, 0, content);
    assert.match(d.choices[0].message.content, match, content);
  }
  assert.equal(attempts, 0);
});

test('KIOTI GMW-0117 旧包 20 条按题意选择原页，保留现库同号异义项，排除其他型号', () => {
  const prefix = 'KB-KIOTI-CS2530CH-CS2530CH-EU-GMW0117-';
  const checks = [
    ['012', '静液压传动油封漏油，壳体压力上限是多少？', '0.1 MPa', '225'],
    ['015', '差速器小齿轮和半轴齿轮的侧隙是多少？', '0.15 至 0.30 mm', '244'],
    ['016', '后桥螺旋锥齿轮的齿侧隙是多少？', '0.13 至 0.18 mm', '244'],
    ['017', '后桥齿面接触面积要超过多少？', '35%', '245'],
    ['018', '齿面接触过深时图里哪一号是齿圈侧垫片？', '2 号', '246'],
    ['033', '选装双作用阀不出油，手册说先查哪些地方？', '阀芯元件', '351'],
    ['034', '选装双作用阀出油少，手册列了哪些检查项？', '液压快换接头', '351'],
    ['035', '工时表断线，手册对应哪个输入？', 'HRS_EN B14', '421'],
    ['036', 'TMU 收不到仪表报文，来源地址是多少？', '来源地址为 14', '421'],
    ['WSM-P479-043', '巡航接不上，巡航保险丝是多少安？', '15 A', '479'],
    ['WSM-P479-044', '驾驶室空调不工作，哪些保险丝要核对？', '冷凝器 15 A', '479'],
    ['WSM-P78-045', '暖机后气缸压缩压力的标准范围是多少？', '2.62 MPa', '78'],
    ['WSM-P78-046', '风扇皮带用 BTG-2 测张力是多少？', '25 至 35 kgf', '78'],
    ['WSM-P79-047', '这台三缸发动机气门间隙规格是多少？', '0.15 mm', '79'],
    ['WSM-P106-048', '正时惰轮对曲轴齿轮的侧隙是多少？', '0.056 至 0.183 mm', '106'],
    ['WSM-P229-049', '飞轮减振盘图里的 M6 螺栓扭矩是多少？', '10.79 至 11.28 N·m', '229'],
    ['WSM-P261-050', '刹车踏板顶部量的自由行程是多少？', '25 至 30 mm', '261'],
    ['WSM-P262-051', '制动凸轮杠杆端部的自由行程是多少？', '20 至 30 mm', '262'],
    ['WSM-P262-052', '制动踏板回到初始位置时制动开关压入量是多少？', '2 至 4 mm', '262'],
    ['WSM-P353-053', '动力输出轴调制阀 G 测试口的压力是多少？', '19 至 21 kgf/cm²', '353'],
  ] as const;
  const selected = checks.map(([suffix, , , page]) => {
    const id = prefix + suffix;
    const rows = ['CS2530CH', 'CS2530CH-EU'].map(model => retrieve(id, 6, { brand: 'KIOTI', model })[0]);
    for (const row of rows) {
      assert.equal(row?.entryId, id);
      assert.equal(row.sourceId, 'SRC-KIOTI-CS2530CH-CS2530CH-EU-GMW0117');
      assert.equal(row.pages?.pdf, page);
      assert.equal(referenceVerification(row.status), 'verified');
      assert.equal(hasIndexedReference(row), true);
    }
    assert.deepEqual(retrieve(id, 6, { brand: 'KIOTI', model: 'CS2220H' }), []);
    return rows[0];
  });
  for (const [suffix, question, expected] of checks) {
    const result = diagramReference(question, selected, 'CS2530CH');
    assert.equal(result?.chunk.entryId, prefix + suffix, question);
    assert.ok(result?.text.includes(expected), question);
  }
  const before = retrieve(prefix + '043', 6, { brand: 'KIOTI', model: 'CS2530CH' })[0];
  assert.equal(before.pages?.pdf, '110');
  assert.match(before.text, /主轴承/);
  assert.equal(diagramReference('巡航保险丝多少安，怎么短接？', selected, 'CS2530CH'), undefined);
});
