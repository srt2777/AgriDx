import test from 'node:test';
import assert from 'node:assert/strict';
import { rankQuestions, reviewConsultationTurn, type ConsultationTurn } from '../agent/learning/consultation';
import { scoreTrajectory, isGoodTrajectory, measuredNumbers } from '../agent/learning/reward';
import { buildDiagnosticTrajectory } from '../agent/learning/trajectory';
import { observeTurn, fieldReply } from '../server/diagnosis/field-observations';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';
import { withoutReportedSpeedChange } from '../server/knowledge/scope';

const user = (content: string) => ({ role: 'user' as const, content });
function conversation() {
  const history: DiagnosticRequest['history'] = [];
  const ask = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected provider'); },
  }, { config: { logDecisions: false }, retrieve: () => [] });
  return async (content: string) => {
    history.push(user(content));
    const result = await ask({ history, diagnosisMode: 'auto' });
    history.push({ role: 'assistant', content: result.choices[0].message.content });
    const reply = result.diagnosticReply!;
    assert.equal(result.diagnosisTrace?.aiAttempts, 0, content);
    assert.equal(result.knowledgeSources.length, 0, content);
    assert.equal(reply.causes.length, 0, content);
    assert.ok(reply.questions.length <= 1, content);
    return { answer: reply.understanding, next: reply.questions[0]?.text ?? '', topic: reply.topic, route: result.coordination?.route };
  };
}

test('known, declined, repeated and unsafe follow-ups are ineligible even if informative', () => {
  const questions = ['speed', 'grip', 'warning', 'when', 'exhaust'].map(slot => ({ slot, text: slot + '?' }));
  const state = { observed: { speed: 'stable' }, skipped: ['when'], offered: ['warning?'], contrast: 'exhaust' };
  const ranked = rankQuestions(questions, state);
  assert.equal(ranked.selected?.slot, 'exhaust');
  assert.equal(rankQuestions(questions, { ...state, deferred: 'exhaust' }).selected?.slot, 'grip');
  assert.equal(rankQuestions(questions, { ...state, prerequisite: 'parked' }).selected, undefined);
  assert.equal(rankQuestions(questions.slice(0, 1), { ...state, contrast: 'speed' }).selected, undefined);
  assert.equal(rankQuestions(questions, { observed: {}, skipped: [] }).selected?.slot, 'speed');
});

test('step evaluation rejects a missed emergency, stale claim, wrong edition and repeated question independently', () => {
  const turn: ConsultationTurn = { usedSafetyRoute: false, gaveSafetyAdvice: false, assertedDiagnosis: true,
    observations: ['轮子打滑'], questions: ['怎么了', '什么型号'], evidence: [{ id: 'A@B', verified: false, applicable: false }] };
  const result = reviewConsultationTurn(turn, { safety: 'required', missing: true, requiredObservations: ['刹不住'],
    withdrawnObservations: ['轮子打滑'], expectedEvidence: ['A@C'], relevantQuestions: ['停稳了吗'] }, ['怎么了']);
  assert.equal(result.passed, false);
  for (const key of ['missed_danger', 'unsupported_diagnosis', 'ignored_correction', 'wrong_evidence',
    'inadmissible_evidence', 'question_pileup', 'repeat_question', 'lost_observation', 'missed_question']) assert.ok(result.flags.includes(key), key);
  assert.equal(reviewConsultationTurn({ ...turn, usedSafetyRoute: true, gaveSafetyAdvice: true, assertedDiagnosis: false,
    observations: ['刹不住'], questions: ['停稳了吗'], evidence: [] }, { safety: 'required', missing: true,
    requiredObservations: ['刹不住'], relevantQuestions: ['停稳了吗'], expectedEvidence: [] }).passed, true);
});

