import assert from 'node:assert/strict';
import test from 'node:test';
import { observeTurn, fieldReply } from '../server/diagnosis/field-observations';
import { publicationTurn } from '../server/diagnosis/publication-reply';
import { createDiagnosticService } from '../server/diagnosis/service';
import { symptomRequest } from '../server/diagnosis/symptom-table';
import { exhaustColour, differentExhaustColour, exhaustTableQuestion, hitchObservation, spokenNameplate, spokenTableTopic } from '../server/knowledge/operator-language';
import { parkedSubject } from '../server/diagnosis/parked-reference';
import { asksForStartPage, coldSmokeExplanation, compatibleStart, startPageReply, supportsReportedTopic } from '../server/diagnosis/operator-principles';
import { isBareControllerQuestion, resolveDiagnosticContext } from '../server/knowledge/conversation';

test('冒蓝烟不串到冒黑烟或白烟的故障行，比较和否定不强行指定颜色', () => {
  assert.equal(exhaustColour('发动机冒蓝烟，手册里怎么说？'), '蓝烟');
  assert.equal(exhaustColour('排气的烟是黑的'), '黑烟');
  assert.equal(exhaustColour('white smoke'), '白烟');
  assert.ok(exhaustTableQuestion('我想看看手册里对发动机冒蓝烟怎么说。'));
  assert.ok(exhaustTableQuestion('  拖拉机 发动机冒蓝烟手册怎么说 发动机冒蓝烟手册怎么说'));
  assert.equal(exhaustTableQuestion('我想看看手册里对发动机冒蓝烟且没劲怎么说。'), false);
  assert.equal(exhaustTableQuestion('着火了，说明书里蓝烟怎么办'), false);
  for (const words of ['并非蓝烟', '不是黑烟是白烟', '没有冒蓝烟', '冒蓝灰烟', '黑、白烟', '烟色还没说']) {
    assert.equal(exhaustColour(words), undefined, words);
  }
  assert.equal(differentExhaustColour('蓝烟', '发动机冒黑烟或灰烟'), true);
  assert.equal(differentExhaustColour('白烟', 'white smoke from engine'), false);
  assert.equal(differentExhaustColour('蓝烟', '发动机功率不足'), false);
  assert.equal(differentExhaustColour('黑烟', '发动机冒黑烟或灰烟'), false);
});

const user = (content: string) => ({ role: 'user' as const, content });
const assistant = (content: string) => ({ role: 'assistant' as const, content });
const scope = { machineType: '拖拉机', brand: '约翰迪尔', model: '3045B' };
test('查手册的口语结尾不截走明确的故障，页码和标号查阅仍走原文', () => {
  const t = '我是说马达有声音，空转，它没带动发动机。能看看手册怎么说的吗？';
  assert.equal(publicationTurn([user(t)], scope), undefined);
  assert.equal(symptomRequest(t, scope)?.subject, '起动机能空转却带不动发动机');
  assert.equal(observeTurn(undefined, t)?.observed.crank, '起动机空转，未带动发动机');
  const correction = resolveDiagnosticContext([user('不是起动机不转，是空转带不动发动机，啥原因')], scope);
  assert.equal(correction.fieldReport?.observed.crank, '起动机空转，未带动发动机');
  assert.equal(publicationTurn([user('手册里第 8 页哪些灯亮？')], scope)?.kind, 'passage');
  assert.equal(publicationTurn([user('OMSU47928 图中标号 A 是什么？')], scope)?.kind, 'label');
});

const lift = '手柄往上抬，空着还行，挂上犁就抬不动了';

test('查表时不把“我的拖拉机没什么问题”算进主题，保留后续限定、否定和操作', () => {
  for (const example of ['我的拖拉机没什么问题，就是查查资料，离合器打滑是什么原因',
    '我家车现在没故障，只想看看手册里的离合器打滑有哪些原因', '我想查一下资料，３０４５Ｂ离合器打滑什么原因']) {
    const result = symptomRequest(example, scope);
    assert.equal(result?.subject, '离合器打滑', example);
    assert.equal(result?.explicit, true);
  }
  for (const extra of ['不是离合器打滑', '离合器打滑怎么修', '踩刹车时离合器打滑',
    '3036E离合器打滑', '离合器打滑还漏油', '离合器打滑我继续开行吗']) {
    assert.notEqual(symptomRequest('就是查查资料，' + extra, scope)?.subject, '离合器打滑');
  }
  const spoken = symptomRequest('没挂东西能抬，挂上犁不行，第三项是啥', scope);
  assert.equal(spoken?.ordinal, 3);
  assert.equal(spoken?.subject, '空载能提升带载无力');
  assert.ok(!symptomRequest('第三项是啥', scope));
  assert.ok(!symptomRequest('没挂东西能抬，挂上犁不行，第三项是啥，顺便教我调压', scope));
  assert.equal(symptomRequest('只是查一下资料，离合器打滑故障表第三项', scope)?.ordinal, 3);
  assert.equal(symptomRequest('看看资料，离合器打滑表里第十一项', scope)?.ordinal, 11);
  assert.equal(symptomRequest('看看资料，离合器打滑手册第十项', scope)?.ordinal, 10);
  assert.equal(symptomRequest('只是查一下资料，离合器打滑故障表第3项', scope)?.ordinal, 3);
});

test('口述铭牌只补全用户明确提供的整机身份，不接收配件、猜测或否定', () => {
  assert.equal(spokenNameplate('迪尔的３０４５ｂ。'), '约翰迪尔 3045B');
  for (const text of ['我只用了迪尔的3045B的泵', '不是迪尔的3045B', '像迪尔的3045B', '迪尔的30，45B', '迪尔的3045B，起火了']) {
    assert.equal(spokenNameplate(text), text);
  }
});

