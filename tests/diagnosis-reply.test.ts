import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDiagnosticReply, renderDiagnosticReply, hasReliableManualEvidence } from '../server/diagnosis/reply';
import type { CoordinationDecision, DiagnosticReply } from '../shared/diagnosis';
import { SAFE_SERVICE, SAFE_STOP, safetyOpening, singlePrecaution } from '../shared/diagnostic-presentation';
import type { KnowledgeChunk } from '../server/knowledge/types';

const route: CoordinationDecision = { requestedMode: 'knowledge_only', effectiveMode: 'knowledge_only', route: 'local', reason: 'local_requested', evidenceLevel: 'partial', llmConfigured: false };
const manual: KnowledgeChunk = {
  source: 'synthetic.md', entryId: 'TEST-001', sourceId: 'SRC-TEST-001', heading: 'TEST-001｜合成故障',
  indexedReference: { entryId: 'TEST-001', sourceId: 'SRC-TEST-001' }, entryType: '维护/故障知识',
  status: '已核验', applicability: 'matched', scopeBoundary: '合成测试机型',
  text: '- 故障现象：合成灯光不亮。\n- 可能原因：合成接头松动；合成灯泡损坏\n- 诊断步骤：观察合成灯光状态；记录报警原文\n- 安全提醒：不要短接安全联锁。',
};
const plan = (chunks: KnowledgeChunk[] = [], progress = '') => buildDiagnosticReply({ query: '灯光不亮', chunks, scope: { brand: '合成品牌', model: 'M1' }, coordination: route, progress });

test('an exact safety decal lookup cites its original page while keeping the restricted route', () => {
  const decal: KnowledgeChunk = {
    ...manual, heading: 'TEST-001｜安全标签 M117557：动力输出说明', entryType: '安全操作',
    text: '- 手册要点：保持护罩就位，动力输出轴仅以 540 转/分运转。',
    version: 'OMLVU19126 A9', locator: 'PDF物理第7页，安全标签。', scopeBoundary: '约翰迪尔 4105 北美版。',
  };
  const run = (query: string) => buildDiagnosticReply({
    query, chunks:[decal], scope:{machineType:'拖拉机',brand:'约翰迪尔',model:'4105'},
    coordination:{...route,route:'safe',reason:'high_risk_restricted'},
  });
  const reference = run('安全标签 M117557 规定动力输出轴转速是多少？');
  assert.match(reference.understanding,/540 转\/分/);
  assert.match(reference.understanding,/安全停机/);
  assert.match(reference.sourceNote,/PDF物理第7页.*TEST-001/);
  assert.doesNotMatch(run('安全标签 M117557 怎么拆掉护罩后继续运行？').understanding,/540/);
  assert.doesNotMatch(run('安全标签 M159705 规定动力输出轴转速是多少？').understanding,/540/);
});

test('local reply cites only actual matched reviewed candidates and preserves uncertain status', () => {
  const before = JSON.stringify(manual);
  const reply = plan([manual]);
  assert.equal(reply.supportLevel, 'manual');
  assert.equal(reply.causes.length, 2);
  assert.ok(reply.causes.every(cause => cause.evidenceIds[0] === 'TEST-001' && cause.basis === 'source_candidate'));
  const rendered = renderDiagnosticReply(reply);
  assert.doesNotMatch(rendered, /【服务状态】|未调用外部|kb-rag|当前未启用/);
  assert.match(rendered, /待验证/);
  assert.equal(JSON.stringify(manual), before);
  for (const changes of [{ status: '待核验' }, { status: '核验失败' }, { applicability: 'pending' as const }]) {
    const pending = plan([{ ...manual, ...changes }]);
    assert.equal(pending.causes.length, 0);
    assert.notEqual(pending.supportLevel, 'manual');
  }
});