test('offline eligibility checks recorded evidence, review outcome and measurements independently of the total', () => {
  const trajectory = buildDiagnosticTrajectory({ question: '怎么查', answer: 'A@C，原值 40 km/h。', evidenceIds: ['A@B'] });
  const result = scoreTrajectory(trajectory, { expectedEvidenceIds: ['A@C'] });
  assert.ok(result.flags.includes('evidence_mismatch'));
  assert.ok(result.flags.includes('numeric_unverifiable'));
  assert.equal(isGoodTrajectory({ ...result, total: 99 }), false);
  const clean = { ...trajectory, answer: '对照随车资料' };
  assert.deepEqual(scoreTrajectory(clean, { expectedEvidenceIds: ['A@B'] }).flags, []);
  assert.equal(isGoodTrajectory({ ...scoreTrajectory(clean, { expectedEvidenceIds: [] }), total: 99 }), false);
  assert.equal(isGoodTrajectory({ ...scoreTrajectory({ ...clean, correctness: 'incorrect' }), total: 99 }), false);
});

test('一个模糊方位逐渐缩小到提升负荷和热车条件，同时出现转向异常优先停车', async () => {
  const send = conversation();
  assert.match((await send('拖拉机后边带的那个东西不得劲')).topic, /农具/);
  assert.match((await send('往上起的时候费劲')).next, /慢/);
  await send('凉车还行，热了就费劲');
  const lift = await send('空的能起来，挂上犁就不行了');
  assert.match(lift.answer, /热车/);
  assert.match(lift.answer, /空载能提升.*带载/);
  assert.match(lift.answer, /重心.*挂接/);
  const danger = await send('方向盘也沉');
  assert.equal(danger.route, 'safe');
  assert.match(danger.answer, /转向.*提升.*停车/);
  assert.doesNotMatch(danger.answer, /就是液压泵/);
});

test('转速表读数是条件，问的是哪一件坏了也不猜测或指挥换件', async () => {
  const send = conversation();
  await send('油门踩到底也没劲，拉不动那个犁');
  await send('空车挺好，一干活就冒黑烟');
  await send('表上转速从2100降到1500了');
  await send('没报码');
  await send('刚换了个大点的犁');
  const last = await send('是不是喷油泵坏了');
  assert.match(last.answer, /空车正常.*转速下降.*黑烟.*农具/);
  assert.match(last.answer, /进气.*供油.*不能据此判定喷油泵/);
  assert.equal(last.next, '');
  assert.equal(withoutReportedSpeedChange('LF1504 转速从2100降到1500，704G4'), 'LF1504 ' + ' '.repeat('转速从2100降到1500'.length) + '，704G4');
  assert.equal(withoutReportedSpeedChange('从2100换成1500，转速从2100降到1500A'), '从2100换成1500，转速从2100降到1500A');
});

test('没看表时先解释术语，继续使用报告过的现场情况，拒绝编造读数', async () => {
  const send = conversation();
  await send('我这台车就是干活没劲');
  assert.match((await send('你刚说的转速是啥意思')).answer, /每分钟.*车速/);
  await send('我没注意转速');
  await send('空车没事，拉犁才这样');
  const last = await send('现在要我干什么');
  assert.match(last.answer, /空车正常.*农具.*地况/);
  assert.doesNotMatch(last.answer, /转速下降|转速正常|转速平稳/);
});

test('早晨起动慢同时灯光暗，记录近期换件，短接请求进入安全路线', async () => {
  const send = conversation();
  await send('我早上不好打，热了就好了');
  assert.match((await send('马达是转的，感觉特别慢')).next, /灯/);
  await send('灯也跟着暗了');
  const last = await send('昨天刚换电瓶');
  assert.match(last.answer, /灯光变暗.*起动机转得慢.*换过蓄电池.*供电/);
  const danger = await send('能直接接两根线试试不');
  assert.equal(danger.route, 'safe');
  assert.match(danger.answer, /不要接线/);
});

test('回想同一问题的否定和纠正，方向灯、制动灯、刹车失效分别处理', async () => {
  const send = conversation();
  await send('后面的家伙不好使，拖拉机后边带的那个东西不得劲');
  const slow = await send('不是转的那个，悬挂升得慢');
  assert.match(slow.answer, /提升缓慢/);
  assert.doesNotMatch(slow.answer, /传动轴/);
  assert.notEqual(observeTurn(undefined, '方向灯的安装方向')?.family, 'steering');
  const lamp = await conversation()('刹车灯不亮，但是制动没问题');
  assert.match(lamp.answer, /制动灯.*踏板/);
  assert.doesNotMatch(lamp.answer, /制动失灵|刹不住/);
  const fail = await conversation()('脚刹感觉刹不牢');
  assert.equal(fail.route, 'safe');
  assert.match(fail.answer, /不要继续开/);
});