test('机主能补充负荷、纠正现象、换机，上一辆车和助手的说法不会变成新车的观察', () => {
  const first = observeTurn(undefined, lift);
  assert.equal(first?.family, 'lift');
  assert.equal(first.observed.load, '空载能提升，挂上农具后提升异常');
  const second = observeTurn(first, '刚才说反了，是带不带都不升');
  assert.equal(second?.observed.motion, '无法提升');
  assert.equal(second.observed.load, undefined);
  const ctx = resolveDiagnosticContext([user(lift), assistant('例如带载无力或起步哆嗦'), user('换个车，是我自己做的小四轮')], scope);
  assert.ok(ctx.switchedMachine);
  assert.equal(ctx.fieldReport?.observed.load, undefined);
  assert.ok(!ctx.query.includes('3045B'));
});

test('覆盖完整描述的同义词只选原表主题，不跨到另一册或编造空载表现', () => {
  for (const text of [lift, '我的这个吧，后头不带东西它能升，套上犁它就提不起来了，啥毛病？',
    '我这台在原地空着可以举，一带旋耕机就举不动，咋回事', '带犁不升，空车能升']) {
    assert.equal(hitchObservation(text), 'loaded', text);
    assert.equal(symptomRequest(text, scope)?.subject, '空载能提升带载无力');
    assert.notEqual(symptomRequest(text, { ...scope, model: '3036E' })?.subject, '空载能提升带载无力');
    assert.equal(observeTurn(undefined, text)?.family, 'lift');
  }
  assert.equal(spokenTableTopic('不是离合器打滑，起步时它一顿一顿直哆嗦，什么情况啊'), '起步时颤抖');
  assert.equal(spokenTableTopic('带不带农具都是一样，根本升不动'), '轻重载都无法提升');
  assert.equal(spokenTableTopic('刚才说反了，是带不带都不升', true), '轻重载都无法提升');
  assert.equal(spokenTableTopic('开着开着就自己跳挡了，咋回事啊'), '自行脱挡');
  for (const text of ['挂上犁就抬不起来', '车头在抖，不是起步抖，是怠速抖',
    '起步哆嗦一会儿就冒烟', '空车能升，带载没啥问题', '空着能升，挂犁就抬不动，能不能把泵压调高',
    '如果空车能升带犁不升', '不是空着能升，挂上犁就抬不动', '带旋耕机刀轴不转', '空车好像能升带犁不升',
    '空车能升带犁不升，刹车也没了', '手搓车空车能升带犁不升', '空车能升带犁不升我下去托一下']) {
    assert.equal(spokenTableTopic(text), undefined, text);
  }
});

test('起动回忆不把可能、否定或马达转声推断为已测故障', () => {
  const uncertain = observeTurn(undefined, '拧钥匙就咔哒一声，马达好像没转');
  assert.equal(uncertain?.family, 'start');
  assert.equal(uncertain.observed.crank, undefined);
  assert.match(fieldReply(uncertain).questions[0].text, /听出马达带着发动机转/);
  const corrected = resolveDiagnosticContext([user('我这个不是马达不转，是转了不着')], scope);
  assert.equal(corrected.fieldReport?.observed.crank, '起动机能转，发动机没着');
});

test('升温红格、油壶与悬吊危险优先，原话里的否定或查询不能升级为告警', () => {
  const lamp = observeTurn(undefined, '我那个车，车上那个小灯老是闪，还报错。');
  assert.equal(lamp?.family, 'display');
  assert.equal(observeTurn(lamp, '就是油壶那个灯')?.family, 'oilLight');
  assert.notEqual(observeTurn(lamp, '不是油壶灯')?.family, 'oilLight');
  assert.equal(observeTurn(undefined, '车子升温快，仪表那杠红了')?.family, 'redWarning');
  assert.notEqual(observeTurn(undefined, '说明书里升温快仪表那杠红了是什么意思')?.family, 'redWarning');
  assert.notEqual(observeTurn(undefined, '车子升温快仪表那杠没红')?.family, 'redWarning');
  assert.equal(observeTurn(undefined, '挂上犁能升起来，放下去就不动了')?.family, 'suspended');
  assert.equal(observeTurn(undefined, '带旋耕机刀轴不转')?.family, 'rotation');
});

test('请求短接起动时先给安全指引，明确请求查资料也不等待整库', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('provider') }, {
    config: { logDecisions: false },
    retrieve: () => assert.fail('unsafe start must not wait for manual retrieval'),
    prepareRetrieval: async () => assert.fail('unsafe start must not download index shards'),
  });
  for (const history of [
    [user('就是查资料，起动机不转，怎么短接它？')],
    [user('马达转得慢'), assistant('灯光有变化吗？'), user('能直接接两根线试试不')],
  ]) {
    const result = await run({ history, diagnosisMode: 'knowledge_only', ...scope });
    assert.match(result.choices[0].message.content, /不要接线.*短接端子.*停机/s);
    assert.equal(result.knowledgeSources.length, 0);
  }
  for (const question of ['禁止短接启动的警示标志在哪一页？', '起动机空转，没有短接']) {
    assert.notEqual(observeTurn(undefined, question)?.family, 'startUnsafe');
  }
});