test('同一原因和观察步骤只列一次并保留所有出处，方向和数值差异分别列出', () => {
  const rows = ['上升油路受阻；负荷超过 1.5 t', '上升油路受阻。；下降油路受阻。；负荷超过 15 t。'].map((causes, i) => {
    const entryId = 'TEST-00' + (i + 1);
    return { ...manual, entryId, heading: entryId + '｜合成故障', indexedReference: { entryId, sourceId: manual.sourceId! },
      text: '- 故障现象：合成灯光不亮。\n- 可能原因：' + causes + '\n- 诊断步骤：记录报警原文' + (i ? '。' : '') };
  });
  const reply = plan(rows);
  assert.deepEqual(reply.causes.map(c => c.text), ['上升油路受阻', '负荷超过 1.5 t', '下降油路受阻。', '负荷超过 15 t。']);
  assert.deepEqual(reply.causes[0].evidenceIds, rows.map(row => row.entryId));
  assert.deepEqual(reply.suggestions.filter(s => s.kind === 'record' || s.kind === 'observe').map(s => s.evidenceIds),
    [rows.map(row => row.entryId)]);
});

test('宽泛部件命中不能给机械异响附上无关电路禁令，电气问题和通用禁令仍保留', () => {
  const fuse = { ...manual, entryType: '安全操作', retrieval: { tier: 'component' as const, basis: ['匹配部件'], referenceOnly: true },
    text: '- 安全提醒：禁止用导线代替保险丝；禁止靠近转动部件。' };
  const cautions = (query: string) => buildDiagnosticReply({ query, chunks: [fuse], coordination: route, scope: {} })
    .suggestions.map(s => s.text).join('\n');
  assert.doesNotMatch(cautions('车后面有怪声'), /保险丝/);
  assert.match(cautions('车后面有怪声'), /禁止靠近转动部件/);
  assert.match(cautions('仪表灯不亮'), /禁止用导线代替保险丝/);
  assert.match(cautions('查阅 TEST-001'), /禁止用导线代替保险丝/);
});

test('component evidence retains a real prohibition without acquiring diagnostic or parameter authority', () => {
  const component = { ...manual, retrieval: { tier: 'component' as const, basis: ['匹配部件'], referenceOnly: true } };
  const reply = plan([component]);
  assert.equal(reply.supportLevel, 'reference_only');
  assert.equal(reply.causes.length, 0);
  assert.ok(reply.suggestions.some(suggestion => suggestion.text.includes('不要短接')));
  assert.equal(hasReliableManualEvidence([component]), false);
});

test('no-hit and unverified inputs do not invent causes; follow-ups stay brief and avoid known identity', () => {
  const reply = plan();
  assert.equal(reply.supportLevel, 'none');
  assert.deepEqual(reply.causes, []);
  assert.ok(reply.questions.length >= 1 && reply.questions.length <= 2);
  assert.ok(reply.questions.every(question => !/品牌|完整型号|照片/.test(question.text)));
  assert.match(reply.sourceNote, /没有/);
  assert.ok(reply.suggestions.every(suggestion => !/拆检|试车/.test(suggestion.text) || /不必/.test(suggestion.text)));
});

test('completed observations are not automatically reissued as a next check', () => {
  const reply = plan([manual], '已观察合成灯光状态，结果正常。');
  assert.ok(reply.suggestions.every(suggestion => suggestion.text !== '观察合成灯光状态'));
});

test('safety and identity branches preserve boundaries, natural wording and at most two questions', () => {
  const safe = buildDiagnosticReply({ query: '热车水箱温度过高', chunks: [manual], scope: {}, coordination: { ...route, route: 'safe', reason: 'high_risk_restricted' } });
  assert.match(safe.understanding, /停机/);
  assert.deepEqual(safe.causes, []);
  assert.ok(safe.questions.length <= 2);
  const clarify = buildDiagnosticReply({ query: '型号冲突', chunks: [manual], scope: {}, coordination: { ...route, route: 'clarify', reason: 'identity_conflict' } });
  assert.deepEqual(clarify.causes, []);
  assert.match(clarify.questions[0].text, /确认/);
});