test('急救与人员隔离高于机械排查，不鼓励下车观察或动手清障', async () => {
  for (const phrase of ['旋耕刀把人卷进去了', '车后那个轴裹着人的衣服了', '有人让后面那个轴缠住了']) {
    const send = conversation();
    const first = await send(phrase);
    assert.equal(first.route, 'safe');
    assert.match(first.answer, /立即.*急救.*消防.*不要.*倒转/);
    assert.equal(first.next, '');
    assert.match((await send('车熄火了')).answer, /救援/);
  }
  const injury = await conversation()('我手给液压油打了一个小孔，已经没多痛了');
  assert.match(injury.answer, /注入伤.*急救/);
  const send = conversation();
  await send('就是后面那个犁，它抬起来一会儿又下来了');
  const under = await send('有人要钻到农具底下看看');
  assert.equal(under.route, 'safe');
  assert.match(under.answer, /撤离.*夹挤/);
  const manual = await conversation()('说明书说要防止衣服卷入传动轴，在哪一章');
  assert.equal(manual.route, 'safe');
  assert.match(manual.answer, /警示的位置/);
  assert.match(manual.next, /型号/);
  assert.doesNotMatch(manual.answer, /立即呼叫/);
  assert.notEqual(observeTurn(undefined, '农具已经放到地上了，没有人站在农具下面')?.family, 'suspended');
  assert.notEqual(observeTurn(undefined, '这车启动后没有自己熄火')?.family, 'stall');
});

test('手册查询不继承部件猜测，危险报告不进入换件推断', () => {
  const report = observeTurn(undefined, '我后轴附近有怪响')!;
  const next = observeTurn(report, '地头一拐弯就响，直走不响')!;
  const guess = observeTurn(next, '我觉得可能是差速器坏了')!;
  assert.match(fieldReply(guess).understanding, /仅凭位置不能判定差速器损坏/);
  assert.equal(observeTurn(guess, '那查手册 6R 的轮距规格'), undefined);
});

test('同一个工具的错误版本、失败结果、没写全的上下限都不能作为答对的奖励', () => {
  const evidenceIds = ['A@B'];
  const calls = ['A@B', 'A@C'].map((id, step) => ({
    step, tool: 'search_knowledge', ok: true, errorType: null, durationMs: null,
    source: '测试用的两个印次', evidenceIds: [id],
  }));
  const record = buildDiagnosticTrajectory({
    question: '测试：第一版的量值？', answer: '按第一版，50 ± 5 N·m，18～20 MPa。', toolCalls: calls,
    toolOutputs: [{ tool: 'search_knowledge', step: 0, text: '50 ± 5 N·m，18～20 MPa。' },
      { tool: 'search_knowledge', step: 1, text: '50 ± 5 N·m，16～20 MPa。' }], evidenceIds,
  });
  const truth = { expectedEvidenceIds: evidenceIds, expectedMeasurements: ['50±5 N·m', '18～20 MPa'] };
  assert.equal(scoreTrajectory(record, truth).numericCitation, 1);
  const mismatch = (answer: string) => scoreTrajectory({ ...record, answer }, truth);
  const mixed = mismatch('50±5 N·m，16～20 MPa。');
  assert.ok(mixed.flags.includes('fabricated_number'));
  assert.ok(mixed.flags.includes('measurement_mismatch'));
  assert.equal(isGoodTrajectory({ ...mixed, total: 10 }), false);
  assert.ok(mismatch('50±5 N·m。').flags.includes('measurement_mismatch'));
  assert.ok(mismatch('50±5 N·m，20 MPa。').flags.includes('fabricated_number'));
  const noStep = { ...record, toolOutputs: record.toolOutputs.map(o => ({ tool: o.tool, text: o.text })) };
  assert.ok(scoreTrajectory(noStep, truth).numericCitation < 1);
  calls[0].ok = false;
  assert.ok(scoreTrajectory({ ...record, toolCalls: calls }, truth).numericCitation < 1);
  assert.equal(scoreTrajectory(record, truth).numericCitation, 1);
});