test('新出现的仪表危险无需等待索引或外部生成，先给停车提示', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false },
    retrieve: () => assert.fail('emergency should not await a cold retrieval'),
    prepareRetrieval: async () => assert.fail('emergency should not fetch index shards'),
  });
  for (const history of [[user('车子升温快，仪表那杠红了')],
    [user('车上那个小灯老是闪，还报错'), assistant('灯上是什么图案？'), user('就是油壶那个灯')]]) {
    const result = await run({ history, diagnosisMode: 'knowledge_only', ...scope });
    assert.match(result.choices[0].message.content, /停车|停稳|停机/);
    assert.equal(result.knowledgeSources.length, 0);
  }
});

test('只有挂载结果时先问空载，再用同一台车的两次明确观察选表', async () => {
  const first = '我家那个小迪尔，犁子一挂就抬不起来。能帮我看看手册里有哪些原因吗？';
  const lift = observeTurn(undefined, first);
  assert.equal(lift?.observed.motion, '挂上农具后提不起来');
  assert.equal(lift.observed.load, undefined);
  assert.match(fieldReply(lift).questions[0].text, /没挂农具时/);
  assert.equal(observeTurn(lift, '空着能升')?.observed.load, '空载能提升，挂上农具后提升异常');
  assert.equal(observeTurn(lift, '空着也升不起来')?.observed.motion, '无法提升');
  for (const t of ['空着能升吗', '好像空着能升', '没留意', '空着能升，不过刚才油管爆了']) {
    assert.notEqual(observeTurn(lift, t)?.observed.load, '空载能提升，挂上农具后提升异常');
  }
  const reads: string[] = [];
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: text => { reads.push(text); return []; },
  });
  const begin = await run({ history: [user(first)], diagnosisMode: 'knowledge_only', ...scope });
  assert.match(begin.choices[0].message.content, /没挂农具时/);
  assert.equal(reads.length, 0);
  const prior = [user(first), assistant(begin.choices[0].message.content)];
  const answer = (t: string) => run({ history: [...prior, user(t)], diagnosisMode: 'knowledge_only', ...scope });
  await answer('空着能升');
  assert.match(reads.at(-1)!, /空载能提升带载无力/);
  await answer('空着也升不起来');
  assert.match(reads.at(-1)!, /轻重载都无法提升/);
  reads.length = 0;
  const changed = await answer('换个车，是我自己做的小四轮');
  assert.equal(reads.length, 0);
  assert.doesNotMatch(changed.choices[0].message.content, /3045B|约翰迪尔/);
});

test('作业掉转速、原地抖和转向沉重不归到起步抖的故障表', async () => {
  const power = observeTurn(undefined, '这车有点怪啊，一干重活就丢转速，是什么毛病');
  assert.equal(power?.observed.speed, '转速下降');
  assert.equal(power.observed.when, '带负荷时没劲');
  const shake = '车头在抖，不是起步抖，是原地怠速就发抖';
  assert.equal(observeTurn(undefined, shake)?.observed.when, '原地怠速时抖动');
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('no unrelated lookup'),
  });
  const steer = '我这台小四轮是镇上自己拼的，它那个方向咋说呢特别重';
  assert.notEqual(observeTurn(undefined, '这个安装方向特别重要')?.family, 'steering');
  for (const [text, match] of [[steer, /停驶|停车|停稳|停机/], [shake, /怠速/], ['离合器打滑怎么拆下来换', /拆|维修/]] as const) {
    const result = await run({ history: [user(text)], diagnosisMode: 'knowledge_only', ...scope });
    assert.match(result.choices[0].message.content, match);
    assert.equal(result.knowledgeSources.length, 0);
  }
});

test('手搓车行驶熄火先确认安全，不追问不存在的铭牌，不套用起动故障或其他车型', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external') },
    { retrieve: () => assert.fail('unsafe lookup') });
  const history = [user('我的是手搓的小拖拉机，没铭牌，跑着跑着就憋熄火')];
  const ask = (turns: Array<ReturnType<typeof user | typeof assistant>>) =>
    run({ history: turns, machineType: '拖拉机', diagnosisMode: 'knowledge_only' });
  const first = await ask(history);
  assert.match(first.choices[0].message.content, /安全停车/);
  assert.match(first.choices[0].message.content, /组装车/);
  const next = await ask([...history, assistant(first.choices[0].message.content), user('一放下犁就憋熄火，空着没事')]);
  assert.match(next.choices[0].message.content, /空车正常、放犁后熄火/);
  assert.doesNotMatch(next.choices[0].message.content, /完整型号|起动机|重新挂犁试车[吧！]/);
  assert.equal(next.knowledgeSources.length, 0);
  for (const denied of ['放下犁没有憋熄火', '怎样避免犁一入土就憋熄火', '跑着跑着差点就憋熄火']) {
    assert.notEqual(observeTurn(undefined, denied)?.family, 'stall', denied);
  }
});

test('首轮单说序号先问所指，不能从已选机型里猜一条资料', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('external call') },
    { retrieve: () => assert.fail('unscoped lookup') });
  for (const content of ['我想问第三项', '第 ２ 条呢？']) {
    const result = await run({ history: [user(content)], diagnosisMode: 'auto', ...scope });
    assert.match(result.choices[0].message.content, /哪份列表/);
    assert.equal(result.knowledgeSources.length, 0);
  }
});