test('symptom-only understanding and reported normal checks do not repeat contradicted starting causes', () => {
  const chunk = { ...manual, text: '- 可能原因：电瓶电量不足；合成接头松动\n- 诊断步骤：记录报警原文' };
  const reply = buildDiagnosticReply({ query: '东方红 LF1504 起动困难 东方红 LF1504', symptomQuery: '起动困难',
    scope: { brand: '东方红', model: 'LF1504' }, chunks: [chunk], coordination: route,
    progress: '电瓶已检查正常；起动机不转；没有报警或故障码' });
  assert.equal((reply.understanding.match(/LF1504/g) || []).length, 1);
  assert.ok(reply.causes.every(cause => !/电瓶/.test(cause.text)));
  assert.ok(reply.questions.every(question => !/是起动机不转|有没有已看到的报警/.test(question.text)));
  assert.match(reply.questions[0].text, /工况/);
});

test('safe component fact format exposes only the prohibition and never the following cap release step', () => {
  const reply = plan([{ ...manual, entryType: '安全操作',
    text: '- 事实概述：禁止直接拿下散热器盖；须先旋转散热器盖释放压力，再完全拧下。',
    retrieval: { tier: 'component', basis: ['适用本机部件'], referenceOnly: true } }]);
  assert.ok(reply.suggestions.some(item => item.text.includes('禁止直接拿下散热器盖')));
  assert.ok(reply.suggestions.every(item => !/须先旋转/.test(item.text)));
});


test('named machines may use explicitly labelled general principles without acquiring repair authority', () => {
  const reply = plan([{ ...manual, entryId: 'TK-0001', sourceId: undefined, indexedReference: undefined,
    entryType: '通识学习', diagnosticEvidence: false, status: '未逐条核验',
    text: '持续重载增加冷却系统的热负荷，但这不能单独确定本机故障。',
    retrieval: { tier: 'general', basis: ['通用原理'], referenceOnly: true } }]);
  assert.equal(reply.supportLevel, 'general');
  assert.equal(reply.causes.length, 0);
  assert.deepEqual(reply.background?.[0].evidenceIds, ['TK-0001']);
  assert.match(renderDiagnosticReply(reply), /非本机结论/);
});

test('general sources with identical review status are grouped without losing IDs or different statuses', () => {
  const general = { ...manual, sourceId: undefined, indexedReference: undefined, entryType: '通识学习',
    diagnosticEvidence: false as const, retrieval: { tier: 'general' as const, basis: ['通用原理'], referenceOnly: true } };
  const reply = plan([
    { ...general, entryId: 'TK-A', status: '未逐条核验' },
    { ...general, entryId: 'TK-B', status: '未逐条核验' },
    { ...general, entryId: 'TK-C', status: '另有核验限制' },
  ]);
  assert.match(reply.sourceNote, /TK-A、TK-B（未逐条核验）/);
  assert.match(reply.sourceNote, /TK-C（另有核验限制）/);
  assert.equal((reply.sourceNote.match(/未逐条核验/g) || []).length, 1);
  assert.match(reply.sourceNote, /通识（无手册页码）/);
  assert.match(reply.sourceNote, /不能作为本机参数或维修操作依据/);
});

test('verified handbook lookups cite the first matching topic and preserve scope and fault routing', () => {
  const point = '光域上边界应低于灯中心高度标线。';
  const chunk: KnowledgeChunk = { ...manual, entryType: '操作/维护知识', heading: 'TEST-001｜前大灯近光高度',
    locator: '印刷110-4', sourceTitle: '合成测试手册', text: '- 手册要点：' + point };
  const input = { query: '怎么检查前大灯高度？', chunks: [chunk, manual], scope: { model: 'M' }, coordination: route };
  const answer = buildDiagnosticReply(input);
  assert.equal(answer.understanding, point);
  assert.match(answer.sourceNote, /合成测试机型.*合成测试手册.*110-4.*TEST-001/);
  assert.deepEqual(answer.suggestions, []);
  for (const query of ['前大灯不亮怎么修？', '如何拆装变速箱？']) {
    assert.notEqual(buildDiagnosticReply({ ...input, query }).understanding, point);
  }
  assert.notEqual(buildDiagnosticReply({ ...input, chunks: [{ ...chunk, applicability: 'pending' }] }).understanding, point);
  assert.notEqual(buildDiagnosticReply({ ...input, coordination: { ...route, route: 'safe' } }).understanding, point);
});