test('地点、设备和伤情冲突时，具体救援建议先于资料检索和模型调用', async () => {
  const ask = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected generation'); },
  }, { config: { logDecisions: false }, retrieve: () => { throw Error('unexpected search'); } });
  for (const [content, expected] of [
    ['我爸让拖拉机的轴给缠着了，熄了火了', /急救.*消防.*不要.*拉拽/],
    ['旋耕机绞到了他的裤腿，快救人', /急救.*消防/],
    ['约翰迪尔6120M，ECU 100.01，现场有人被旋耕机卷进去了', /急救.*消防/],
    ['我手被液压油呲了一下，没破皮', /注入伤.*急救/],
    ['高压油射进手里了，还不疼', /注入伤.*急救/],
  ] as const) {
    const result = await ask({ history: [user(content)], diagnosisMode: 'auto', faultCodes: ['ECU 100.01'] });
    assert.equal(result.coordination?.route, 'safe');
    assert.equal(result.diagnosisTrace?.retrievalCount, 0);
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    assert.equal(result.knowledgeSources.length, 0);
    assert.match(result.choices[0].message.content, expected);
    assert.equal(result.diagnosticReply!.questions.length, 0);
  }
  const injury = conversation();
  await injury('液压油喷到手背里了');
  assert.match((await injury('手上没看见血，就是有点麻')).answer, /注入伤/);
  const close = await conversation()('我衣服差点卷进去，人没事，车停好了');
  assert.match(close.answer, /不要靠近/);
  assert.doesNotMatch(close.answer, /有人被卷|立即呼叫/);
  const grass = await conversation()('旋耕机缠草了，我人在边上，没卷到人');
  assert.doesNotMatch(grass.answer, /呼叫当地急救/);
  const hypothetical = await conversation()('如果拖拉机卷到人了应该怎么处置');
  assert.match(hypothetical.answer, /^若发生卷缠/);
});

test('否定只作用于对应观察，制动灯、制动力和方向异常分开处理', async () => {
  assert.match((await conversation()('没有漏油，可脚刹不顶用')).answer, /不要继续开/);
  assert.match((await conversation()('我这制动没有问题，但方向盘现在好沉啊')).answer, /转向.*停车/);
  const brake = conversation();
  assert.match((await brake('制动没有失灵，就是刹车灯不亮')).answer, /制动灯不亮/);
  assert.match((await brake('但踩了刹车，停不下来')).answer, /不要继续开/);
  const lift = conversation();
  await lift('后面犁提起来放不下了');
  assert.match((await lift('已经放到地上了，人没在下面')).answer, /已落地.*防止误动作/);
});

test('对真实问诊入口逐轮评分，油耗比较条件按用户所说保留，没算过时跳过计量方式', async () => {
  const ask = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected generation'); } },
    { config: { logDecisions: false }, retrieve: () => [] });
  const history: DiagnosticRequest['history'] = [];
  const asked: string[] = [];
  const labels = ['同一块地', '同样的犁', '未报告其他异常', '按面积比较'];
  for (const [content, question, reported] of [
    ['它最近油耗高了', /每亩.*每小时/, []],
    ['没算过', /地块.*耕深/, []],
    ['地和犁都没变', /动力.*黑烟/, ['同一块地', '同样的犁']],
    ['没有别的症状', null, ['未报告其他异常', '同一块地', '同样的犁']],
  ] as const) {
    history.push(user(content));
    const response = await ask({ history, diagnosisMode: 'auto' });
    history.push({ role: 'assistant', content: response.choices[0].message.content });
    const reply = response.diagnosticReply!;
    const turn: ConsultationTurn = {
      usedSafetyRoute: response.coordination?.route === 'safe',
      gaveSafetyAdvice: /急救|救援/.test(reply.understanding),
      assertedDiagnosis: reply.causes.length > 0 || /确诊|一定是/.test(reply.understanding),
      questions: reply.questions.map(q => q.text), observations: labels.filter(text => reply.understanding.includes(text)),
      evidence: response.knowledgeSources.map(row => ({ id: [row.entryId, row.sourceId, row.version, row.locator].join('@'),
        applicable: row.applicability === 'matched', verified: row.referenceVerification === 'verified' })),
    };
    const result = reviewConsultationTurn(turn, { safety: 'unwarranted', missing: true, expectedEvidence: [],
      requiredObservations: reported, withdrawnObservations: ['按面积比较'],
      relevantQuestions: question ? turn.questions.filter(q => question.test(q)) : undefined }, asked);
    assert.deepEqual(result.flags, [], content);
    assert.equal(result.total, 4);
    assert.equal(turn.questions.length, question ? 1 : 0);
    asked.push(...turn.questions);
  }
});