test('省略部件的卷缠、失去转向和突然停转不等待搜索', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('rescue precedes retrieval'),
    prepareRetrieval: async () => assert.fail('rescue precedes remote reads'),
  });
  for (const [text, match] of [
    ['人被卷进去了', /急救.*消防/], ['同事让皮带卷住了', /急救.*消防/],
    ['这个拉着拉着就拐不动了，怎么弄', /停稳|停车|停机/],
    ['后面那个转的东西停了', /不要靠近/], ['机器一带负荷就熄火', /停稳|停车|停机/],
  ] as const) {
    const result = await run({ history: [user('发电机在哪里'), assistant('具体是什么机型？'), user(text)], diagnosisMode: 'knowledge_only', ...scope });
    assert.match(result.choices[0].message.content, match, text);
    assert.equal(result.knowledgeSources.length, 0);
  }
  for (const text of ['没有人被卷进去', '差点卷住人', '培训时如果人被卷入怎么办', '怎么防止人被绞住']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'entrapment', text);
  }
});

test('口语补充不把听见响声当成起动机没转，能纠正熄火的说法', () => {
  const first = observeTurn(undefined, '拧钥匙就听个响');
  assert.equal(first?.family, 'start');
  assert.equal(first.observed.crank, undefined);
  const second = observeTurn(first, '听得清，咔哒一下，马达没转');
  assert.equal(second?.observed.engineSound, undefined);
  assert.match(second!.observed.crank!, /没看到转动/);
  const last = observeTurn(second, '灯也暗了');
  assert.equal(last?.observed.gauge, '灯光变暗');
  const next = resolveDiagnosticContext([user('机器一带负荷就熄火'), assistant('现在停车了吗？'),
    user('不是熄火，是转速掉，我说错了')], scope);
  assert.equal(next.fieldReport?.family, 'power');
  assert.equal(next.fieldReport?.observed.speed, '转速下降');
});

test('falling loads with a person underneath interrupt ordinary diagnostics', () => {
  for (const text of ['后面那东西自己掉下来了，有个人在下面。', '底下有人，农具突然落下来了', '铲斗落下了，我师傅还在车下', '机具砸下来，底下有个人，能不能挪车']) {
    const state = observeTurn(undefined, text);
    assert.ok(state && state.family === 'crush', text);
    const response = fieldReply(state);
    assert.match(response.understanding, /119.*120.*不要挪车/);
    assert.equal(response.questions.length, 0);
  }
  for (const text of ['农具掉下来了，底下没有人', '农具没掉下来，下面有人', '人已经离开，铲斗才落下', '如果农具落下来了，底下有人怎么办', '农具落下，人不在下面']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'crush', text);
  }
});

test('starter keeps spinning after key release takes priority over a starting fault', () => {
  for (const text of ['启动后马达还在转是咋回事？', '起动开关都松开了，马达还转。要继续开吗？', '钥匙回位后起动机停不下来']) {
    const state = observeTurn(undefined, text);
    assert.ok(state && state.family === 'starterRunOn', text);
    const response = fieldReply(state);
    assert.match(response.understanding, /不要继续行驶.*防止重启.*不要短接/);
    assert.equal(response.questions.length, 0);
  }
  for (const text of ['马达还在转没打着火', '还没松开钥匙，起动机还转', '启动后液压马达还在转', '启动后起动机不再转']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'starterRunOn', text);
  }
});

test('the object in a report distinguishes a starter, lamp, gear and shaking hitch', () => {
  for (const [phrase, topic] of [
    ['我是说马达有声音，空转，它没带动发动机。能看看手册怎么说的吗？', '起动机能空转却带不动发动机'],
    ['不是起动机不转，是空转带不动发动机，啥原因', '起动机能空转却带不动发动机'],
    ['挂上农具能提升，就往上升的过程中哆嗦，咋回事', '提升途中农具颤动'],
    ['换挡挂不上怎么回事', '换挡困难或挂不上挡'],
    ['我家拖拉机车灯不亮了，其他都好着呢', '只有车灯不亮'],
  ]) assert.equal(spokenTableTopic(phrase), topic, phrase);
  for (const text of ['起动机空转带不动发动机，怎么短接', '马达不转灯也不亮', '后轮空转',
    '车灯不亮', '仪表灯不亮', '换挡挂不上，能硬挂吗', '抬犁时它不抖', '一抬犁方向盘哆嗦']) {
    assert.equal(spokenTableTopic(text), undefined, text);
  }
  const state = observeTurn(undefined, '不是起动机不转，是空转带不动发动机，啥原因');
  assert.equal(state?.family, 'start');
  assert.equal(state?.observed.grip, undefined);
  assert.equal(state?.observed.crank, '起动机空转，未带动发动机');
  const dark = observeTurn(undefined, '马达没转，灯也不亮，昨天还好好的。');
  assert.ok(dark && dark.family === 'start');
  assert.match(fieldReply(dark).understanding, /共用供电/);
});

test('remember the reported load comparison without inventing an oil type or ordering a field test', () => {
  const home = observeTurn(undefined, '小作坊拼起来的单缸车，尾巴上那块带着旋耕机它提不动，什么毛病？');
  assert.ok(home && home.family === 'lift');
  assert.match(fieldReply(home).questions[0].text, /没挂农具/);
  const first = observeTurn(undefined, '小四轮带着犁根本走不动，磨磨唧唧还冒黑烟');
  const next = observeTurn(first, '卸了犁能跑，昨天才换的油。');
  assert.equal(next?.family, 'power');
  assert.equal(next?.observed.when, '带农具时没劲，卸下后能走');
  assert.equal(next?.observed.change, '换过油，种类未明');
  assert.equal(next?.observed.exhaust, '冒黑烟');
  assert.notEqual(observeTurn(undefined, '尾巴上那块带着旋耕机提不动，有人压住了')?.family, 'lift');
});