test('a reviewed blank cell or discrepancy can cite its named manual as a documentary boundary', () => {
  const point = '原表以横线标记，未给该规格的扭矩。';
  const topic = 'M12＋4.8＋普通六角头＋扭矩';
  const chunk: KnowledgeChunk = { ...manual, entryType: '资料核验', heading: 'TEST-001｜扭矩表核验',
    locator: 'PDF物理第133页，印刷第400-7页', version: 'OMTR111966 I0',
    text: `- 图表边界：${topic}｜${point}` };
  const scope = { brand: '约翰迪尔', model: '3025E' };
  const query = '澳大利亚版随车手册 OMTR111966 中，M12 4.8 普通六角头螺栓扭矩是多少？';
  const input = { query, chunks: [chunk], scope, coordination: route };
  const reply = buildDiagnosticReply(input);
  assert.equal(reply.supportLevel, 'reference_only');
  assert.ok(reply.understanding.includes(point));
  assert.match(reply.sourceNote, /133页.*400-7页.*TEST-001/);
  const printQuery = query.replace('是多少？', '原表是怎么印的？');
  assert.ok(buildDiagnosticReply({ ...input, query: printQuery }).understanding.includes(point));
  assert.ok(!buildDiagnosticReply({ ...input, query: printQuery.replace('M12', 'M20') }).understanding.includes(point));
  assert.deepEqual(reply.causes, []);
  for (const [question, candidate] of [
    [query.replace('OMTR111966', 'OMTR111965'), chunk],
    [query.replace('M12', 'M20'), chunk],
    [query + ' 另有 DTC M12 4.8 报警。', chunk],
    [query, { ...chunk, applicability: 'pending' }],
    [query, { ...chunk, status: '待核验' }],
    [query, { ...chunk, text: `- 图表查值：${topic}｜99 N·m` }],
  ] as const) {
    const candidateReply = buildDiagnosticReply({ ...input, query: question, chunks: [candidate] });
    assert.doesNotMatch(candidateReply.understanding, /原表以横线标记|99 N·m/);
  }
});

test('front axle maintenance intervals stay scoped to a read-only question and the fitted axle', () => {
  const value = 'DANA 主销正常间隔 50 小时，ZF 一拖为 200 小时。';
  const chunk = { ...manual, entryType: '操作/维护知识', heading: 'TEST-001｜前桥转向主销的加脂间隔',
    locator: '95-2', text: '- 主销润滑周期：' + value + '\n- 手册要点：维修人员核对铭牌与实装件。' };
  const input = { scope: { model: 'M1' }, chunks: [chunk], coordination: { ...route, route: 'safe' as const } };
  const ask = (query: string) => buildDiagnosticReply({ ...input, query });
  assert.ok(ask('前桥转向主销的加脂间隔，DANA 和 ZF 一拖有什么区别？').understanding.includes(value));
  assert.ok(!ask('前桥转向主销的加脂间隔，转向突然失灵还能继续开吗？').understanding.includes(value));
  const pending = buildDiagnosticReply({ ...input, query: '转向主销的加脂间隔是多少小时？',
    chunks: [{ ...chunk, applicability: 'pending' }] });
  assert.ok(!pending.understanding.includes(value));
  const wrongAxle = buildDiagnosticReply({ ...input, query: 'ZF一拖前桥壳体和轮毂换油后为什么要等半小时复查？',
    chunks: [{ ...chunk, text: '- 前桥换油复查时间：DANA 等 30 分钟。' }] });
  assert.ok(!wrongAxle.understanding.includes('30 分钟'));
});