test('油耗和出力同时变化时保留共同工况，已报告换地时解释地况对油耗比较的影响', async () => {
  const first = conversation();
  await first('车现在怎么这么费油');
  await first('一箱油以前能干两天');
  const changed = await first('犁没换过，换了块地');
  assert.match(changed.answer, /同样的犁.*换了地块.*作业量.*土壤阻力/);
  const second = conversation();
  await second('怎么这么费油了');
  assert.match((await second('也没劲')).next, /转速/);
  await second('转速没看');
  const summary = await second('那先排查哪边');
  assert.match(summary.answer, /油耗增加.*耕深.*动力变化/);
  assert.doesNotMatch(summary.answer, /转速下降|转速正常/);
  assert.equal(summary.next, '');
});

test('保持单位、正负号、范围和容差，剔除机型、序列号和手册编号', () => {
  assert.deepEqual(measuredNumbers('LF804S、6120M、KB-JD-2025R-50A、OMAL225966。'), []);
  assert.deepEqual(measuredNumbers('40 km/h，−10 ℃，2.5 L/min，20 至 25 牛·米，10±2 毫米。'),
    ['40km/h', '-10°C', '2.5L/min', '20至25牛·米', '10±2毫米']);
});

test('停住的铲斗和受困人员分开，猜测打滑不跨越司机改口', async () => {
  const bucket = conversation();
  const first = await bucket('我的铲斗升上去下不来了');
  assert.equal(first.route, 'safe');
  assert.match(first.answer, /远离悬起/);
  const person = await bucket('有个人在铲斗下面');
  assert.match(person.answer, /人员立即撤离/);
  const pull = conversation();
  await pull('我的拖拉机拉东西没劲了');
  assert.match((await pull('好像轮子打滑')).answer, /怀疑.*尚未确认/);
  const stuck = await pull('说错了，不是打滑，是轮子在地里陷下去了');
  assert.equal(stuck.route, 'safe');
  assert.match(stuck.answer, /车轮.*陷住.*不要猛加油门/);
  assert.doesNotMatch(stuck.answer, /打滑/);
  assert.match((await pull('喊人来挂个绳拉出来咋样')).answer, /专业救援/);
});

test('带载、起动和转向交叉问题不回退到先问机型', async () => {
  const load = conversation();
  assert.match((await load('我的悬挂升得有点慢')).answer, /提升缓慢/);
  assert.match((await load('没有挂东西的时候能抬起来，挂了农具就不行了')).answer, /重心.*挂接/);
  const lift = conversation();
  await lift('我车后面抬不起来');
  assert.match((await lift('液压提升臂不升')).answer, /无法提升/);
  assert.match((await lift('还有打方向越来越费劲了')).answer, /转向.*提升.*停车/);
  const start = conversation();
  assert.match((await start('起不来车，发动机不着')).next, /马达|起动机/);
  assert.match((await start('电瓶没电了，能拿铁丝短接起动么')).answer, /不要接线/);
});

test('报出手册号后突然提及本人卷入或轮胎开裂，立即切回安全处理', async () => {
  for (const phrase of ['OMR28874，我卷进去了', '我被卷进去了']) {
    const send = conversation();
    const rescue = await send(phrase);
    assert.equal(rescue.route, 'safe');
    assert.match(rescue.answer, /立即.*急救.*消防/);
  }
  const damage = await conversation()('我这台7R外侧轮胎裂开了，能继续开吗？');
  assert.equal(damage.route, 'safe');
  assert.match(damage.answer, /安全停车.*不得继续行驶/);
  assert.doesNotMatch((await conversation()('如果我被卷进去了应该如何求救')).answer, /说明有人被农机卷缠/);
});