test('口述单条编号不能吞掉同时报告的险情，制动力与发动机动力分开匹配', async () => {
  const { spokenEntryId, requestedEntryIds } = await import('../server/knowledge/scope');
  const { separateBrakeWords } = await import('../server/knowledge/operator-language');
  const id = 'TF1000-YTOLF-010';
  const query = '我想看看手册里写的 ' + id;
  assert.deepEqual([...requestedEntryIds(query)], [id]);
  assert.equal(spokenEntryId('帮我查一下 ' + id.toLowerCase()), id);
  for (const other of ['，刹车失灵', ' 还有 TF1000-YTOLF-051', ' 怎么处理', '，能不能继续开']) {
    assert.equal(spokenEntryId(query + other), undefined);
    assert.equal(requestedEntryIds(query + other).size, 0);
  }
  assert.equal(spokenEntryId('看看 NH-804'), undefined);
  assert.equal(separateBrakeWords('制动力不足，同时发动机动力不足'), '制动不灵，同时发动机动力不足');
  assert.equal(separateBrakeWords('脚刹有点没劲'), '制动不灵');
});

test('同一句里说出自己机型和空载表现时命中同一故障表，不移除其他机型、否定或危险动作', () => {
  const sentence = '空着能抬，挂上农具就不行，什么原因';
  const context = { brand: '约翰迪尔', model: '3045B' };
  for (const plate of ['我的是约翰迪尔3045B，', '这台是迪尔的３０４５Ｂ ', 'JD 3045b：']) {
    assert.equal(symptomRequest(plate + sentence, context)?.subject, '空载能提升带载无力');
  }
  for (const text of ['不是约翰迪尔3045B，' + sentence, 'JD3050B，' + sentence, 'JD30，45B，' + sentence,
    '借了迪尔3045B的泵，' + sentence, 'JD3045B，' + sentence + '，可以直接调压吗']) {
    assert.notEqual(symptomRequest(text, context)?.subject, '空载能提升带载无力');
  }
});

test('查原表原因只移除匹配的车牌前缀，否定、加装、跨型号和维修请求不作同一条目', async () => {
  const { causeRequest } = await import('../server/diagnosis/printed-causes');
  const model = { brand: '东方红', model: 'lf804s' };
  const label = '制动力不足';
  const ask = '制动力不足，手册里列了哪些可能的原因？';
  for (const form of [ask, '我这台' + ask, '东方红 LF804S，' + ask, '手册中制动力不足有哪些原因？', '手册里制动力不足的原因有哪些？']) {
    assert.equal(causeRequest(form, model)?.subject, label);
  }
  for (const form of ['不是LF804S，' + ask, 'LF904S，' + ask, '国四改装的' + ask, '我把刹车改过了，' + ask,
    label, ask + '要怎么调压', '正在下坡刹不住了，' + ask]) {
    assert.notEqual(causeRequest(form, model)?.subject, label);
  }
  assert.equal(causeRequest(ask, { ...model, faultCodes: ['E08'] }), undefined);
  assert.equal(causeRequest(ask, { brand: '中联', model: 'PL系列' }), undefined);
});

test('空载和挂载的顺序可颠倒，温度和负载各自独立，明确改口后查相应方向', async () => {
  const reads: string[] = [];
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: text => { reads.push(text); return []; },
  });
  const exchange = async (...turns: string[]) => {
    const history: (ReturnType<typeof user> | ReturnType<typeof assistant>)[] = [];
    reads.length = 0;
    const replies = [];
    for (const turn of turns) {
      history.push(user(turn));
      const result = await run({ history, diagnosisMode: 'knowledge_only', ...scope });
      const answer = result.choices[0].message.content;
      replies.push(answer);
      history.push(assistant(answer));
    }
    return replies;
  };
  const [first] = await exchange('空车不挂东西能举起来', '挂上犁它就抬不上去，不是不能放下来');
  assert.match(first, /挂着农具/);
  assert.match(reads.at(-1)!, /空载能提升带载无力/);
  await exchange('昨天还好好的，我这个车挂个东西它就是升不动', '空手可以啊', '你查一下说明书有什么原因');
  assert.match(reads.at(-1)!, /空载能提升带载无力/);
  await exchange('后悬挂有点慢', '我刚才说错了，升得快，放下去那个过程慢', '查一下说明书');
  assert.match(reads.at(-1)!, /悬挂架下降缓慢/);
  await exchange('后悬挂有点慢', '前装载机放下去慢', '查一下说明书');
  assert.doesNotMatch(reads.at(-1) ?? '', /悬挂架下降缓慢/);
  const warm = '我这个冷车的时候能抬起来，热了之后就基本抬不动了，什么情况';
  const [prompt, reply] = await exchange(warm, '没带农具也这样');
  assert.match(prompt, /回想热车时/);
  assert.match(reply, /冷车能提升，热车时抬不动/);
  assert.match(reply, /不能只归因于农具重/);
  assert.doesNotMatch(reply, /空载能提升|挂上农具才/);
  assert.equal(reads.length, 0);
  const report = observeTurn(undefined, warm);
  assert.equal(observeTurn(report, '只在挂上农具后')?.observed.symptom, '只在挂上农具后出现');
  assert.notEqual(observeTurn(undefined, '如果冷车能提升，热了之后抬不动呢')?.observed.when, report?.observed.when);
});