test('a verified matching index can return a manual number and its cited page', () => {
  const documentary: KnowledgeChunk = {
    ...manual, entryType: '资料索引', version: 'OMR50675 H1', scopeBoundary: '约翰迪尔 2030 本册',
    sourceTitle: 'John Deere 2030 Tractor Operator’s Manual', locator: 'PDF物理第81页',
    text: '- 图表查值：技术维修手册、维修手册＋订购号、编号、什么｜原厂订购表列 TM-1051B。',
  };
  const run = (query: string, modelMatch: 'exact' | 'conflict' = 'exact') => buildDiagnosticReply({
    query, chunks: [documentary], scope: { brand: '约翰迪尔', model: '2030' },
    coordination: { ...route, candidates: [{
      entryId: 'TEST-001', modelMatch, excluded: modelMatch === 'conflict',
      relevance: { score: null, method: 'unavailable', calibrated: false, level: 'high' },
      coverage: {}, coverageSufficient: false, referenceVerification: 'verified', verificationBasis: 'document-review',
      sourceIndexed: true, riskLevel: 'low', directEligible: false,
    }] },
  });
  const result = run('约翰迪尔 2030 原册技术维修手册的订购号是什么？');
  assert.match(result.understanding, /TM-1051B/);
  const ruleQuery = '约翰迪尔 2030 原册技术维修手册的订购号有何规定？';
  assert.match(run(ruleQuery).understanding, /TM-1051B/);
  assert.doesNotMatch(run(ruleQuery, 'conflict').understanding, /TM-1051B/);
  assert.match(result.sourceNote, /PDF物理第81页.*TEST-001/);
  assert.equal(result.supportLevel, 'reference_only');
  assert.doesNotMatch(run('约翰迪尔 2030 OML31484 维修手册的订购号是什么？').understanding, /TM-1051B/);
  assert.doesNotMatch(run('约翰迪尔 2030 原册维修手册的订购号是什么？', 'conflict').understanding, /TM-1051B/);
});

test('同一条目保留第四项原因、全部禁止事项、数值边界和单次出处', () => {
  const record = { ...manual, text: [
    '- 可能原因：线束连接松动；保险损坏；插头受潮；指示灯损坏；线束连接松动',
    '- 安全禁令：禁止拆开电器；切勿带电操作；不要触碰端子；不得靠近旋转部件',
    '- 检查步骤：记录表头 < 5 V 或 > 7 V 的已有提示',
  ].join('\n') };
  const result = plan([record]);
  assert.deepEqual(result.causes.map(c => c.text), ['线束连接松动', '保险损坏', '插头受潮', '指示灯损坏']);
  assert.equal(result.suggestions.length, 5);
  const text = renderDiagnosticReply(result);
  assert.match(text, /不得靠近旋转部件/);
  assert.match(text, /< 5 V 或 > 7 V/);
  assert.equal(text.split('TEST-001').length - 1, 1);
  assert.doesNotMatch(text, /你描述的是|目前还不能只凭/);
});

test('只查蓝烟故障表时，仅保留同色通识与出处，追问版次，不把通识写成本机结论', () => {
  const background = (entryId: string, text: string): KnowledgeChunk => ({
    ...manual, entryId, text, sourceId: undefined, indexedReference: undefined, entryType: '通识学习',
    diagnosticEvidence: false, retrieval: { tier: 'general', basis: ['通用原理'], referenceOnly: true },
  });
  const input = { query: '我想看看手册里对发动机冒蓝烟怎么说。', scope: { brand: '约翰迪尔', model: '5E-1004' }, coordination: route };
  const black = background('OTHER-TEST', '黑烟可能与进气限制或负荷过大有关。');
  const blue = background('TK-1164', '蓝烟通常与润滑油进入燃烧室并部分燃烧有关，也可能来自未完全燃烧的燃油。');
  const reply = buildDiagnosticReply({ ...input, chunks: [black, blue] });
  assert.equal(reply.supportLevel, 'general');
  assert.deepEqual(reply.background?.map(x => x.evidenceIds), [['TK-1164']]);
  assert.match(reply.background![0].text, /蓝烟.*不能确定本机故障/);
  assert.match(reply.questions[0].text, /编号和版次/);
  assert.deepEqual(reply.causes, []);
  assert.deepEqual(reply.suggestions, []);
  const missing = buildDiagnosticReply({ ...input, chunks: [black] });
  assert.equal(missing.supportLevel, 'none');
  assert.doesNotMatch(JSON.stringify(missing), /黑烟|OTHER-TEST/);
});