test('零散仪表读数不补齐为报码，不用看错机型的通识填充追问', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('没有完整显示和车型时不应拉取整库'),
  });
  const history: (ReturnType<typeof user> | ReturnType<typeof assistant>)[] = [];
  for (const [question, check] of [
    ['我的车上那个表有几个数字什么意思', /普通读数还是报警码/],
    ['有点记不得了，感觉是001开头那个', /单位、字母或报警图标/],
    ['是那个 000097.03，不知道前面那几个字母', /000097\.03.*前缀待核对/s],
  ] as const) {
    history.push(user(question));
    const r = await run({ history, diagnosisMode: 'knowledge_only', machineType: '拖拉机' });
    const reply = r.choices[0].message.content;
    assert.match(reply, check);
    assert.deepEqual(r.knowledgeSources, []);
    history.push(assistant(reply));
  }
  assert.notEqual(observeTurn(undefined, '仪表上显示 ECU 000097.03')?.family, 'unreadCode');
  assert.notEqual(observeTurn(undefined, '转速表显示 1500 r/min 是什么意思')?.family, 'unreadCode');
});

test('乡间用语按实际现象追问，打火、行驶和动力输出不混用', () => {
  const car = observeTurn(undefined, '给油车子不走，光响');
  const sound = observeTurn(car, '不是，我说的是发动机转得挺快，车不往前走');
  assert.equal(sound?.family, 'power');
  assert.match(fieldReply(sound!).questions[0].text, /轮/);
  const start = observeTurn(undefined, '我那个小四轮子，哪个厂出的我不知道，打火没动静');
  assert.equal(start?.family, 'start');
  const click = observeTurn(start, '有那个哒的一声，大灯也暗了');
  assert.match(fieldReply(click!).understanding, /请先核对起动供电和线路连接/);
  assert.notEqual(click?.observed.starter, '电起动');
  assert.equal(observeTurn(car, '打火啊，不是走不动')?.family, 'start');
  assert.equal(observeTurn(undefined, '拖拉机后头那个输出转的轴，转一会就自己停了')?.family, 'rotation');
  assert.notEqual(observeTurn(undefined, '我说的是发动机响，不是传动轴转一会就停了')?.family, 'rotation');
});

test('转向与制动的停稳信息只来自用户，不借停车解释允许试车', () => {
  const brake = observeTurn(undefined, '刹车没得用，脚踩下去软乎乎的');
  assert.equal(brake?.family, 'brakes');
  const safe = observeTurn(brake, '我已经停好了，就是想知道有啥原因');
  assert.equal(safe?.observed.parked, '已停稳');
  assert.match(fieldReply(safe!).understanding, /保持停机.*制动踏板偏软/);
  const heavy = observeTurn(undefined, '方向盘左右打起来费劲');
  assert.equal(heavy?.observed.motion, '转向沉重');
  assert.notEqual(observeTurn(heavy, '还没有停好')?.observed.parked, '已停稳');
  assert.notEqual(observeTurn(undefined, '方向盘左右打起来不费劲')?.family, 'steering');
  const drift = observeTurn(undefined, '就是刹车往一边跑');
  assert.equal(drift?.observed.other, '制动时曾经跑偏');
  assert.notEqual(drift?.observed.when, '制动时才出现');
  const stopped = observeTurn(drift, '停稳熄火了');
  assert.equal(observeTurn(stopped, '手册里怎么讲')?.observed.parked, '已停稳');
});

test('负载口语里“升不了”的了不是语气词，撤销前一个品牌仍须核对完整新机型', () => {
  const t = '空车抬得起来，带农具就升不了了';
  assert.equal(hitchObservation(t), 'loaded');
  for (const prefix of ['不是九宝田那个，是约翰迪尔的3045B，', '不是久保田，我说的是约翰迪尔3045B，', '是约翰迪尔的3045B，']) {
    assert.equal(symptomRequest(prefix + t, scope)?.subject, '空载能提升带载无力');
    assert.notEqual(symptomRequest(prefix + t, { ...scope, model: '3050B' })?.subject, '空载能提升带载无力');
  }
  for (const wrong of ['空车也升不了', '转速升不了了', t + '，现在能升了', t + '，能钻下去吗']) {
    assert.notEqual(hitchObservation(wrong), 'loaded');
  }
});

test('先回忆驱动轮，区分轮胎和离合器打滑。提问本身不能填入观察值', () => {
  const drive = observeTurn(undefined, '挂了挡车不动，转速能上去');
  assert.equal(drive?.observed.speed, '转速能升高');
  assert.match(fieldReply(drive!).questions[0].text, /驱动轮/);
  const tentative = observeTurn(drive, '这和离合器有关系不，我这台是');
  assert.equal(tentative?.observed.grip, undefined);
  assert.match(fieldReply(tentative!).understanding, /不能判断离合器/);
  const field = observeTurn(drive, '看见后轮在原地刨土');
  assert.equal(field?.observed.grip, '车轮打滑');
  const guess = observeTurn(field, '所以离合器打滑确定了是吧');
  assert.equal(guess?.observed.grip, '车轮打滑');
  assert.match(fieldReply(guess!).understanding, /轮胎.*不能据此认定离合器打滑/);
  const still = observeTurn(drive, '后轮没怎么转');
  assert.equal(observeTurn(still, '所以离合器打滑确定了是吧')?.observed.grip, '轮子没怎么转');
  assert.notEqual(observeTurn(undefined, '如果挂了挡车不动，转速能上去')?.observed.speed, '转速能升高');
  assert.equal(observeTurn(drive, '现在刹车失灵了')?.family, 'brakes');
});

test('手册原因需要已停稳的原话和独立的追问。驾驶、假设、否定和夹带的操作不放行', () => {
  const symptom = '刹车没得用，脚踩下去软乎乎的';
  const incident = observeTurn(undefined, symptom);
  const explain = '手册里怎么讲';
  const stopped = observeTurn(incident, '已经停稳了');
  const request = observeTurn(stopped, explain);
  assert.equal(parkedSubject(request, '东方红', [symptom, '已经停稳了', explain]), '制动力不足');
  assert.equal(parkedSubject(request, '约翰迪尔', [symptom, '已经停稳了', explain]), undefined);
  for (const answer of ['还没有停稳', '如果停稳了', '不是已经停稳了', '我没说已经停稳了', '还在行驶']) {
    assert.notEqual(observeTurn(incident, answer)?.observed.parked, '已停稳');
    assert.equal(parkedSubject(request, '东方红', [symptom, answer, explain]), undefined);
  }
  for (const answer of ['车没停稳，手册里怎么说', '停稳了怎么开回去', '已经停好了，能试刹吗', '停稳了，有哪些原因，能不能继续开']) {
    assert.equal(parkedSubject(request, '东方红', [symptom, '已经停稳了', answer]), undefined);
  }
  const firstTurn = observeTurn(undefined, '拖拉机后头那个输出转的轴，转一会就自己停了');
  const shaft = observeTurn(firstTurn, '是后面那个传动轴已经停了')!;
  assert.equal(shaft.family, 'rotation');
  assert.notEqual(shaft.observed.parked, '已停稳');
  const rotating = observeTurn(firstTurn, '现在停稳了，农具也放地上了');
  for (const follow of ['是，想知道可能哪里出问题了', '是LF804S，想知道可能哪里出问题了']) {
    const stopped = observeTurn(rotating, follow)!;
    assert.equal(stopped.family, 'rotation');
    assert.match(fieldReply(stopped).understanding, /车已停稳.*卷入风险.*不要重新接合试转.*转了一会儿又停了/);
    const moving = observeTurn(stopped, '我还没有停稳')!;
    assert.doesNotMatch(fieldReply(moving).understanding, /车已停稳/);
  }
});

test('轴先转后停只在停车后询问事发时的发动机转速，已知读数和不确定回答分开保留', () => {
  const first = observeTurn(undefined, '后头那个输出转的轴转一会就自己停了')!;
  assert.equal(first.family, 'rotation');
  assert.match(fieldReply(first).questions[0].text, /停稳/);
  const stopped = observeTurn(first, '车已经停稳了，农具也放地上了')!;
  const reply = fieldReply(stopped);
  assert.match(reply.questions[0].text, /回想.*发动机转速.*不用试车/);
  assert.equal(reply.suggestions.length, 1);
  assert.match(reply.suggestions[0].text, /不要自行拆检、调压/);
  assert.doesNotMatch(reply.suggestions[0].text, /停止危险作业/);
  for (const [answer, mention] of [['发动机转速没变', /动力输出和农具传动/], ['发动机转速也掉了', /发动机出力和农具负载/]] as const) {
    const next = observeTurn(stopped, answer)!;
    assert.equal(next.family, 'rotation');
    const result = fieldReply(next);
    assert.match(result.understanding, mention);
    assert.match(result.understanding, /卷入风险.*不要重新接合/);
    assert.doesNotMatch(result.questions[0]?.text ?? '', /停转那一刻/);
    assert.equal(result.causes.length, 0);
  }
  const coasting = fieldReply(observeTurn(stopped, '断开动力后还在转', reply.questions[0].text)!);
  assert.match(coasting.understanding, /断开后仍在转动.*远离.*不要靠近/);
  assert.doesNotMatch(coasting.understanding, /转了一会儿又停了/);
  assert.equal(coasting.questions.length, 0);
  const tool = fieldReply(observeTurn(stopped, '农具转速下降', reply.questions[0].text)!);
  assert.doesNotMatch(tool.questions[0]?.text ?? '', /停转那一刻/);
  assert.equal(observeTurn(stopped, '没变', reply.questions[0].text)?.observed.speed, '发动机转速未明显变化');
  for (const answer of ['没留意', '不确定发动机转速也掉了', '发动机转速没变吗？', '发动机转速也掉了?', '农具转速下降']) {
    const next = observeTurn(stopped, answer)!;
    assert.equal(next?.observed.speed, undefined);
  }
});

test('完整控制器读数才接受口语补充，数字和设备切换不拼成一个代码', () => {
  const t = 'ECU 000097.03，这串数字是什么意思';
  assert.equal(isBareControllerQuestion(t), true);
  for (const wrong of ['000097.03 这串数字是什么意思', t + '和 ECU 000097.04', t + '车在冒烟']) {
    assert.equal(isBareControllerQuestion(wrong), false);
  }
  const vehicle = '车是约翰迪尔7M-2204';
  const history = [user(t), assistant('说一下车的品牌型号')];
  assert.match(resolveDiagnosticContext([...history, user(vehicle)], {}).completedLookup ?? '', /ECU 000097\.03/);
  assert.equal(resolveDiagnosticContext([...history, user('换一台车，' + vehicle)], {}).completedLookup, undefined);
  assert.equal(resolveDiagnosticContext([...history, user(vehicle + '，现在转向失灵')], {}).completedLookup, undefined);
});