test('现场单条预防提示直接呈现，仍保留专业限制和追问，不合并带引用或多步操作', () => {
  const step = { text: '禁止靠近转动部位。', kind: 'professional' as const, evidenceIds: [], priority: 0 };
  const reply: DiagnosticReply = {
    understanding: '先安全停机。', supportLevel: 'none', questions: [{ text: '当时有报警吗？' }],
    causes: [], suggestions: [step], sourceNote: '现场安全提示。',
  };
  assert.equal(singlePrecaution(reply), step.text);
  assert.equal(renderDiagnosticReply(reply), '先安全停机。\n\n禁止靠近转动部位。\n\n当时有报警吗？\n\n现场安全提示。');
  const cited = { ...step, evidenceIds: ['KB-TEST-011'] };
  assert.match(renderDiagnosticReply({ ...reply, suggestions: [cited] }), /禁止靠近转动部位。.*KB-TEST-011/);
  for (const variant of [{ suggestions: [step, step] }, { suggestions: [cited] },
    { suggestions: [{ ...step, priority: 1 }] }, { aiSupplement: '需复核' }, { supportLevel: 'reference_only' as const }]) {
    assert.equal(singlePrecaution({ ...reply, ...variant }), undefined);
  }
});

test('故障表安全提示置顶，单页引用去重，保留每条证据、适用条件和原文', () => {
  const warning = '制动异常会影响安全停车。' + SAFE_STOP;
  const finding = '手册中“制动力不足”的可能原因，需由维修人员现场核实。\n适用条件为原始配置，不含改款。';
  const step = { text: SAFE_SERVICE, kind: 'professional' as const, evidenceIds: [], priority: 1 };
  const reply: DiagnosticReply = {
    understanding: warning + '\n\n' + finding, supportLevel: 'reference_only', questions: [], causes: [],
    suggestions: [step], sourceNote: '测试印次 · PDF物理第64页',
    background: [{ text: '原因甲', evidenceIds: ['TF1000-TEST-001'] }, { text: '原因乙', evidenceIds: ['TF1000-TEST-002'] }],
  };
  const original = JSON.stringify(reply);
  assert.deepEqual(safetyOpening(reply), { warning, advice: SAFE_SERVICE, finding });
  const compact = renderDiagnosticReply(reply);
  assert.equal(compact, warning + '\n' + SAFE_SERVICE + '\n\n' + finding + '\n\n- 原因甲\n- 原因乙\n\n' + reply.sourceNote);
  for (const variant of [{ answerStyle: 'evidence' as const }, { sourceNote: '' }, { sourceNote: '测试印次' },
    { sourceNote: reply.sourceNote + ' · PDF物理第65页' }, { supportLevel: 'general' as const },
    { background: [reply.background![0], { text: '另一册', evidenceIds: ['TF1000-DIFF-002'] }] }]) {
    assert.match(renderDiagnosticReply({ ...reply, ...variant }), /TF1000-TEST-001/);
  }
  for (const suggestions of [[], [step, step], [{ ...step, priority: 0 }], [{ ...step, text: SAFE_SERVICE + '另有提醒' }],
    [{ ...step, evidenceIds: ['TEST-01'] }]]) {
    assert.equal(safetyOpening({ ...reply, suggestions }), undefined);
  }
  for (const text of [warning, warning + '\n ', '前文\n' + reply.understanding, finding]) {
    assert.equal(safetyOpening(reply, text), undefined);
  }
  assert.equal(JSON.stringify(reply), original);
});