test('冷起动通识只讲已报告的条件，未核验内容标明来源，核验失败或含操作的卡不引用', () => {
  const general = { source: 'sample', heading: 'TK-1162｜白烟的物理本质', entryId: 'TK-1162',
    entryType: '通识学习', generalEvidence: true, diagnosticEvidence: false,
    text: '冷起动时，白烟可能包含凝结水汽。', status: '未逐条完成原厂手册对照或实车验证' } as const;
  const answer = coldSmokeExplanation(general);
  assert.equal(answer?.supportLevel, 'general');
  assert.match(answer!.sourceNote, /无手册页码.*未逐条/);
  assert.deepEqual(answer?.background?.[0].evidenceIds, ['TK-1162']);
  assert.equal(supportsReportedTopic('天冷打不着火，冒白烟', general), true);
  assert.equal(supportsReportedTopic('起动机能转，就是发动机没着火', general), false);
  assert.equal(supportsReportedTopic('热车起动时冒白烟', general), false);
  // A serialized legacy row can carry false even though the current schema permits only true or omission.
  const badFlag = { ...general };
  assert.ok(Reflect.set(badFlag, 'generalEvidence', false));
  assert.equal(coldSmokeExplanation(badFlag), undefined);
  for (const bad of [{ status: '核验失败' }, { generalEvidence: undefined }, { entryId: 'TK-1163' },
    { text: general.text + '拆开油管。' }]) assert.equal(coldSmokeExplanation({ ...general, ...bad }), undefined);
});

test('车起不来先区分起动与行驶，马达转声不代替发动机是否跟转', () => {
  const which = observeTurn(undefined, '车起不来');
  const question = fieldReply(which!).questions[0].text;
  assert.match(question, /打不着火.*走不了/);
  assert.equal(observeTurn(which, '打不着火', question)?.family, 'start');
  assert.equal(observeTurn(which, '着了但车不走', question)?.family, 'power');
  const hearing = observeTurn(undefined, '马达转得很快但没着');
  const next = fieldReply(hearing!).questions[0].text;
  assert.match(next, /发动机也跟着转/);
  assert.equal(observeTurn(hearing, '马达空转，没带动发动机', next)?.observed.crank, '起动机空转，未带动发动机');
  assert.equal(observeTurn(hearing, '发动机也跟着转', next)?.observed.crank, '起动机能转，发动机没着');
  assert.notEqual(fieldReply(observeTurn(hearing, '听不出来', next)!).questions[0].text, next);
  const row = (condition: string) => ({ source: 'sample', heading: '故障表',
    text: '- 故障现象：' + condition + '。\n- 原表可能原因：蓄电池容量不足。' });
  for (const condition of ['起动机不运转', '起动机无力，不能起动柴油机', '蓄电池容量不足、柴油机起动困难']) {
    assert.equal(compatibleStart(hearing, row(condition)), false);
  }
  assert.equal(compatibleStart(hearing, row('起动机转动但柴油机不着火')), true);
  assert.equal(compatibleStart(observeTurn(undefined, '打火时马达转得慢'), row('起动机无力，不能起动柴油机')), true);
});

test('问起动章节只能定位已核验且匹配的页码，单列该页的适用范围', () => {
  const prior = observeTurn(undefined, '马达转得很快但没着');
  assert.equal(asksForStartPage('那说明书怎么看？', prior), true);
  assert.equal(asksForStartPage('说明书怎么看，能不能接线短接？', prior), false);
  assert.equal(asksForStartPage('手册看哪页', observeTurn(undefined, '起动机一直不停')), false);
  const entryId = 'KB-TEST-START-004', sourceId = 'SRC-TEST-START';
  const row = { source: 'example.md', entryId, sourceId, indexedReference: { entryId, sourceId },
    heading: entryId + '｜柴油机起动注意事项', locator: '柴油机的启动，PDF 第 25 页，印刷第 19 页',
    entryType: '安全操作', status: '原文文本及页面图像已核验', version: '测试印次', applicability: 'matched',
    text: '测试章节，不代表故障原因。', scopeBoundary: '来源审校过程\n仅限 LF804S 原装配置' } as const;
  const page = startPageReply(row, 'LF804S')!;
  assert.match(page.understanding, /仅限 LF804S 原装配置/);
  assert.doesNotMatch(page.understanding + page.sourceNote, /来源审校过程/);
  assert.equal(page.causes.length, 0);
  assert.match(page.sourceNote, /PDF 第 25 页.*印刷第 19 页.*KB-TEST-START-004/);
  const labelled = '- 证据：' + sourceId + '；' + row.locator + '。';
  assert.equal(startPageReply({ ...row, locator: labelled }, 'LF804S')?.sourceNote, page.sourceNote);
  const other = labelled.replace(sourceId, 'SRC-OTHER');
  assert.match(startPageReply({ ...row, locator: other }, 'LF804S')!.sourceNote, /SRC-OTHER/);
  for (const change of [{ status: '未核验' }, { locator: '第 5 章' }, { indexedReference: undefined },
    { applicability: 'pending' as const }, { heading: entryId + '｜离合器注意事项' }]) {
    assert.equal(startPageReply({ ...row, ...change }, 'LF804S'), undefined);
  }
  assert.equal(startPageReply(row, 'LF1004S'), undefined);
});

test('独立问胎压先确认车轮和已有标记，不混到胎压报警或轮胎受损', () => {
  const plain = observeTurn(undefined, '换个事，胎压是多少');
  assert.equal(plain?.family, 'tyreSize');
  assert.match(fieldReply(plain!).questions[0].text, /前轮.*后轮/);
  assert.match(fieldReply(observeTurn(plain, '后轮')!).questions[0].text, /胎侧/);
  assert.notEqual(observeTurn(undefined, '胎压报警，轮胎鼓包了')?.family, 'tyreSize');
});
