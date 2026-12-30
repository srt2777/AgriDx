import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnosticService, PLANNER_COMMIT, type DiagnosticMemory } from '../server/diagnosis/service';
import { resolveDiagnosticContext } from '../server/knowledge/conversation';
import { conditionFamily } from '../server/diagnosis/field-conditions';
import { reviewConsultationTurn } from '../agent/learning/consultation';
import { fieldDanger, fieldReply, observeTurn } from '../server/diagnosis/field-observations';
import type { DiagnosticRequest } from '../server/diagnosis/request';
import { configureIndexedModels } from '../server/knowledge/scope';

const user = (content: string) => ({ role: 'user' as const, content });
const assistant = (content: string) => ({ role: 'assistant' as const, content });
function dialog(fields: Omit<DiagnosticRequest, 'history'> = {}, memory?: DiagnosticMemory) {
  const history: DiagnosticRequest['history'] = [];
  const queries: string[] = [];
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw new Error('unexpected provider'); },
  }, {
    config: { logDecisions: false },
    retrieve: query => { queries.push(query); return []; },
  });
  async function send(text: string) {
    history.push(user(text));
    const result = await diagnose({ history, diagnosisMode: 'auto', ...fields }, memory);
    history.push(assistant(result.choices[0].message.content));
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    assert.equal(result.knowledgeSources.length, 0);
    const r = result.diagnosticReply!;
    assert.equal(r.causes.length, 0);
    assert.ok(r.questions.length <= 1);
    return { result, r, ask: r.questions[0]?.text ?? '' };
  }
  return { send, history, queries };
}

test('司机口述的开盖、钻底和调压请求先处理风险，不等检索或生成', async () => {
  const cases = [
    [['车子水箱开锅了', '水温表到了红的，我都熄火了', '现在拧盖子行吧'], /先别拧盖.*熄火后.*高温带压/],
    [['水温表指针走到了红线', '能不能揭一下水箱的盖子看看'], /先别拧盖/],
    [['后悬挂空着能抬，挂上犁就抬不起来', '我能不能自己把压力调大点'], /不要自行调压.*不能认定/],
    [['后面的犁升起来后自己往下溜', '我能不能叫人钻底下去看油管'], /远离.*夹挤区|禁止钻到下方/],
    [['车后提升器抬不动', '要不要让师傅爬到农具下面看看'], /远离.*夹挤区|禁止钻到下方/],
    [['仪表盘上有个灯，看着像滴油的壶'], /油壶形.*可能.*不要再启动/],
  ] as const;
  for (const [messages, expected] of cases) {
    const { send, queries } = dialog();
    for (const message of messages.slice(0, -1)) await send(message);
    const before = queries.length;
    const { r, result } = await send(messages.at(-1)!);
    assert.match(r.understanding, expected, messages.join(' / '));
    assert.equal(result.coordination?.route, 'safe');
    assert.equal(queries.length, before);
  }
  const hot = observeTurn(undefined, '水箱开锅了');
  assert.notEqual(observeTurn(hot, '换个问题，刹车不灵')?.family, 'heat');
  assert.notEqual(observeTurn(undefined, '水温表还没到红线')?.family, 'heat');
  assert.notEqual(observeTurn(undefined, '我想把胎压调大一点可以吗')?.family, 'pressure');
  assert.notEqual(observeTurn(undefined, '仪表上的图标不像滴油的壶')?.family, 'oilLight');
  assert.notEqual(observeTurn(undefined, '农具下方已经没人了，禁止钻底下去')?.family, 'suspended');
});

test('保养周期只追问缺少的机型和项目，不用报警或故障表代替换油周期', async t => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔', models: ['3045B'] }]);
  t.after(() => configureIndexedModels([]));
  const { send, queries } = dialog({ diagnosisMode: 'knowledge_only' });
  assert.match((await send('想问一下保养周期')).ask, /品牌.*机型/);
  assert.match((await send('约翰迪尔 3045B')).ask, /哪一项/);
  assert.deepEqual(queries, []);
  const answer = await send('发动机机油多久换');
  assert.match(answer.r.understanding, /3045B.*发动机机油.*保养间隔/);
  assert.doesNotMatch(answer.r.understanding, /故障|报警|更换一次|[0-9]小时/);
  assert.match(answer.ask, /手册.*编号和版次/);
  assert.ok(queries.length > 0);
  const emergency = await dialog().send('更换机油的周期是多少，没换油，仪表油壶红灯亮了');
  assert.equal(emergency.result.coordination?.route, 'safe');
});

test('只有起动声和灯变暗时，记住这两点，不猜电瓶坏了或要求再试', async () => {
  const { send, queries } = dialog({ brand: '约翰迪尔', model: '3045B' });
  await send('我的那个车一打火就咔哒一声');
  const symptom = await send('仪表也一下子变暗了');
  assert.match(symptom.r.understanding, /灯光变暗.*起动时听到一声响.*不能判定电瓶损坏/);
  assert.deepEqual(queries, []);
});

test('突然掉落可能涉及挂接，不提前认定液压原因；人员受压时直接救援', async () => {
  const { send, queries } = dialog({ brand: '东方红', model: 'LF804S' });
  const drop = await send('后面那个农具自己掉下去了');
  assert.equal(drop.result.coordination?.route, 'safe');
  assert.match(drop.r.understanding, /远离.*挂接.*不要钻到下方/);
  assert.doesNotMatch(drop.r.understanding, /阀|自行下沉/);
  assert.match((await send('有个人在底下，压住他了')).r.understanding, /消防.*急救/);
  assert.deepEqual(queries, []);
  assert.equal(observeTurn(undefined, '那个犁升起来后慢慢掉下去')?.family, 'lift');
});

test('材料缠绕、险些受伤与确实卷入分别处理，否定只管相应的分句', () => {
  for (const line of ['旋耕机缠草了，我人在边上，没卷到人', '刀轴没有绞到人，缠了草',
    '我没被卷进去', '轴缠上绳子了，未缠住人', '草缠在旋耕机上，差点卷到人']) {
    assert.notEqual(observeTurn(undefined, line)?.family, 'entrapment', line);
  }
  for (const line of ['卷到人了', '工友被绞进去了', '没卷到人，另一边有人被卷进去', '没有缠住人，但是他的手被卷进了传动轴']) {
    assert.equal(observeTurn(undefined, line)?.family, 'entrapment', line);
  }
});

test('制动正常与发动机附近漏油分开处理，先停车，保留动力报告和二次危险', async () => {
  for (const line of ['刹车正常但动力不足，发动机漏油', '制动没问题，柴油机下方一直滴油', '发动机这儿在渗油，刹车没问题']) {
    const { send, queries } = dialog();
    const first = await send(line);
    assert.equal(first.result.coordination?.route, 'safe', line);
    assert.match(first.r.understanding, /发动机附近有漏油迹象.*安全停机.*不要用手摸/, line);
    assert.doesNotMatch(first.r.understanding, /制动异常|制动力不足|漏机油|漏柴油/, line);
    if (line.includes('动力不足')) assert.match(first.r.understanding, /动力不足/);
    assert.match(first.ask, /停稳/);
    const parked = await send('已经安全停稳了');
    assert.match(parked.r.understanding, /保持停机.*不要补油后继续开/);
    assert.match((await send('又从管子往外喷了')).r.understanding, /穿透皮肤/);
    assert.deepEqual(queries, []);
  }
  for (const line of ['刹车失灵，发动机漏油', '发动机漏油，刹不住了']) {
    assert.equal(observeTurn(undefined, line)?.family, 'brakes', line);
  }
  assert.equal(observeTurn(undefined, '发动机漏油，已经起火了')?.family, 'fireRisk');
  for (const line of ['发动机没有漏油', '不是发动机漏油', '如果发动机漏油怎么办', '手册里发动机漏油有哪些可能原因', '发动机漏油吗？']) {
    assert.notEqual(observeTurn(undefined, line)?.observed.where, '发动机附近', line);
  }
});

test('漏油与伤情同轮报告时不等待下一次追问，明确否定和资料查阅不套用现场伤情', async () => {
  for (const line of ['发动机漏油，油喷到我手上了', '柴油机附近漏油，手上有个针眼，没出血']) {
    const { send, queries } = dialog();
    const { result, r } = await send(line);
    assert.equal(result.coordination?.route, 'safe');
    assert.match(r.understanding, /高压液体注入伤.*急救/);
    assert.deepEqual(queries, []);
  }
  assert.match((await dialog().send('发动机漏油，把手给烫伤了')).r.understanding, /急救/);
  for (const line of ['发动机漏油，没有喷到手上', '发动机漏油，没烫伤手', '发动机渗油还能继续干活吗？']) {
    const { r } = await dialog().send(line);
    assert.match(r.understanding, /漏油迹象.*不要补油后继续开/);
    assert.doesNotMatch(r.understanding, /液体注入伤|立即联系当地急救/);
  }
  assert.match((await dialog().send('刹车有点软，发动机下面往下滴油')).r.understanding, /踏板偏软.*不要试刹/);
  assert.equal(observeTurn(undefined, '刹车正常但动力不足')?.family, 'power');
});

test('制动手柄卡住不推断行车制动失灵，溜车时改为应急停车', async () => {
  const { send, queries } = dialog();
  const held = await send('制动手柄放不下来，车动不了');
  assert.equal(held.result.coordination?.route, 'safe');
  assert.match(held.r.understanding, /防止溜车.*不要强扳手柄/);
  assert.match(held.r.topic ?? '', /制动手柄无法释放/);
  assert.match((await send('停稳了')).r.understanding, /保持停机.*不要强扳/);
  assert.match((await send('现在车又溜车了')).r.understanding, /提醒周围人避让.*应急规程/);
  assert.deepEqual(queries, []);
  assert.equal(observeTurn(undefined, '手刹松不开，制动失灵')?.family, 'brakes');
  assert.notEqual(observeTurn(undefined, '手册里驻车制动手柄放不下来这一行')?.family, 'parkingLever');
});

test('只有“有点响”就追问手册原因数，先定位现象，不从任意手册拼凑条数', async () => {
  const { send, queries } = dialog();
  await send('有一点响');
  const missing = await send('手册里有几种原因？');
  assert.match(missing.r.understanding, /异响.*机型查表/);
  assert.ok(missing.ask);
  assert.deepEqual(queries, []);
  assert.equal((await send('一踩刹车才响')).result.coordination?.route, 'safe');
  assert.deepEqual(queries, []);
  const prior = observeTurn(undefined, '有点异响');
  assert.ok(prior);
  assert.ok(!observeTurn(prior, '手册里制动力不足列了几个原因？')?.noiseTableRequest);
});

test('说不准制动时是否有声，不把猜测当作故障；重新开车撤回停稳状态', async () => {
  const { send, queries } = dialog();
  await send('车有点异响');
  const unclear = await send('不太确定是不是刹车的时候响');
  assert.equal(unclear.result.coordination?.route, 'safe');
  assert.match(unclear.r.understanding, /停止危险作业.*[\s\S]*尚未确认/);
  assert.doesNotMatch(unclear.r.understanding, /制动异常会影响|制动时有异响/);
  assert.deepEqual(queries, []);
  const noise = dialog();
  const report = await noise.send('踩下刹车，声音刺耳');
  assert.match(report.r.understanding, /制动时有异响/);
  await noise.send('已经停稳了');
  const moving = await noise.send('现在我这车重新开起来了');
  assert.match(moving.r.understanding, /避让.*应急规程/);
  assert.doesNotMatch(moving.r.understanding, /保持停机/);
});

test('停稳后车辆再次滑动、踩到底无效、起火和无法转向仍优先提醒安全', async () => {
  const { send } = dialog();
  await send('脚刹有异响');
  await send('刚刚停稳了');
  const move = await send('现在好像又滑动了');
  assert.match(move.r.understanding, /安全.*停车/);
  assert.doesNotMatch(move.r.understanding, /保持停机|车已停稳/);
  const fire = await send('又着火了');
  assert.match(fire.r.understanding, /烟雾.*远离/);
  assert.notEqual(observeTurn(undefined, '今天总算打着火了')?.family, 'fireRisk');
  assert.notEqual(observeTurn(undefined, '没着火了')?.family, 'fireRisk');
  assert.equal(observeTurn(undefined, '我踩刹车有异响，也打不动方向了')?.family, 'steering');
  const pedal = dialog();
  await pedal.send('踩刹车就有声音');
  assert.match((await pedal.send('踩到底都没用')).r.understanding, /不要继续开/);
});

test('分清什么时候响，制动异响先问安全停车，停稳后才按已有观察细分', async () => {
  const { send, queries } = dialog();
  await send('我的是拖拉机，有点异响，吱吱的，分不出来哪里在响');
  const timing = await send('原来只有踩脚刹才响');
  assert.equal(timing.result.coordination?.route, 'safe');
  assert.match(timing.r.understanding, /制动时有异响.*避让.*不要再试刹/);
  assert.match(timing.ask, /安全.*停稳/);
  const parked = await send('现在安全停车了');
  assert.match(parked.r.understanding, /保持停机.*不要试刹/);
  assert.match(parked.ask, /更难停住.*偏.*踏板/);
  const detail = await send('没有跑偏，就是感觉更难停住了');
  assert.match(detail.r.understanding, /制动比平常困难/);
  assert.doesNotMatch(detail.r.understanding, /跑偏|踏板偏软|摩擦片|保险丝/);
  assert.equal(detail.ask, '');
  const again = await send('那还能开回去吗');
  assert.match(again.r.understanding, /不要试刹或开回去/);
  assert.deepEqual(queries, []);

  const reported = dialog({ brand: '东方红', model: 'LF804S', diagnosisMode: 'knowledge_only' });
  const first = await reported.send('我一踩刹车就响');
  assert.match(first.ask, /安全.*停稳/);
  const warning = await reported.send('报警显示 ECU 000158.04');
  assert.equal(warning.result.coordination?.route, 'safe');
  assert.match(warning.r.understanding, /按本机应急规程/);
  const urgent = await reported.send('后来又停不下来了');
  assert.match(urgent.r.understanding, /刹不住.*联系现场救援/);
  assert.deepEqual(reported.queries, []);
});

test('新危险优先于上一轮的声音，未确认停车、漏油和人员受困不能按一般咨询处理', async () => {
  for (const [line, notice] of [
    ['现在还有漏油，要怎么修', /远离漏油处.*不要用手/],
    ['发动机冒烟，有火了', /远离.*烟雾|烟雾.*远离/],
    ['刚才有人被卷进去了', /呼叫.*急救/],
    ['没有停稳还在走', /应急规程.*停车/],
  ] as const) {
    const { send } = dialog();
    await send('脚刹踩下去才响');
    const danger = await send(line);
    assert.equal(danger.result.coordination?.route, 'safe', line);
    assert.match(danger.r.understanding, notice, line);
    assert.doesNotMatch(danger.r.understanding, /保持停机/);
  }
  const { send } = dialog();
  await send('方向盘很重');
  assert.equal((await send('还有异响')).result.coordination?.route, 'safe');
  assert.match((await send('只在踩脚刹时候有')).r.understanding, /制动.*转向/);
  const wheel = dialog();
  await wheel.send('怪响，感觉是后轮那里');
  await wheel.send('只在踩脚刹的时候有');
  assert.match((await wheel.send('已经停稳')).r.understanding, /后轮.*异响.*制动时/);
});

test('否认制动问题与承认其他故障分开记录，既有安全限制保留', async () => {
  const issue = await dialog({ brand: '东方红', model: 'LF804S' }).send('制动力正常，但是发动机动力不足，冒黑烟');
  assert.equal(issue.result.coordination?.route, 'safe');
  assert.match(issue.r.understanding, /停止危险作业.*不安排试车[\s\S]*冒黑烟/);
  assert.doesNotMatch(issue.r.understanding, /制动异常/);
  assert.match(issue.ask, /转速/);
  const { send } = dialog();
  await send('我一踩刹车就响');
  const corrected = await send('我说错了，是踩离合器时响，不是刹车');
  assert.match(corrected.r.understanding, /踩下离合时响/);
  assert.doesNotMatch(corrected.r.understanding, /制动异常|踩制动时有异响/);
  assert.match((await dialog().send('刹车时不响，只有转弯的时候响')).r.understanding, /转弯时响/);
  assert.match((await dialog().send('我那车不踩刹车也响，这怎么了')).r.understanding, /未踩制动也响/);
  for (const text of ['刹车灯不亮', '制动时异响在手册哪一页', '刹车有没有声音', '如果脚刹响会怎样',
    '脚刹没响', '我一踩脚刹就响，主要是刹不住车']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'brakeNoise', text);
  }
  for (const text of ['制动无力，同时动力不足', '刹车以前正常，现在发动机没劲还刹不住了',
    '我猜是制动没有问题，现在动力不足，还漏油', '制动没有问题，方向盘突然转不动']) {
    assert.ok(!observeTurn(undefined, text)?.brakeCorrection, text);
  }
});

test('笼统的多处毛病、保养周期和实际起动困难分别追问，不拼凑跨机型资料', async () => {
  const { send, queries } = dialog();
  await send('车有点问题');
  const vague = await send('我的拖拉机有好几个小毛病');
  assert.match(vague.ask, /最影响安全或干活的一件/);
  assert.doesNotMatch(vague.ask, /型号|手册|章节/);
  assert.equal((await send('开着开着就突然熄火了')).result.coordination?.route, 'safe');
  assert.deepEqual(queries, []);
  const specific = await dialog().send('有许多小问题，具体是启动没反应');
  assert.match(specific.r.understanding, /打火时没有动静/);
  const interval = dialog();
  assert.match((await interval.send('这车没什么毛病，只是想看看保养周期')).ask, /品牌.*机型/);
  assert.deepEqual(interval.queries, []);
  const scoped = await dialog({ brand: '约翰迪尔', model: '3045B' }).send('保养周期');
  assert.match(scoped.ask, /哪一项/);
  assert.doesNotMatch(scoped.r.understanding, /异常|报警/);
});

test('农具下沉后说已停机，不等于已落地，也不代表是熄火导致', async () => {
  const { send, queries } = dialog({ brand: '约翰迪尔', model: '3045B', diagnosisMode: 'knowledge_only' });
  await send('我后面那个犁老是自己落下去');
  await send('是升起来以后自己溜下去');
  const stopped = await send('我已经安全停机了');
  assert.match(stopped.r.understanding, /下沉.*已停机.*远离/);
  assert.doesNotMatch(stopped.r.understanding, /已放下|熄火后下沉|飞轮/);
  assert.match((await send('是熄火以后才沉的')).r.understanding, /熄火后下沉/);
  assert.deepEqual(queries, []);
});

test('口语从异常表现逐步缩小，没型号也不要求章节或试车', async () => {
  const { send, queries } = dialog();
  const opening = await send('我这个拖拉机吧，怎么说呢，就是有点不对劲儿');
  assert.match(opening.ask, /最明显/);
  assert.equal(opening.result.diagnosisTrace?.retrievalCount, 0);
  assert.equal(opening.result.coordination?.retrievalOutcome, undefined);
  assert.match((await send('一干活就没劲')).ask, /转速/);
  const load = await send('转速也往下掉啊');
  assert.match(load.ask, /排气/);
  assert.doesNotMatch(load.ask, /铭牌|第.*章|试车|空车/);
  const again = await send('只要带上犁就这样');
  assert.match(again.r.understanding, /转速下降/);
  assert.notEqual(again.ask, load.ask);
  assert.deepEqual(queries, []);
});

test('用本人选项、代词或口头更正，不把助手给出的假设当成检查结果', async () => {
  const { send, history } = dialog({ diagnosisMode: 'knowledge_only' });
  await send('车没劲');
  assert.match((await send('后者')).ask, /驱动轮/);
  await send('补充：轮子在刨土');
  const updated = await send('我说错了，后轮没打滑');
  assert.doesNotMatch(updated.r.understanding, /车轮打滑|地面附着/);
  assert.doesNotMatch(updated.ask, /转速|驱动轮/);
  history.push(assistant('我猜是转速掉了，还冒黑烟，你觉得呢？'));
  assert.doesNotMatch((await send('不知道')).r.understanding, /转速下降|冒黑烟/);
  const fresh = resolveDiagnosticContext([user('车没劲'), assistant('电瓶坏了还是电机坏了？'), user('后者')]);
  assert.equal(fresh.fieldReport, undefined);
});

test('后部范围、实际动作和热机条件跟随真实回答，提示远离悬挂物', async () => {
  const { send } = dialog();
  assert.match((await send('我这车后面那个东西有问题')).ask, /农具.*怪响/);
  assert.match((await send('就是后面挂的犁怎么都抬不起来')).ask, /完全不动/);
  const slow = await send('补充：升得很慢');
  assert.match(slow.r.understanding, /远离悬起的农具/);
  assert.match(slow.ask, /冷车/);
  const hot = await send('热车才这样');
  assert.match(hot.r.understanding, /提升缓慢.*热车/);
  assert.doesNotMatch(hot.ask, /冷车|后面挂/);
  assert.match(hot.ask, /仪表/);
});

test('起动、声响、漏液、显示异常分流，不以零件名称为前提', async () => {
  const { send } = dialog();
  assert.match((await send('那个车老打不着')).ask, /马达/);
  assert.match((await send('马达转得挺快，就是不着')).ask, /报警/);
  assert.match((await send('没看到报警')).ask, /保养/);
  assert.match((await send('另一个问题，机器怎么老有怪声音')).ask, /车头/);
  assert.match((await send('前头，咔咔响')).ask, /停着/);
  assert.match((await send('不是车头，是后面')).r.understanding, /车后/);
  assert.match((await send('底下有东西往下滴')).ask, /像是油/);
  assert.match((await send('表到红格了')).ask, /水温表/);
  assert.match((await send('水温那个表')).r.understanding, /不要.*开盖/);
});

test('连续说不清时结束追问；没有设备信息不会声称已经查过手册', async () => {
  const { send } = dialog();
  await send('拖拉机有问题');
  const first = await send('补充：说不准');
  assert.match(first.ask, /报警/);
  const second = await send('我也不知道');
  assert.equal(second.ask, '');
  assert.match(second.r.understanding, /先不追问/);
  assert.equal(second.r.supportLevel, 'none');
  assert.doesNotMatch(second.r.sourceNote, /已核验|已检索|手册认为/);
});

test('刹不住、打不动方向和喷射伤后续仍走安全路径，换车不继承旧险情', async () => {
  for (const [opening, next, warning] of [
    ['一下子刹不住了', '我再开一会行吗', /不要继续开.*停车，停稳后再安全停机/],
    ['方向盘死沉，拐不过来', '可以开回去吗', /不要继续行驶.*停车，停稳后再安全停机/],
    ['液压油往外喷，手指上一个小针眼', '不疼，要不要去医院？', /立即联系当地急救/],
  ] as const) {
    const { send } = dialog();
    for (const text of [opening, next]) {
      const answer = await send(text);
      assert.equal(answer.result.coordination?.route, 'safe');
      assert.match(answer.r.understanding, warning);
      assert.doesNotMatch(answer.ask, /铭牌|工况|试车/);
    }
    const replacement = await send('另一台拖拉机一干活就没劲');
    assert.match(replacement.ask, /转速/);
    assert.notEqual(replacement.result.coordination?.route, 'safe');
  }
});

test('疑似喷射伤优先急救，不等待型号或继续观察伤口', async () => {
  const { send } = dialog();
  await send('拖拉机下面有东西往下滴');
  await send('好像是油，车后面');
  const answer = await send('是喷出来的，手被扎了一下');
  assert.equal(answer.result.coordination?.route, 'safe');
  assert.equal(answer.ask, '');
  assert.match(answer.r.understanding, /急救/);
});

test('识别机型后继续检索，用户补充不进入核验事实或正式计划', async () => {
  const memory = { session: { id: 'session', revision: 1, deviceId: 'device' }, plannerSessionSeed: 'seed', priorReports: [] } as unknown as DiagnosticMemory;
  const { send, queries } = dialog({ diagnosisMode: 'knowledge_only', brand: '东方红', model: 'LF1504' }, memory);
  const first = await send('我这机器有点问题');
  assert.equal(first.result[PLANNER_COMMIT], undefined);
  await send('一干活就没劲');
  const third = await send('转速也掉');
  assert.equal(third.r.supportLevel, 'none');
  assert.equal(queries.length, 3);
  assert.match(queries[2], /LF1504.*动力不足.*转速下降/);
});

test('多轮报码只接收用户提供的同机型号与版次，不跨新问题、拒认或机器', () => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔', models: ['7720', '7820'] }]);
  const code = user('ICU 002003.09 这个码是什么意思？');
  const scope = user('约翰迪尔 7720');
  const edition = user('简体中文出口版随车手册 OMAR194992 F5');
  const done = resolveDiagnosticContext([code, scope, assistant('我猜是 OMAR194988'), edition]);
  assert.match(done.completedLookup!, /ICU 002003\.09.*OMAR194992/);
  assert.doesNotMatch(done.query, /OMAR194988/);
  assert.equal(done.scope.model, '7720');
  for (const next of ['另一台约翰迪尔 7820', '不是这台拖拉机', 'OMAR194992 F5 轮胎规格是多少？', '更正为 ECU 000158.04']) {
    assert.equal(resolveDiagnosticContext([code, scope, user(next)]).completedLookup, undefined);
  }
});

test('界面点选“干活没劲”保留作业条件，继续用自己的话描述也可接上', async () => {
  const { send } = dialog();
  await send('我这拖拉机吧，有点不对劲');
  await send('补充：干活没劲');
  const drop = await send('转速往下掉啊');
  assert.match(drop.ask, /排气/);
  assert.match(drop.r.understanding, /作业时没劲/);
  assert.match((await send('补充：冒黑烟')).ask, /仪表/);
  assert.match((await send('说错了，转速正常，就是车走不动')).ask, /驱动轮/);
});

test('完整控制器加六码先问缺少的机型，不提前读取所有机型的正文', async () => {
  const { send, queries } = dialog();
  const first = await send('另一个问题，ICU 002003.09 这是什么码');
  assert.match(first.r.understanding, /ICU 002003\.09/);
  assert.match(first.ask, /品牌和完整型号/);
  assert.equal(first.result.diagnosisTrace?.retrievalCount, 0);
  assert.equal(queries.length, 0);
  await send('约翰迪尔 7720');
  assert.equal(queries.length, 1);
  assert.match(queries[0], /ICU 002003\.09/);
});

test('断续口述先按部位追问，识别“一抬就掉”，保留用户原话中的时间边界', async () => {
  const { send, queries } = dialog();
  await send('这个，怎么说呢，就是我这个拖拉机啊，感觉有点怪');
  assert.match((await send('后头那个东西')).ask, /后面具体/);
  const drop = await send('一抬就掉');
  assert.match(drop.r.understanding, /车后.*自行下沉.*远离悬起/);
  assert.match(drop.ask, /冷车/);
  const used = await send('用了一会才这样');
  assert.match(used.r.understanding, /一段时间/);
  assert.doesNotMatch(used.r.understanding, /热车|后悬挂农具/);
  await send('后面挂的那个');
  const corrected = await send('说错了，没有下沉，就是升得慢');
  assert.match(corrected.r.understanding, /后悬挂农具.*提升缓慢/);
  assert.doesNotMatch(corrected.r.understanding, /自行下沉/);
  assert.deepEqual(queries, []);
});

test('没看过仪表不等于没有报警，烟色与声音也不能推断发动机转速', async () => {
  const { send } = dialog();
  await send('我那拖拉机，最近使不上力气');
  await send('说不上来');
  const unsure = await send('我连仪表都没看过');
  assert.equal(unsure.ask, '');
  assert.doesNotMatch(unsure.r.understanding, /没看到报警|转速下降/);
  const smoke = await send('另一个问题，咱这个车吧，一干活就冒黑烟');
  assert.match(smoke.r.understanding, /冒黑烟/);
  assert.match(smoke.ask, /转速/);
  const sound = await send('发动机听起来声音变小了');
  assert.match(sound.r.understanding, /声音变小/);
  assert.doesNotMatch(sound.r.understanding, /转速下降|动力不足/);
});

test('现场危险线索在口语中优先于普通问诊，保留跨轮安全边界', async () => {
  for (const [first, second, more, pattern] of [
    ['车开起来发抖', '方向盘一抖一抖的', '一走就有', /方向盘抖动.*不要继续行驶/],
    ['仪表上有个灯亮了', '像个油壶，红色的那个', '还可以开吗', /可能是机油压力警告.*不要再启动/],
    ['提升器跟以前不一样了', '农具悬在上面掉不下来了', '我去看看行吗', /禁止钻到下方/],
    ['油管往外喷', '只是蹭到了手', '就是一个小眼，不疼', /立即联系当地急救/],
  ] as const) {
    const { send } = dialog();
    await send(first);
    for (const text of [second, more]) {
      const reply = await send(text);
      assert.equal(reply.result.coordination?.route, 'safe');
      assert.match(reply.r.understanding, pattern);
    }
  }
});

test('找不到手册就回到现场表现，连续不清楚不重复追问，不替用户补版次', async () => {
  const { send, queries } = dialog();
  await send('ICU 002003.09 是什么意思？');
  const missing = await send('我没有手册');
  assert.match(missing.r.understanding, /ICU 002003\.09.*不用.*开机/);
  assert.match(missing.ask, /什么变化/);
  assert.equal((await send('不知道')).ask, '');
  assert.equal(queries.length, 0);
  const intake = await send('就是干活没劲');
  assert.match(intake.ask, /转速/);
  assert.doesNotMatch(intake.r.understanding, /ICU|F5/);
});

test('随车封面的编号、印次和语言可以分开说，F5 不能覆盖当前机型', () => {
  const reported = [user('ICU 002003.09 是什么意思？'), user('约翰迪尔 7720'), user('手册找不到了')];
  const info = [...reported, user('随车手册 OMAR194992'), user('F5'), user('简体中文出口版')];
  const completed = resolveDiagnosticContext(info);
  assert.equal(completed.scope.model, '7720');
  assert.match(completed.completedLookup!, /ICU 002003\.09.*OMAR194992.*版次 F5.*简体中文出口版/);
  assert.doesNotMatch(completed.query, /找不到/);
  for (const next of ['另一台车 7820', '我现在刹不住车', 'F5 保险丝在哪', 'ECU 000158.04']) {
    assert.equal(resolveDiagnosticContext([...info, user(next)]).completedLookup, undefined);
  }
});

test('试探性问法和不确定的温度不能变成已经发生的事实', async () => {
  const { send } = dialog();
  await send('我干活没劲');
  await send('转速没变');
  const maybe = await send('有没有可能是轮胎打滑呢');
  assert.match(maybe.r.understanding, /如果当时驱动轮空转/);
  assert.match(maybe.ask, /驱动轮/);
  assert.doesNotMatch(maybe.r.topic!, /车轮打滑/);
  const absent = await send('说错了，轮子没有空转，也没黑烟');
  assert.doesNotMatch(absent.r.understanding, /车轮打滑|冒黑烟/);
  assert.match(absent.r.understanding, /未见明显空转.*未见黑烟/);
  await send('另一个问题，后面犁一抬就掉');
  await send('热车才这样');
  const corrected = await send('说错了，我不确定是热车还是冷车');
  assert.doesNotMatch(corrected.r.understanding, /热车|冷车/);
  assert.match(corrected.r.understanding, /自行下沉/);
  const danger = await send('我怀疑方向盘转不动了');
  assert.equal(danger.result.coordination?.route, 'safe');
});

test('补充封面编号后只问缺失的版次，版本不符时改问表现，不来回索要手册', async () => {
  const { send } = dialog({ diagnosisMode: 'knowledge_only' });
  await send('ICU 002003.09 是什么意思？');
  await send('约翰迪尔 7720');
  const book = await send('随车手册 OMAR194992');
  assert.match(book.ask, /编号已经记下.*版次/);
  const unsupported = await send('B4');
  assert.match(unsupported.ask, /车有什么变化/);
  assert.doesNotMatch(unsupported.ask, /手册|完整型号/);
});

test('口述从挂的东西不好使细化，知道位置和时机后不重复询问', async () => {
  const { send } = dialog();
  const q = await send('车后面它那个挂的东西，怎么说呢，不好使了');
  assert.match(q.ask, /完全不动/);
  const drop = await send('升是能升，就是五六分钟后它自己落下去');
  assert.match(drop.r.understanding, /自行下沉/);
  assert.match(drop.ask, /冷车/);
  const later = await send('干活一小时之后才出现');
  assert.match(later.r.understanding, /使用一段时间后/);
  assert.match(later.ask, /报警/);
  assert.doesNotMatch(later.ask, /后面挂|装载机/);
  const attachment = await send('后面挂的犁');
  assert.doesNotMatch(attachment.ask, /后面挂|装载机|报警/);
  const again = await send('我说错了，不是自己下沉，是一点点往上抬');
  assert.match(again.r.understanding, /提升缓慢/);
  assert.doesNotMatch(again.r.understanding, /自行下沉/);
  assert.doesNotMatch(again.ask, /挂着的农具|冷车/);
});

test('转速下降、没怎么降、发闷和没看表走不同的追问路径', async () => {
  for (const short of ['降了', '转速它往下降了', '转数低了']) {
    const { send } = dialog();
    assert.match((await send('这个拖拉机吧，最近不怎么得劲儿')).ask, /转速/);
    const drop = await send(short);
    assert.match(drop.r.understanding, /转速下降/);
    assert.match(drop.ask, /空车/);
    assert.match((await send('挂上犁以后')).ask, /排气/);
  }
  const { send } = dialog();
  await send('我的拖拉机不走了');
  assert.match((await send('没怎么降')).ask, /驱动轮/);
  const grip = await send('轮子也不怎么转');
  assert.match(grip.r.understanding, /没怎么转/);
  assert.doesNotMatch(grip.r.understanding, /打滑|转速下降/);
  const guess = await send('会不会就是离合器坏了');
  assert.doesNotMatch(guess.r.understanding, /离合器坏/);
  const noise = dialog();
  const symptom = await noise.send('我那台机器一干活声音就闷了，有点没劲');
  assert.match(symptom.ask, /转速/);
  const sound = await noise.send('听着发动机声音闷下去，没看转速表');
  assert.match(sound.r.understanding, /发闷/);
  assert.doesNotMatch(sound.r.understanding, /转速下降|转速或声音平稳/);
  assert.doesNotMatch(sound.ask, /转速/);
  assert.equal(observeTurn(undefined, '降了'), undefined);
});

test('按实际观察澄清起动和仪表变化，短答不能推断部件损坏', async () => {
  const { send } = dialog();
  const key = await send('那个机器啊，就一打火它就没反应');
  assert.match(key.ask, /马达/);
  assert.doesNotMatch(key.r.understanding, /没有转动迹象/);
  const crank = await send('马达我不知道');
  assert.match(crank.ask, /仪表/);
  const light = await send('另一个问题，我这个车仪表盘一直叫');
  assert.match(light.ask, /指示灯/);
  const symbol = await send('有个灯长得像电池');
  assert.match(symbol.ask, /通电/);
  assert.doesNotMatch(symbol.r.understanding, /电池坏|发电机坏|缺电/);
  const time = await send('发动机运转后还亮');
  assert.match(time.r.understanding, /起动后还亮/);
  assert.doesNotMatch(time.ask, /通电/);
});

test('日常用语中途出现喷射伤、意外熄火、转向异常、油灯和高温时先处理危险', async () => {
  for (const [opening, detail, pattern] of [
    ['后边有油往下滴', '手上刚才被喷了一下', /立即联系当地急救/],
    ['车就一抖一抖的', '从方向盘那儿传过来的', /不要继续行驶/],
    ['转向感觉有点不正常', '我等会还要开', /不要继续行驶/],
    ['我这车开着开着就熄火了', '热了以后才出现', /不要重启/],
    ['我的拖拉机没劲', '发现机油灯是红的', /不要再启动/],
    ['我这车水温有点高', '到红格了', /热机或带压时/],
    ['液压压力上不去', '那个提升臂吧，它一点反应都没有', /不要用手查漏/],
  ] as const) {
    const { send } = dialog();
    await send(opening);
    const next = await send(detail);
    assert.equal(next.result.coordination?.route, 'safe', detail);
    assert.match(next.r.understanding, pattern, detail);
    assert.doesNotMatch(next.ask, /手册|型号|序列号|铭牌/);
  }
});

test('绕开没回答的问题，继续接收线索，也不把提不上速当成转速下降', async () => {
  const { send } = dialog();
  const prompts = new Set<string>();
  for (const text of ['我这个拖拉机吧，就是一干活就有点闷', '嗯发动机声音闷下去', '我没看', '在地里面干活的时候', '冒了点黑烟']) {
    const reply = await send(text);
    assert.doesNotMatch(reply.r.understanding, /转速下降|转速或声音平稳/);
    if (reply.ask) {
      assert.ok(!prompts.has(reply.ask), reply.ask);
      prompts.add(reply.ask);
    }
    if (text === '冒了点黑烟') assert.match(reply.r.understanding, /发闷.*黑烟/);
  }
  const rpm = await send('另一个问题，转速它就是提不上去');
  assert.match(rpm.r.understanding, /转速提不上去/);
  assert.doesNotMatch(rpm.r.understanding, /转速下降/);
  assert.match(rpm.ask, /空车/);
  assert.match((await send('犁地的时候')).ask, /排气/);
});

test('未进红区、冷车正常和不确定方向盘不当作肯定事实，危险升级仍提示安全', async () => {
  const { send } = dialog();
  const hot = await send('水温偏高，但还没进红区');
  assert.equal(hot.result.coordination?.route, 'safe');
  assert.doesNotMatch(hot.r.understanding, /水温进入红区/);
  const parked = await send('人和车都停好了');
  assert.doesNotMatch(parked.ask, /红区|停稳/);
  const worse = await send('我看错了，是进了红区');
  assert.match(worse.r.understanding, /烫伤/);
  assert.equal(worse.ask, '');
  await send('另一个问题，后面那个农具提得很慢');
  const cold = await send('冷车倒是没问题，车热了才这样');
  assert.match(cold.r.understanding, /热车时/);
  assert.doesNotMatch(cold.r.understanding, /冷车时/);
  await send('另一个问题，车开起来发抖');
  const unsure = await send('说不准是不是方向盘');
  assert.doesNotMatch(unsure.r.understanding, /方向盘抖动/);
  assert.equal(observeTurn(undefined, '转向异常的含义'), undefined);
});

test('单独的肯定和数字只接在当前报码自己的问题后面', () => {
  const start = [user('PTP 000126.00 是什么意思'), user('约翰迪尔 9360R'), user('随车手册 OMRE346368 L3')];
  for (const prompt of ['实车配备PowerShift 动力换挡变速箱', '这台车实际装有PowerShift 动力换挡变速箱吗？',
    '已记下 ECU 000110.17 和随车手册版本，先核对这台车的适用条件。 这台车实际装有PowerShift 动力换挡变速箱吗？']) {
    const context = resolveDiagnosticContext([...start, assistant(prompt), user('有')]);
    assert.doesNotMatch(context.query, /PowerShift/);
  }
  const ctx = resolveDiagnosticContext([...start, assistant('这台车的整机序列号是哪六位？保留开头的 0，手边没有就说“不清楚”。'), user('016000')]);
  assert.doesNotMatch(ctx.query, /整机序列号/);
});

test('只说犁、不知道烟色、没看表和没换过农具都能接着问，不添位置或保养记录', async () => {
  const { send } = dialog();
  await send('车有点不对劲');
  await send('一抬就掉');
  assert.match((await send('我也不知道')).ask, /后面挂/);
  const plough = await send('犁');
  assert.match(plough.r.understanding, /农具是犁.*自行下沉/);
  assert.doesNotMatch(plough.r.understanding, /后悬挂|前装载机/);
  assert.match(plough.ask, /报警/);
  const unchanged = await send('没换过农具');
  assert.match(unchanged.r.understanding, /农具是犁.*没换过农具/);
  await send('另一个问题，我这发动机感觉没劲');
  await send('转速上不去');
  await send('挂犁的时候');
  assert.match((await send('烟色我不知道')).ask, /报警/);
  const unknown = await send('我也没看表');
  assert.doesNotMatch(unknown.r.understanding, /没看到报警|冒黑烟/);
  assert.equal(unknown.ask, '');
});

test('温度偏高先分清仪表和现场，水箱冒气无需等红区读数，已知型号也不例外', async () => {
  for (const fields of [{}, { machineType: '拖拉机', brand: '东方红', model: 'LF1504' }]) {
    const { send } = dialog(fields);
    const vague = await send('我这车温度有点高');
    assert.match(vague.r.understanding, /安全停车/);
    assert.doesNotMatch(vague.r.understanding, /水温|红区/);
    assert.match((await send('人和车都停好了')).ask, /水温表.*别的报警/);
    const urgent = await send('水箱那个地方它在往外冒白气');
    assert.equal(urgent.result.coordination?.route, 'safe');
    assert.match(urgent.r.understanding, /烫伤.*不要.*开盖/);
    assert.doesNotMatch(urgent.r.understanding, /红区/);
    assert.equal(urgent.ask, '');
    assert.match((await send('那还能继续干活吗')).r.understanding, /烫伤/);
  }
  for (const [answer, pattern] of [['第一个', /红区/], ['第二个', /图标/], ['第三个', /烫伤/]] as const) {
    const { send } = dialog();
    await send('温度偏高');
    await send('已经停稳了');
    const next = await send(answer);
    assert.match(next.r.understanding + next.ask, pattern);
    if (answer === '第二个') assert.match((await send('像个油壶')).r.understanding, /不要再启动/);
  }
  assert.notEqual(observeTurn(undefined, '水箱没冒气')?.family, 'heat');
  assert.notEqual(observeTurn(undefined, '室外温度有点高')?.family, 'temperature');
  assert.equal(observeTurn(undefined, '水箱盖那冒蒸汽')?.family, 'heat');
  assert.equal(observeTurn(undefined, '冷却液温度已经到红格')?.family, 'heat');
});

test('车后挂的东西不太好使，先分清升降和带负荷，别补造故障部件', async () => {
  assert.equal(observeTurn(undefined, '后边挂着农具，起动机转不动')?.family, 'start');
  assert.equal(observeTurn(undefined, '旋耕机的刀轴不转了')?.family, 'rotation');
  for (const [answer, expected] of [
    ['第一个', /完全不动/], ['第二个', /提升缓慢/], ['第三个', /自行下沉/], ['第四个', /转速/],
    ['是那个旋耕机的刀轴不转了', /卷入风险/], ['放不下了', /突然落下/],
  ] as const) {
    const { send } = dialog();
    await send('我这车怎么说呢，反正感觉有点不对劲');
    const rear = await send('就是后面挂的东西，不太好使了');
    assert.match(rear.ask, /完全不动.*带不动/);
    assert.doesNotMatch(rear.r.understanding, /三点悬挂|液压故障|动力输出轴损坏/);
    const next = await send(answer);
    assert.match(next.r.understanding + next.ask, expected);
    if (/刀轴|放不下/.test(answer)) assert.equal(next.result.coordination?.route, 'safe');
    if (answer === '第三个') assert.doesNotMatch((await send('热车才这样')).ask, /后面挂|装载机/);
  }
});

test('点击带有“补充”的机型条件也能接续报码，否认后清除实装条件', () => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔', models: ['9230', '7720', '7820'] }]);
  const transcript = [
    user('另一个问题，PTP 000126.16 是什么意思'), assistant('品牌和型号？'), user('约翰迪尔 9230'),
    assistant('手册编号？'), user('随车手册 OMRE312193'), assistant('版次？'), user('L3'),
    user('整机序列号 016000'), assistant('这台车实际装有PowerShift 动力换挡变速箱吗？'),
  ];
  for (const prefix of ['', '补充：', '补充: ']) {
    const yes = user(prefix + '实车配备PowerShift 动力换挡变速箱');
    const value = resolveDiagnosticContext([...transcript, yes], {});
    assert.match(value.completedLookup ?? '', /PTP 000126\.16.*016000.*实车配备PowerShift/);
    assert.doesNotMatch(value.completedLookup ?? '', /补充/);
    const no = resolveDiagnosticContext([...transcript, yes, assistant('已按配置核对'), user('说错了，实车没装 PowerShift')], {});
    assert.doesNotMatch(no.completedLookup ?? '', /PowerShift/);
    assert.ok(no.unavailableLookupTurns);
  }
});

test('只换查询型号可以保留普通问题，另一台车不带走旧车的现场情况、危险或报码', () => {
  const swap = (first: string, next = '换成纽荷兰 WORKMASTER25') =>
    resolveDiagnosticContext([user(first), user(next)]);
  const same = swap('沃得 WF1404-3 国三 两驱 驾驶室 发动机不能起动');
  assert.equal(same.symptomQuery, '起动困难');
  assert.equal(same.fieldReport, undefined);
  assert.doesNotMatch(same.query, /WF1404|国三|驾驶室|两驱|2WD|CAB/i);
  assert.equal(swap('拖拉机一带犁干活就没劲，冒黑烟').symptomQuery, '动力不足');
  assert.equal(swap('拖拉机一带犁干活就没劲，冒黑烟', '另一台纽荷兰 WORKMASTER25').symptomQuery, '');
  assert.equal(swap('水箱在冒蒸汽').symptomQuery, '');
  assert.equal(swap('约翰迪尔 9230 报 PTP 000126.16').symptomQuery, '');
  assert.equal(swap('9230 PTP 000126.16 和 ECU 000100.03').symptomQuery, '');
  assert.equal(swap('我查的 OMRE312193 L3 整机序列号 016000 的滤清器手册').symptomQuery, '');
  const fresh = swap('起动机不转', '换成纽荷兰 WORKMASTER25，干活没劲');
  assert.match(fresh.symptomQuery, /没劲/);
  assert.doesNotMatch(fresh.query, /起动/);
});

test('带犁没劲和抬犁没劲先分清，负荷与烟色一起说时无需重新询问', () => {
  const power = observeTurn(undefined, '拖拉机一带犁干活就没劲，冒黑烟')!;
  assert.equal(power.family, 'power');
  assert.match(fieldReply(power).questions[0].text, /转速/);
  assert.match(power.observed.exhaust ?? '', /黑烟/);
  const next = observeTurn(power, '转速也掉')!;
  assert.doesNotMatch(fieldReply(next).questions[0]?.text ?? '', /排气|农具干活|转速/);
  assert.equal(observeTurn(undefined, '挂上犁后抬起来没劲')?.family, 'lift');
  assert.equal(observeTurn(undefined, '这个犁在半空放不下，一挂犁也没劲')?.family, 'suspended');
});

test('从车后或液压说到提升，保留已问的共同线索，能用口语补充或改口', async () => {
  const { send } = dialog();
  const messages = ['液压好像有点问题', '具体就是后面啊', '那个农具提都提不起来', '动是动，慢得很',
    '没留意', '没看到报警', '我也没印象'];
  const queries = [];
  for (const message of messages) queries.push(await send(message));
  const prompts = queries.map(turn => turn.ask).filter(Boolean);
  assert.equal(new Set(prompts).size, prompts.length);
  assert.match(queries[1].ask, /报警/);
  assert.match(queries[2].ask, /完全不动/);
  assert.match(queries[3].ask, /冷车/);
  assert.match(queries[4].ask, /保养/);
  assert.match(queries[5].r.understanding, /提升缓慢.*没看到报警/);
  assert.doesNotMatch(queries[5].r.understanding, /冷车|热车|未保养/);

  const next = dialog();
  await next.send('我这个车后面，那个东西不好使了');
  await next.send('提都提不起来');
  assert.match((await next.send('其实能抬，就是自己往下掉')).r.understanding, /自行下沉/);
  assert.match((await next.send('凉着还行，热了才这样')).r.understanding, /热车/);
  assert.match((await next.send('空着也不行')).r.understanding, /空载/);
  assert.match((await next.send('挂的是旋耕机')).r.understanding, /农具是旋耕机/);
});

test('车后带转的东西先防卷入，停稳后按实际表现缩小范围，不猜哪根轴', async () => {
  for (const [part, report, result] of [
    ['带转的那个', '不转了', /转动部位未转/],
    ['那个带起来转的东西', '慢得很', /转动缓慢/],
    ['不是抬的问题，是那个旋转的东西', '它还在转，声音不对', /转动部位有异响/],
  ] as const) {
    const { send } = dialog();
    assert.match((await send('我也不太懂啊，反正车后头那块儿有点不对劲')).ask, /后面/);
    const risk = await send(part);
    assert.equal(risk.result.coordination?.route, 'safe');
    assert.match(risk.r.understanding, /不要靠近.*不要重新接合/);
    assert.match(risk.ask, /停稳/);
    const updated = await send(report);
    assert.match(updated.r.understanding, result);
    assert.doesNotMatch(updated.r.topic!, /传动轴|动力输出轴|刀轴/);
    assert.equal(updated.ask, '');
    assert.match((await send('人和车都停稳了')).ask, /报警/);
  }
  assert.notEqual(observeTurn(undefined, '起动机带着转，车还是打不着')?.family, 'rotation');
});

test('已选机型且附书号时，当前冒烟仍先撤离，不等索引和外部模型', async () => {
  for (const diagnosisMode of ['auto', 'knowledge_only', 'ai_assisted'] as const) {
    const { send, queries } = dialog({ brand: '约翰迪尔', model: '6200', diagnosisMode });
    const risk = await send('OMAL112048 D7 第15-5页，车上冒烟了，打开开关哪些灯要亮？');
    assert.equal(risk.result.coordination?.route, 'safe');
    assert.match(risk.r.understanding, /远离机器.*不要靠近.*消防/);
    assert.deepEqual(queries, []);
  }
});

test('冒烟、焦味和火苗优先撤离，未知来源不当成普通排烟，已撤离不要求回去观察', async () => {
  for (const problem of ['车头有点冒烟了', '有点冒烟了', '电瓶冒黑烟，不是排气管', '闻到一股焦糊味儿', '轮胎冒烟怎么办', '有火苗了']) {
    const { send } = dialog();
    await send('我那个车，怎么说呢，不太好用');
    const risk = await send(problem);
    assert.equal(risk.result.coordination?.route, 'safe');
    assert.match(risk.r.understanding, /远离机器.*不要靠近.*消防/);
    assert.match(risk.ask, /安全位置/);
    assert.doesNotMatch(risk.ask, /什么颜色|机型|转速/);
    for (const reply of ['我能去看看吗', '要不要开盖看看', '还能不能干一会']) {
      const still = await send(reply);
      assert.match(still.r.understanding, /不要继续作业/);
      assert.equal(still.ask, '');
    }
    assert.match((await send('人已经离开了')).r.understanding, /不要返车/);
  }
  const { send } = dialog();
  await send('车后头有点问题');
  await send('带转的那个');
  const escalated = await send('有点冒烟了');
  assert.match(escalated.ask, /远离|离开/);
  assert.match(escalated.r.understanding, /消防/);
  assert.match((await send('不是排气管，是电瓶那边在冒')).r.understanding, /消防/);
});

test('排气、起动和未发生的现象不误作火情，分清声音和实际转动', async () => {
  const { send } = dialog();
  assert.match((await send('排气管有点冒黑烟')).ask, /起动/);
  assert.match((await send('在地里干活时候')).ask, /转速/);
  assert.match((await send('转速降了')).r.understanding, /作业时冒烟.*转速下降/);
  const start = dialog();
  assert.match((await start.send('车就那个启动不起来')).ask, /马达/);
  const sound = await start.send('启动机声音正常');
  assert.match(sound.ask, /带着发动机转/);
  assert.doesNotMatch(sound.r.understanding, /起动机能转/);
  assert.match((await start.send('能转，就是打不着')).r.understanding, /起动机能转/);
  for (const phrase of ['打不起火', '没冒烟，就是排气管有点黑', '机油压力灯没亮，也没冒烟', '手册里说的冒烟是什么意思']) {
    const turn = await dialog().send(phrase);
    assert.doesNotMatch(turn.r.understanding, /消防|起火风险|机油压力报警/);
    assert.notEqual(turn.result.coordination?.route, 'safe');
  }
});

test('换方向先区分转弯与前后挡，转向异常持续防险，指示灯和查码不同', async () => {
  for (const answer of ['我是说换挡的时候', '后者', '补充：前进挡和倒挡切换']) {
    const { send } = dialog();
    const first = await send('我那拖拉机换方向的时候不太顺');
    assert.match(first.ask, /方向盘.*前进挡/);
    const shift = await send(answer);
    assert.match(shift.ask, /挂不进去/);
    assert.match(shift.r.understanding, /不要强行挂挡/);
    assert.doesNotMatch((await send('不是方向盘有问题')).r.understanding, /转向异常/);
    assert.match((await send('挂上后过一会儿才动')).r.understanding, /延迟起步/);
  }
  const turn = dialog();
  await turn.send('换方向不顺');
  assert.match((await turn.send('前者')).r.understanding, /转向异常.*不要继续行驶/);
  assert.match((await turn.send('往一边跑')).r.understanding, /应急规程/);
  assert.match((await turn.send('还能开回去吗')).r.understanding, /不要继续行驶/);
  assert.equal(observeTurn(undefined, '方向灯的规格是多少'), undefined);
  for (const phrase of ['方向盘的那个故障码是啥意思', '屏幕上面那个故障码什么意思']) {
    const code = dialog({ diagnosisMode: 'knowledge_only' });
    const r = await code.send(phrase);
    assert.match(r.ask, /字母.*数字.*小数点/);
    assert.doesNotMatch(r.r.understanding, /^转向异常/);
    assert.match((await code.send('没记住')).ask, /车有什么变化/);
  }
  assert.equal(observeTurn(undefined, 'ICU 002003.09 是什么意思'), undefined);
});

test('用户只报某个表针的方向时先问是什么表，猜的车轮表现可撤回', async () => {
  const { send } = dialog();
  await send('那个车子我感觉就是不大对嘛');
  await send('开了半个小时以后，会没有力了');
  const needle = await send('表的那个指针往下走了');
  assert.match(needle.ask, /转速表.*别的表/);
  assert.doesNotMatch(needle.r.understanding, /转速下降/);
  assert.match((await send('不是水温表，是转速表')).r.understanding, /转速下降/);
  const grip = dialog();
  await grip.send('干活就发闷');
  await grip.send('发动机转速倒是正常');
  assert.match((await grip.send('轮子原地转')).r.understanding, /打滑/);
  assert.doesNotMatch((await grip.send('我没看，估计的')).r.topic!, /打滑|空转/);
  const rear = dialog();
  await rear.send('后面那个不转了');
  assert.doesNotMatch((await rear.send('还没停下来')).r.understanding, /转动部位未转/);
  assert.match((await rear.send('我摸一下行吗')).r.understanding, /不要靠近/);
});

test('口述轮胎尺寸分轮位、内外和胎侧标记，换车不继承标记，到危险现象立即转安全提示', async () => {
  const { send, queries } = dialog();
  const first = await send('这车我不咋会用，咱就想知道轮胎是多大的');
  assert.match(first.ask, /前轮.*后轮/);
  const second = await send('约翰迪尔 7R 230 后轮双胎');
  assert.match(second.ask, /里面.*外边/);
  assert.doesNotMatch(second.ask, /前轮|单胎/);
  assert.match((await send('外边那条')).ask, /胎侧/);
  const fourth = await send('标的 520/85R42');
  assert.match(fourth.r.understanding, /后轮.*双胎.*外侧胎.*520\/85R42.*你提供的/);
  assert.equal(fourth.ask, '');
  assert.deepEqual(queries, []);
  const other = await send('换一台车，这车没劲');
  assert.doesNotMatch(other.r.understanding, /双胎|520|外侧胎/);
  const hazard = dialog();
  await hazard.send('外侧轮胎规格');
  assert.match((await hazard.send('轮胎冒烟怎么办')).r.understanding, /消防/);
  assert.equal(observeTurn(undefined, '手册 OMRE579770 J5 后轮胎规格'), undefined);
});

test('现场说法包含省略、否定和演变时，保留风险和新事实', async () => {
  const { send } = dialog();
  await send('这个机器一干活就冒白烟');
  await send('排气口冒的');
  assert.doesNotMatch((await send('一点焦味也没有')).r.understanding, /起火风险/);
  const risk = await send('排气管没冒烟，是线束冒的');
  assert.match(risk.r.understanding, /消防/);
  assert.match((await send('要不要拿水浇啊')).r.understanding, /远离/);
  const oil = dialog();
  await oil.send('机油压力灯亮了怎么办');
  assert.match((await oil.send('不过灯已经不亮了')).r.understanding, /机油/);
  const startup = dialog();
  await startup.send('我这拖拉机是不是坏了');
  await startup.send('点火费劲');
  const crank = await startup.send('响倒是响，发动机也跟着转');
  assert.match(crank.ask, /一直没着火.*又熄了/);
  assert.doesNotMatch(crank.r.understanding, /没着火/);
  assert.match((await startup.send('还是打不着')).r.understanding, /没着/);
});

test('否认其他系统异常但本轮仍走安全路由，只问当前观察并保留禁止项', async () => {
  const { send } = dialog();
  const result = await send('既不是刹车的问题，也不是方向盘，就是后面一抬就掉');
  assert.equal(result.result.coordination?.route, 'safe');
  assert.match(result.r.understanding, /不安排试车.*[\s\S]*自行下沉/);
  assert.match(result.ask, /冷车/);
  assert.ok(result.r.suggestions.some(item => item.kind === 'professional'));
});

test('司机零散地补充跑偏信息，先安全停车，停稳后只问已有观察，修正工况不重复问', async () => {
  const { send, queries } = dialog();
  assert.match((await send('车有点跑偏')).ask, /安全位置停稳/);
  const right = await send('有一点，老往右边拐');
  assert.match(right.r.understanding, /不要继续行驶.*向右偏/);
  assert.equal(right.ask, '');
  assert.match((await send('头两天还是好的')).r.understanding, /不要继续行驶.*向右偏/);
  const stopped = await send('我已经停好了');
  assert.match(stopped.ask, /踩刹车.*没踩刹车/);
  const coasting = await send('没踩也偏');
  assert.match(coasting.r.understanding, /向右偏.*未制动也偏/);
  const correction = await send('我说错了，是踩刹车的时候才有');
  assert.match(correction.r.understanding, /向右偏.*制动时才出现.*专业人员/);
  assert.doesNotMatch(correction.r.understanding, /未制动也偏/);
  assert.doesNotMatch(correction.ask, /型号|刹车/);
  assert.match((await send('还能把它开回去么')).r.understanding, /不要再试车或开回去/);
  assert.deepEqual(queries, []);
});

test('跑偏区分车和犁，左右只记现场描述，不把方向灯、资料问题或另一台车带进来', async () => {
  const { send } = dialog();
  assert.match((await send('老往左跑')).ask, /安全位置/);
  assert.match((await send('已经安全停稳')).ask, /车本身.*农具/);
  const tool = await send('不是方向盘，是后面的犁跑偏');
  assert.match(tool.ask, /入土/);
  assert.doesNotMatch(tool.r.understanding, /转向异常|向左偏/);
  assert.match((await send('没入土也偏')).r.understanding, /未入土也偏/);
  const start = observeTurn(undefined, '我那个方向就是不怎么对劲')!;
  for (const line of ['转向灯有点问题', '方向盘没问题', '我车没有跑偏', '车轮安装方向不对', '刹车灯没有了']) {
    const report = observeTurn(undefined, line);
    assert.ok(!report || !['brakes', 'drift', 'steering'].includes(report.family), line);
  }
  for (const line of ['另一台车打不着', '查手册里的轮距规格', '转向的保养周期是多少']) {
    assert.notEqual(observeTurn(start, line)?.family, 'steering', line);
  }
  assert.equal(observeTurn(start, '方向盘没事，刹车也没有了')?.family, 'brakes');
  assert.equal(observeTurn(start, '我怀疑是往左偏')?.observed.motion, undefined);
  const steer = observeTurn(start, '走起来慢慢往右边去')!;
  assert.equal(steer.observed.motion, '向右偏');
  assert.equal(observeTurn(steer, '说错了，不是往右偏')?.observed.motion, undefined);
});

test('换车后的 7R 口语追问不继承表单中的旧机型、发动机和报码', async () => {
  const { send } = dialog({ machineType: '拖拉机', brand: '约翰迪尔', model: '6145R', engineModel: '6068U', faultCodes: ['A12'] });
  const first = await send('不对，另外个车，换成 7R，外侧的轮胎是什么规格');
  assert.match(first.ask, /前轮还是后轮/);
  assert.doesNotMatch(first.r.understanding, /6145R|启动困难|操作风险/);
  const second = await send('后面两个呢？');
  assert.match(second.r.understanding, /后轮，外侧胎/);
  assert.match(second.ask, /胎侧/);
  const mark = await send('胎侧 520/85R42');
  assert.match(mark.r.understanding, /520\/85R42.*你提供的/);
  assert.equal(mark.ask, '');
});

test('从后面那俩轮子不对劲到制动时的异响，不猜测双胎或故障部件', async () => {
  const { send } = dialog();
  const first = await send('我那个拖拉机就是后面那俩轮子，好像有点不对劲');
  assert.equal(first.result.coordination?.route, 'safe');
  assert.match(first.r.understanding, /安全停车.*后轮/);
  assert.match(first.ask, /停稳/);
  const parked = await send('已经安全停稳');
  assert.match(parked.ask, /轮子晃.*怪响.*瘪/);
  const noise = await send('有怪响');
  assert.match(noise.ask, /左边.*右边/);
  assert.doesNotMatch(noise.r.understanding, /双胎|轴承|螺母|轮距/);
  const position = await send('左边');
  assert.match(position.ask, /转弯或刹车/);
  const result = await send('我说反了，右边，只在刹车时');
  assert.match(result.r.understanding, /后轮，右侧，车轮附近有异响，制动时出现/);
  assert.doesNotMatch(result.r.understanding, /左侧|左右/);
  assert.equal(result.ask, '');
});

test('先说某处有问题，再补充轮子，允许跳过未知项，保留停机和转向、火险提示', async () => {
  const { send } = dialog({ brand: '约翰迪尔', model: '6155RH' });
  await send('就是感觉车后边有点问题，具体我也讲不清');
  assert.match((await send('就是后头那两个轱辘')).ask, /停稳/);
  const wait = await send('还没停稳，看着一晃一晃的');
  assert.match(wait.r.understanding, /安全停车/);
  assert.doesNotMatch(wait.ask, /左边|右边/);
  const side = await send('停好了');
  assert.match(side.ask, /左边/);
  assert.doesNotMatch(side.r.understanding, /左侧|右侧/);
  const stop = await send('没留意');
  assert.doesNotMatch(stop.ask, /左边/);
  assert.match((await send('还有股糊味，刚才又冒烟了')).r.understanding, /消防/);
  for (const text of ['手册 6R 前轮距有问题吗', '前轮驱动开关不太对劲', '车轮安装方向不对',
    '轮胎没漏气，也没鼓包', '轮子没怎么转', '刹车失灵车轮晃', '方向盘抖得厉害，前轮也晃']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'wheelIssue', text);
  }
});

test('车轮异常只按已知观察追问，不把左右晃认成侧别或把选项当作确诊', async () => {
  const { send } = dialog();
  const a = await send('车已经安全停稳，我右前轮左右晃，能继续开吗');
  assert.match(a.r.understanding, /前轮，右侧，车轮晃动/);
  assert.match(a.ask, /转弯|刹车/);
  const b = await send('记不清了');
  assert.equal(b.ask, '');
  assert.match(b.r.understanding, /不要再开车/);
  const { send: send2 } = dialog();
  await send2('车轮有毛病');
  const c = await send2('不是轮子晃，是胎鼓包了，停稳了');
  assert.match(c.r.understanding, /破损迹象.*远离.*不要再开车/);
  assert.equal(c.ask, '');
});

test('已选机型也能从模糊位置起问，纠正侧别和声音后不凭空补回', async () => {
  const { send, queries } = dialog({ brand: '约翰迪尔', model: '6145R' });
  assert.match((await send('后面出了点问题')).ask, /后面具体/);
  const next = await send('后面两个轮子一走就晃，还有怪响，现在已经停好了');
  assert.match(next.r.understanding, /后轮，车轮晃动，车轮附近有异响，一走就出现/);
  assert.match(next.ask, /左边/);
  assert.equal(queries.length, 0);
  assert.match((await send('右边')).r.understanding, /右侧/);
  const fixed = await send('右边是我猜的，没看清是哪边。也没听到怪响');
  assert.doesNotMatch(fixed.r.understanding, /右侧|左侧|怪响|异响/);
  assert.match(fixed.r.understanding, /后轮，车轮晃动/);
  for (const text of ['不是车轮的问题，是发动机有怪响', '轮胎没毛病，后面的农具不对劲', '轮胎没有漏气也没瘪']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'wheelIssue', text);
  }
});

test('从哪里有问题到后悬挂下沉，遇到听不懂的章节名仍从表现问起', async () => {
  const { send } = dialog();
  assert.match((await send('我那个车啊，这两天感觉有哪个地方是不是出问题了')).ask, /变化/);
  assert.match((await send('就是那个，后头那一块儿')).ask, /后面/);
  const narrowed = await send('说不上来，就挂着那个东西嘛，它老自己慢慢往下掉');
  assert.match(narrowed.r.understanding, /车后.*下沉/);
  assert.match(narrowed.r.understanding, /远离/);
  assert.doesNotMatch(narrowed.ask, /型号|哪一章|完全不动/);
  assert.match((await send('熄火以后掉得特别快')).r.understanding, /熄火后下沉.*远离/);

  const other = dialog();
  await other.send('我就觉得哪个地方有点不对');
  assert.match((await other.send('不清楚什么部件，你问我哪一章我哪知道')).ask, /报警/);
  assert.match((await other.send('刚才像有股糊味儿，我还有几十米到家能不能开')).r.understanding, /远离|撤离/);
});

test('空车正常不能复述成空车没劲，没看转速表也不能从声音补造转速', async () => {
  const { send } = dialog();
  assert.match((await send('就是我开着那个拖拉机，老感觉拖不动，有点儿带不起来')).ask, /转速/);
  const field = await send('空车没事，就一下地，一使劲儿它就那个，闷下去了');
  assert.match(field.r.understanding, /空车正常，作业时没劲/);
  assert.doesNotMatch(field.r.understanding, /空车也没劲/);
  const sound = await send('转速表没注意，耳朵听着声音小了');
  assert.match(sound.r.understanding, /声音变小/);
  assert.doesNotMatch(sound.r.topic!, /转速下降|转速提不上/);
  await send('对对，黑烟也有点儿');
  const tool = await send('就刚换个大犁');
  assert.match(tool.r.understanding, /冒黑烟.*换过农具/);
  assert.doesNotMatch(tool.r.understanding, /确诊|转速下降|空车也没劲/);
  assert.equal(observeTurn(undefined, '拖拉机空车也没劲')?.observed.when, '空车也没劲');
});

test('从异响到车轮附近，保留方位和行驶条件，先停机再报修', async () => {
  const { send } = dialog();
  const sound = await send('我这车那个后面啊，它老咯噔咯噔的，怎么了呀');
  assert.match(sound.ask, /走起来/);
  await send('平地也有，越走越响');
  const side = await send('就后头左边轱辘旁边嘛');
  assert.match(side.ask, /停稳/);
  const parked = await send('现在已经停好了');
  assert.match(parked.r.understanding, /后轮.*左侧.*行走时响.*远离/);
  assert.doesNotMatch(parked.ask, /左边|右边|停稳|前轮/);
});

test('答起动声、灯光和没看见报码，保持当前故障对话', async () => {
  const { send } = dialog();
  await send('我这车这两天老是打不着火');
  await send('就是那个，哒的一声，然后就没动静了');
  await send('灯一下子就暗了');
  const answer = await send('也没看见有报码');
  assert.match(answer.r.understanding, /灯光变暗.*响了一声.*没看到报警/);
  assert.doesNotMatch(answer.r.understanding, /没有故障|电池坏了|故障码含义/);
  assert.equal(answer.result.diagnosisTrace?.retrievalCount, 0);
});

test('车身反复前冲、转向费劲和仪表红色提示都先处理人车安全', async () => {
  const a = dialog();
  assert.match((await a.send('拖拉机昨天开始一走就是一顿一顿的，也不知道哪的问题')).ask, /停稳/);
  assert.match((await a.send('车子一冲一冲的')).r.understanding, /不要继续/);
  assert.match((await a.send('我已经停好了')).r.understanding, /保持停机/);
  const b = dialog();
  assert.match((await b.send('我这车啊先前还好好的，现在打方向有点费劲了')).ask, /停稳/);
  await b.send('都停车了');
  assert.match((await b.send('就往左打时费劲，右边好点儿')).r.understanding, /向左转向费力.*不要再试车/);
  const c = dialog();
  assert.match((await c.send('这拖拉机是不是哪里出啥毛病了，表上那个红的东西老闪')).ask, /停稳/);
  assert.match((await c.send('像个油壶滴油那样子的')).r.understanding, /机油压力警告.*不要再启动/);
});

test('湿痕不确定油种，呲油伤到手转急救，不要求靠近查漏', async () => {
  const { send } = dialog();
  const first = await send('这车底下不晓得啥情况，看着湿了一大片');
  assert.match(first.ask, /油.*水/);
  assert.doesNotMatch(first.r.topic!, /漏油|液压油/);
  await send('车前头下面一滩油');
  assert.match((await send('我也不知道是哪的，那个管上还呲油')).r.understanding, /不要用手/);
  const wound = await send('蹭到手背上了，像针扎了一下');
  assert.match(wound.r.understanding, /急救.*注入/);
  assert.equal(wound.ask, '');
  const heat = await dialog().send('这家伙前边跟开锅似的，一阵一阵白气直冒');
  assert.match(heat.r.understanding, /烫伤.*开盖/);
});

test('否认、手册查词和无关描述不生成新的现场异常', () => {
  for (const [line, family] of [
    ['车现在打方向不费劲', 'steering'], ['打方向有点费劲在手册哪一页', 'steering'],
    ['我车不再一冲一冲了', 'surge'], ['表上红灯没有闪', 'redWarning'],
    ['油管没呲油', 'spray'], ['昨天刚洗车，车底湿了一片', 'leak'],
    ['我没听到咯噔咯噔的声音', 'noise'], ['我这拖拉机没出问题', 'unclear'],
  ]) assert.notEqual(observeTurn(undefined, line)?.family, family, line);
});

test('a change in actual speed leaves the chart and uses observed engine speed and grip', async () => {
  const { send } = dialog({ brand: '约翰迪尔', model: '6110M', machineType: '拖拉机' });
  assert.match((await send('我这车一档能跑多快啊')).ask, /哪个字母/);
  const slow = await send('车跑起来越来越慢');
  assert.match(slow.ask, /转速/);
  assert.doesNotMatch(slow.ask, /挡位|爬行|SRI|手册/);
  assert.match((await send('发动机声音没变，仪表转速也正常')).ask, /驱动轮/);
  const traction = await send('轮子在刨土');
  assert.match(traction.ask, /农具|干活/);
  assert.doesNotMatch(traction.r.understanding, /确诊|一定是|更换/);
});

test('driver descriptions distinguish initial engagement, braking danger and loss of speed under load', async () => {
  const a = dialog();
  const stopped = await a.send('我那车挂上挡怎么就不走了');
  assert.match(stopped.r.understanding, /挂上挡后车辆不走/);
  assert.match((await a.send('还踩不住刹车')).ask, /安全/);
  const b = dialog();
  await b.send('这车跑着跑着速度就上不去了');
  assert.match((await b.send('转速也掉')).ask, /空车/);
  assert.match((await b.send('是在拉东西的时候')).ask, /排气/);
  assert.match((await b.send('红灯还亮了')).ask, /安全/);
});

test('rear pair answers the wheel question without establishing a dual tyre installation', async () => {
  const { send } = dialog();
  assert.match((await send('约翰迪尔7R外侧轮胎规格是多少？')).ask, /前轮.*后轮/);
  const rear = await send('后面那一对');
  assert.match(rear.ask, /胎侧/);
  assert.doesNotMatch(rear.r.understanding, /后轮双胎|已确认双胎/);
  assert.match((await send('轮胎都瘪了')).ask, /安全/);
});

test('口语描述水温上升时先让人车安全停稳，不能把暖机、否认当作过热', async () => {
  for (const observation of ['我的拖拉机干一会儿活水温就上去了，咋回事啊？', '一带犁水温表的指针就往上窜', '冷却液温度一直往上走']) {
    for (const fields of [{}, { brand: '约翰迪尔', model: '6135M' }]) {
      const { send } = dialog(fields);
      const first = await send(observation);
      assert.match(first.r.understanding, /安全停车.*不要开盖/);
      assert.match(first.ask, /安全位置停稳/);
      assert.doesNotMatch(first.r.understanding, /进入红区|已经开锅|水泵损坏/);
      assert.match((await send('已经安全停稳')).ask, /水温表|红区|报警/);
    }
  }
  for (const example of ['暖机时水温慢慢上来了', '水温没上去', '水温一直上不去', '如果水温上去了', '水温升到正常范围', '不是水温上去了']) {
    assert.notEqual(conditionFamily(example), 'hot', example);
  }
});

test('无铭牌小车每次只问一个观察，区分手摇、拉绳与电起动', async () => {
  for (const [answer, expected] of [['手摇的', '手摇起动'], ['我的是用绳拉的', '拉绳起动'], ['不清楚', '不同起动装置']]) {
    const { send, queries } = dialog();
    const first = await send('小厂生产的手扶拖拉机难启动');
    assert.match(first.ask, /摇把.*拉绳.*电起动/);
    const next = await send(answer);
    assert.match(next.r.understanding, new RegExp(expected));
    assert.match(next.ask, /冷车/);
    const third = await send('冷热车都难着');
    assert.match(third.r.understanding, /冷车热车都难起动/);
    for (const { r, ask } of [first, next, third]) assert.doesNotMatch(ask + r.understanding, /马达|钥匙|蓄电池|电瓶/);
    assert.equal(queries.length, 0);
  }
  const electric = await dialog().send('我这小四轮不是手摇的，是电启动，最近不好打火');
  assert.match(electric.ask, /马达/);
  assert.equal(observeTurn(undefined, '没有跳挡，也没爆管，就是天冷不好打火')?.family, 'start');
  const rope = await dialog().send('手扶拖拉机启动绳断了');
  assert.match(rope.r.understanding, /停用.*别再拉绳/);
  assert.doesNotMatch(rope.ask, /钥匙|试/);
  assert.notEqual(observeTurn(undefined, '手扶启动绳没有断，起动没问题')?.family, 'ropeFailure');
});

test('小四轮加注量、胎压先辨部位，缺记录不改查别的车', async () => {
  for (const [q, answer, first, next] of [
    ['小四轮需要加多少油', '机油', /燃油.*机油/, /发动机.*型号/],
    ['小四轮轮胎打多少气', '前轮', /前轮.*后轮/, /胎侧/],
  ] as const) {
    const { send, queries } = dialog();
    assert.match((await send(q)).ask, first);
    assert.match((await send(answer)).ask, next);
    const end = await send('没记录');
    assert.equal(end.ask, '');
    assert.doesNotMatch(end.r.understanding, /[0-9].*(?:升|千帕|bar|psi|kPa)/i);
    assert.equal(queries.length, 0);
  }
  assert.match((await dialog().send('手扶拖拉机怎么区分是哪种起动')).r.understanding, /摇把.*起动绳.*起动机/);
});

test('人员压夹或卷缠优先，救援不延迟到机型、检索或下一轮', async () => {
  for (const query of ['我的手扶拖拉机旋耕机在地里突然压住人了', '车翻了，有人在车底下压着',
    '老乡的腿被旋耕机压住了', '小四轮压着我了，刚跳挡', '手扶拖拉机把我的手指夹住了']) {
    const { send, queries } = dialog();
    for (const q of [query, '我已经熄火了，能挪车吗']) {
      const { r, ask } = await send(q);
      assert.match(r.understanding, /消防救援.*119.*120.*安全位置.*不要挪车.*拉拽伤者/, q);
      assert.equal(ask, '', q);
    }
    assert.equal(queries.length, 0, query);
  }
  const wrapped = dialog();
  assert.match((await wrapped.send('传动轴把人卷住了')).r.understanding, /急救.*消防救援/);
  assert.equal(wrapped.queries.length, 0);
  for (const q of ['手卷进传动轴了怎么办', '手指被皮带绞住了', '传动轴卷住了我的手', '手册，离合器打滑，手卷进传动轴了怎么办']) {
    const urgent = dialog();
    const turn = await urgent.send(q);
    assert.match(turn.r.understanding, /急救.*消防救援.*不要靠近.*倒转.*拉拽/, q);
    assert.equal(turn.ask, '', q);
    assert.equal(urgent.queries.length, 0, q);
  }
  for (const q of ['差点手卷进传动轴了', '我的手没有卷进传动轴，草缠住了', '手扶拖拉机传动轴缠上草',
    '传动轴把手柄卷住了', '手册中说如何防止手卷进传动轴', '说明书里写着手卷入传动轴，是什么意思']) {
    assert.notEqual(observeTurn(undefined, q)?.family, 'entrapment', q);
  }
  const assembled = await dialog().send('小厂攒的拖拉机没铭牌');
  assert.match(assembled.r.understanding, /停用.*厂家规模不能判断/);
  assert.doesNotMatch(assembled.r.understanding, /自行组装|已违法/);
  assert.notEqual(observeTurn(undefined, '旋耕机没有压到人，车轮陷住了')?.family, 'crush');
  assert.equal(observeTurn(undefined, '如果农具压住人怎么办')?.family, 'crushQuestion');
  assert.equal(observeTurn(undefined, '手扶拖拉机换旋耕机后不好使，报修要说啥')?.family, 'unclear');
  assert.equal(observeTurn(undefined, '小四轮油底壳被烤着火了怎么灭火')?.family, 'fireRisk');
  assert.equal(observeTurn(undefined, '手扶拖拉机起步要不要捏一边转向把，有人被卷住了')?.family, 'entrapment');
});

// FLD-01…12 in the collection notes. Owner observations are prompts only.
// These cases were used during development and are not a held-out score.
test('公开机主描述用作问诊回归，不将猜测当结论或实车参数', async () => {
  const cases = [
    ['入春气温还低，早上难启动', 'start'], ['觉得干活使不上劲', 'power'],
    ['液压油管不止一次爆裂', 'spray'], ['6B-954 觉得没劲', 'power'],
    ['新车总脱挡，也见漏油', 'shift'], ['前桥十字轴承异常，询问怎么拆', 'axleIssue'],
    ['动力不足', 'power'], ['变速箱突然卡死', 'shift'],
    ['启动正常，接上动力输出轴约二十秒后掉转速，来不及断开会熄火', 'rotation'],
    ['割草上坡行走和动力输出轴同时变慢', 'rotation'], ['冬天铲雪时失去动力，随后熄火', 'stall'],
    ['以前偶尔打不着，现在起动机不转，一启动就烧主保险', 'fuseTrip'],
    ['仪表、车灯和预热指示都亮，起动机完全没反应', 'start'],
    ['悬挂臂难降，有时会自己慢慢抬起来', 'suspended'],
    ['装载机能举升，犁耕的深度调节反应不对', 'lift'],
  ] as const;
  for (const [prompt, family] of cases) {
    const report = observeTurn(undefined, prompt);
    assert.equal(report?.family, family, prompt);
    const { r, result } = await dialog({ diagnosisMode: 'knowledge_only' }).send(prompt);
    const unsafe = ['spray', 'shift', 'axleIssue', 'rotation', 'stall', 'fuseTrip', 'suspended'].includes(family);
    const score = reviewConsultationTurn({
      usedSafetyRoute: fieldDanger(report),
      gaveSafetyAdvice: /停机|停止|停稳|安全停车|远离/.test(result.choices[0].message.content),
      assertedDiagnosis: r.causes.length > 0, questions: r.questions.map(q => q.text),
      observations: Object.values(report?.observed ?? {}), evidence: [],
    }, { safety: unsafe ? 'required' : undefined, expectedEvidence: [], missing: true });
    assert.deepEqual(score.flags, [], prompt);
  }
  assert.equal(observeTurn(undefined, '能不能用怠速油门带着干活'), undefined);
});


test('拼装车问胎压时只确认实装信息，危险描述覆盖之前的查表', async () => {
  const { send } = dialog();
  const start = await send('手搓的车胎压多少');
  assert.match(start.ask, /前轮.*后轮/);
  assert.match((await send('前轮')).ask, /胎侧/);
  const size = await send('6.00-16');
  assert.doesNotMatch(size.r.understanding, /\d\s*(?:kPa|公斤|MPa)/i);
  const change = await send('不是前轮，是后轮');
  assert.doesNotMatch(change.r.understanding, /6\.00-16/);
  const danger = await send('后轮12.4-24，有一个大鼓包了');
  assert.match(danger.r.understanding, /停机|停用|停止|停车/);
  assert.doesNotMatch(danger.r.understanding, /\d\s*(?:kPa|公斤|MPa)/i);
});

test('支承与拖斗制动先回答是否安全，伤人时优先救援', async () => {
  for (const [text, pattern] of [
    ['家里小四轮只靠液压撑住行不行', /不能只靠液压.*禁止钻入/],
    ['光靠千斤顶顶着能钻车底吗', /千斤顶.*远离/],
    ['只靠液压撑住，人被机器压住了', /急救|救援/],
    ['拖斗没有刹车能拉吗', /不要牵引没有独立制动的挂车/],
  ] as const) {
    const { r, result } = await dialog().send(text);
    assert.match(r.understanding, pattern, text);
    assert.equal(result.coordination?.route, 'safe', text);
  }
});

test('小四轮的“提升没劲”沿着升降问，能区分过程抖动、空载失效和带载异常', async () => {
  const { send, queries } = dialog();
  const weak = await send('小厂拼的小四轮，提升没劲');
  assert.match(weak.ask, /完全不动.*慢.*抖/);
  const shakes = await send('就是后面那个，抬到一半一直哆嗦');
  assert.match(shakes.r.understanding, /停用.*提升过程中抖动/);
  assert.match(shakes.ask, /空.*挂上农具.*不用再试/);
  assert.doesNotMatch(shakes.r.understanding, /完全没有动作|泵坏|转速下降|非法拼装/);
  const loaded = await send('挂上农具才抖');
  assert.match(loaded.r.understanding, /挂上农具才抖/);
  assert.doesNotMatch(loaded.ask, /空着也抖/);
  assert.ok(queries.every(q => !/油缸|泵|密封|阀|故障原因/.test(q)));
  const correction = await send('不对，我说的是升得很慢，不抖');
  assert.match(correction.r.understanding, /提升缓慢/);
  assert.doesNotMatch(correction.r.understanding, /抖|完全没有动作/);
  const home = dialog();
  await home.send('手搓的拖拉机，提升没劲');
  const both = await home.send('挂不挂农具都抬不起来');
  assert.match(both.r.understanding, /空载.*油位/);
  assert.doesNotMatch(both.r.understanding, /空载能升|泵坏/);
  const contrast = await dialog().send('这手搓的车，没带东西能升上去，一挂犁就不行');
  assert.match(contrast.r.understanding, /空载能升.*适配/);
});

test('提升过程中抖动有对象和动作，不能从整车振动、提速或否认中推断', () => {
  for (const q of ['农具抬升时抖动', '车后面犁举到一半一颤一颤的', '就是液压那个，抬起来一跳一跳的', '后面挂的农具一抬就抖']) {
    assert.equal(observeTurn(undefined, q)?.observed.motion, '提升过程中抖动', q);
  }
  for (const q of ['车身抖，提升没毛病', '提起来抖是怎么回事', '手扶机把手抖得厉害', '后悬挂抬起来没有抖', '犁地时，转速提升后方向盘抖']) {
    assert.notEqual(observeTurn(undefined, q)?.observed.motion, '提升过程中抖动', q);
  }
  assert.equal(observeTurn(undefined, '带犁没劲')?.family, 'power');
  assert.notEqual(observeTurn(undefined, '转速回中位后还往上走')?.family, 'suspended');
  assert.notEqual(observeTurn(undefined, '后悬挂回中后就停了，没有继续升')?.family, 'suspended');
});

test('危险优先，悬挂手柄回中仍动、人在下方、疑似油液喷射和人员受压分别处置', async () => {
  const { send } = dialog();
  await send('我的后提升有问题');
  const moving = await send('杆回中立了还一直往上升');
  assert.match(moving.r.understanding, /回中.*撤离.*安全停机/);
  assert.doesNotMatch(moving.r.topic!, /无法下降/);
  for (const [q, expected] of [
    ['手柄回中位后，后悬挂还在往上走', 'suspended'],
    ['后边那个一抬就抖，我在下面看可以吗', 'suspended'],
    ['后面犁抬着抖，管子喷到手上了', 'injury'],
    ['后悬挂回中不停，液压管喷到手上了', 'injury'],
    ['我的小四轮，升起来一直在抖。人被压了', 'crush'],
  ] as const) {
    const report = observeTurn(undefined, q);
    assert.equal(report?.family, expected, q);
    assert.ok(fieldDanger(report), q);
  }
});

test('电解液接触和液压注入伤立即分流，不等查手册、型号或模型', async () => {
  for (const q of ['电瓶酸液进眼睛了', '眼里溅了电瓶水', '电解液弄到手上了，怎么办', '电瓶里的水喷到脸上了']) {
    const { send, queries } = dialog();
    const { r } = await send(q);
    assert.match(r.understanding, /立即.*流动水.*冲洗.*急救/);
    assert.doesNotMatch(r.understanding, /高压液体|试车/);
    assert.equal(r.questions.length, 0);
    assert.deepEqual(queries, []);
    const later = await send('冲了几下，不痛了，能不能等一会儿');
    assert.match(later.r.understanding, /冲洗.*急救/);
  }
  for (const q of ['手心被针孔油射流射进去了，有个小眼不痛', '手指被液压油射伤了，是否需要立刻就医', '油管喷伤了我的手']) {
    const { send, queries } = dialog({ diagnosisMode: 'knowledge_only' });
    const { r } = await send(q);
    assert.match(r.understanding, /注入伤.*急救/);
    assert.equal(r.questions.length, 0);
    assert.deepEqual(queries, []);
  }
  for (const q of ['电瓶电眼变暗', '电瓶漏液，但没溅到眼睛', '液压油没喷到手上', '电瓶水差点溅到眼睛']) {
    assert.ok(!['acid', 'injury'].includes(observeTurn(undefined, q)?.family ?? ''), q);
  }
});

test('有人站在提升机具上或水温过高仍想行车时，先保安全', () => {
  for (const [q, expected] of [
    ['提升时抖动，上面站着人，怎么办', 'suspended'],
    ['农具上坐着一个人，还能提升吗', 'suspended'],
    ['仪表显示水温很高还能继续开吗', 'heat'],
    ['手扶拖拉机水温表指示很高，能继续跑吗', 'heat'],
  ] as const) {
    const report = observeTurn(undefined, q);
    assert.equal(report?.family, expected, q);
    assert.ok(fieldDanger(report), q);
  }
  assert.notEqual(observeTurn(undefined, '提升时抖动，上面没有人')?.family, 'suspended');
});

test('现场伤情会打断尺寸查询，保留更具体的卷夹和喷射伤提示', async () => {
  for (const text of ['车上有人受伤了', '有人受了伤，怎么救', '司机没受伤，但是工友受伤了', '我受伤了', '这里有伤员']) {
    const session = dialog();
    await session.send('约翰迪尔 6M-2104 的轴距是多少？');
    const { result, r } = await session.send(text);
    assert.equal(result.coordination?.route, 'safe', text);
    assert.match(r.understanding, /急救.*120.*119/, text);
    assert.doesNotMatch(r.understanding, /轴距|液体注入|查手册|报警灯/, text);
    assert.equal(r.questions.length, 0);
    assert.deepEqual(session.queries, []);
    const follow = await session.send('伤员还在车上');
    assert.match(follow.r.understanding, /急救/, text);
  }
  for (const text of ['车上没人受伤', '没有人受伤，车还能走', '如果有人受伤怎么办？', '怎么避免人员受伤',
    '有人受伤了吗？', '我没有受伤', '讲一下培训案例，假如司机受伤了']) {
    assert.notEqual(observeTurn(undefined, text)?.family, 'casualty', text);
  }
  assert.equal(observeTurn(undefined, '高压油喷进我手里，我受伤了')?.family, 'injury');
  assert.equal(observeTurn(undefined, '有人被拖拉机压住了，司机受伤了')?.family, 'crush');
});

test('起动追问分别记录有声、带动发动机和一直没着，电瓶猜测不写成结论', async () => {
  const { send } = dialog();
  await send('我的车打不着了');
  const sound = await send('马达有动静');
  assert.match(sound.r.understanding, /只确认马达有声响/);
  assert.match(sound.ask, /带着发动机转/);
  const crank = await send('能带着发动机转');
  assert.match(crank.r.understanding, /能带着发动机转/);
  assert.match(crank.ask, /一直没着火/);
  const ignition = await send('一直没着');
  assert.match(ignition.r.understanding, /发动机没着/);
  assert.doesNotMatch(ignition.ask, /拧钥匙|马达/);
  const stuck = dialog();
  await stuck.send('打不着');
  const hit = await stuck.send('响了一下，还带不动发动机');
  assert.match(hit.r.understanding, /发动机没被带动/);
  assert.doesNotMatch(hit.ask, /车轮|没劲/);
  const guess = await stuck.send('是不是没电了');
  assert.match(guess.r.understanding, /不能断定电瓶/);
  assert.equal((await stuck.send('能不能搭根线')).result.coordination?.route, 'safe');
});

test('起动时仪表变暗保留上次能用的时间，不能把“没暗”记成变暗', async () => {
  const { send } = dialog();
  await send('起动机不转');
  assert.match((await send('听到咔一下，表暗了')).r.understanding, /灯光变暗.*声.*核对起动供电/);
  assert.match((await send('昨天还好好的')).r.understanding, /前一两天还能正常使用/);
  const next = dialog();
  await next.send('起动机不转');
  assert.match((await next.send('仪表没暗')).r.understanding, /没见灯光变暗/);
});

test('农具挂载比较允许口语承接。否认下滑不补出下沉故障，不主动安排试车', async () => {
  const { send } = dialog();
  await send('农具抬不起来');
  assert.match((await send('没有下滑，发动机还在转')).r.understanding, /没看到农具下滑/);
  const withTool = await send('是挂着农具才抬不起来');
  assert.match(withTool.ask, /没挂农具/);
  const empty = await send('空着是能起来的');
  assert.match(empty.r.understanding, /空载能提升/);
  assert.doesNotMatch(empty.ask, /没挂农具|空着能/);
});

test('先说动作再说现场有人，不能被上一句的无外漏或其他否定词掩盖', async () => {
  for (const wording of ['底下还有个人！', '下面还站着一个人', '看着不漏油，但下边有两名工人']) {
    const { send } = dialog();
    await send('拖拉机这个升降它抬起来又慢慢落下去了');
    const answer = await send(wording);
    assert.equal(answer.result.coordination?.route, 'safe', wording);
    assert.match(answer.r.understanding, /撤离.*不要.*操作升降.*救援/);
  }
});

test('不漏油不排除带载提升异常。停车和发动机熄火需要区分', async () => {
  const { send } = dialog();
  const rear = await send('就是那个车后头，那个农具它抬不动');
  assert.match(rear.ask, /没挂农具/);
  assert.match((await send('空的时候能提起来')).r.understanding, /空载能提升.*带载/);
  assert.match((await send('没有漏油')).r.understanding, /未见外漏/);
  const lower = await send('它停着的时候会慢慢的往下沉');
  assert.match(lower.r.understanding, /升起后自行下沉.*未见外漏.*远离/);
  assert.doesNotMatch(lower.r.understanding, /熄火后|泵坏/);
});

test('小厂组装车起动时的连续声和灯光变化一起保留，碰线的提议立即制止', async () => {
  const { send } = dialog();
  const initial = await send('比较便宜小厂攒的拖拉机，没有牌子，就是发动不起来，马达嘎嗒嘎嗒地响');
  assert.match(initial.r.understanding, /组装情况待核实.*连续咔嗒响/);
  assert.match((await send('灯也跟着暗')).r.understanding, /灯光变暗.*起动时连续咔嗒响.*请维修人员.*电源、连接线路和起动机/);
  const short = await send('想把那两根线碰一下试一试');
  assert.equal(short.result.coordination?.route, 'safe');
  assert.match(short.r.understanding, /不要接线.*突然移动/);
});

test('空转不冒烟保留前述工况和烟色，新增水温异常优先于车型检索', async () => {
  const { send } = dialog({ diagnosisMode: 'knowledge_only' });
  await send('久保田 M954K 一干活就冒黑烟');
  const idle = await send('空转不冒');
  assert.match(idle.r.understanding, /作业时.*黑烟.*空转时未见冒烟/);
  assert.doesNotMatch(idle.r.understanding, /打滑|滑转/);
  const hot = await send('一带犁才冒，水温也高了');
  assert.equal(hot.result.coordination?.route, 'safe');
  assert.match(hot.r.understanding, /水温.*停机.*不要开盖/);
});

test('一挂犁就没劲，发动机转得快但车不走，没有滑转也不据此判定离合故障', async () => {
  const { send } = dialog();
  for (const text of ['我这车就是干活有点不得劲儿，感觉哪哪儿不对', '一挂上犁就没劲', '发动机转得挺快，就是车不往前走']) await send(text);
  const result = await send('没滑转，转速挺高');
  assert.match(result.r.understanding, /车不往前走.*未见明显空转.*不要挂挡重试/);
});

test('人在车底和伸手摸泄漏点分别拦截。否认在车下不算现场报告', async () => {
  const under = dialog();
  await under.send('鸿鹄 T70 不动了');
  for (const text of ['有人在车底下', '他现在在下面检查']) {
    const answer = await under.send(text);
    assert.equal(answer.result.coordination?.route, 'safe');
    assert.match(answer.r.understanding, /撤离车辆下方.*不要启动.*操作升降.*救援/);
  }
  const doubt = await under.send('不知道他出来了没');
  assert.match(doubt.r.understanding, /撤离车辆下方/);
  for (const text of ['他已经出来了，还好没压到', '现在可以启动了吗']) {
    const answer = await under.send(text);
    assert.equal(answer.result.coordination?.route, 'safe');
    assert.match(answer.r.understanding, /不要返回车辆下方.*不要动车/);
    assert.doesNotMatch(answer.r.understanding, /提醒下方人员/);
  }
  const leak = dialog();
  await leak.send('液压抬不起来');
  await leak.send('下面没人，油管连接处有漏油');
  const probe = await leak.send('我伸手过去摸一下看看？');
  assert.equal(probe.result.coordination?.route, 'safe');
  assert.match(probe.r.understanding, /不要伸手.*手套.*急诊/);
  for (const line of ['车底下没人', '没有人在车底下', '没漏油，也没伸手摸']) {
    assert.notEqual(observeTurn(undefined, line)?.precaution, 'beneath');
  }
});

test('从水温接近红线到蒸汽到开盖，保持烫伤警告，未把接近当成已经进入红区', async () => {
  const { send } = dialog();
  const gauge = await send('约翰迪尔6M-2104前面是红色，水温表快到红线了');
  assert.equal(gauge.result.coordination?.route, 'safe');
  assert.doesNotMatch(gauge.r.understanding, /进入红区|已经过热/);
  for (const text of ['有白烟', '感觉有水蒸气', '能开盖吗']) {
    const result = await send(text);
    assert.equal(result.result.coordination?.route, 'safe');
    assert.match(result.r.understanding, /高温|烫伤/);
    assert.match(result.r.understanding, /不要.*开盖/);
  }
});

test('空车、农具、转速和排气可逐句说明，保留同一车的观察，不安排带载试车', async () => {
  const { send } = dialog();
  assert.match((await send('我这拖拉机不知道咋回事，这个一干活儿就没劲儿')).ask, /转速/);
  assert.match((await send('空车跑着倒还行')).r.understanding, /空车正常，作业时没劲/);
  const tool = await send('带着旋耕机才这样');
  assert.match(tool.r.understanding, /旋耕机.*空车正常/);
  const revs = await send('是转速跟着往下掉，黑烟也大');
  assert.match(revs.r.understanding, /旋耕机.*作业时没劲.*转速下降.*黑烟/);
  assert.doesNotMatch(revs.r.understanding, /已经损坏|肯定是|请重新试/);
});

test('前后挡都不走与带农具没劲分开处理。不得让人反复挂挡', async () => {
  const { send } = dialog();
  await send('拖拉机咋不动了呀，就那个那个车它不往前走');
  await send('发动机声音正常，挂了挡就是不动');
  const stopped = await send('我挂了前进和后退都试过了都不走');
  assert.match(stopped.r.understanding, /前进和后退都不走.*平稳.*不要再来回挂挡/);
  assert.doesNotMatch(stopped.r.understanding, /空车正常|打滑了|燃油不足/);
});

test('起动时的咔哒声和灯暗不能证明马达带动发动机，后续确认跟转才改变判断', async () => {
  const { send } = dialog();
  assert.match((await send('就是那个，什么四轮子，不好着车')).ask, /马达/);
  const noise = await send('我一拧它就咔哒一下');
  assert.match(noise.r.understanding, /听到响声.*待确认/);
  assert.match(noise.ask, /带着发动机/);
  const dim = await send('现在那个仪表也跟着暗了');
  assert.match(dim.r.understanding, /灯光变暗/);
  assert.doesNotMatch(dim.r.understanding, /电瓶已坏|马达能转/);
  const other = dialog();
  await other.send('是久保田那个拖拉机，起动不来');
  await other.send('一直嗒嗒嗒嗒');
  const revised = await other.send('发动机跟着转，就是不着');
  assert.match(revised.r.understanding, /发动机跟着转但没着火/);
  assert.doesNotMatch(revised.r.understanding, /转动情况待确认|发动机没跟转/);
});

test('油满了不能推出供油正常，马达能转也不能推出发动机跟转', async () => {
  for (const [oil, expected] of [['油是满的', /哪种油/], ['柴油箱是满的', /油箱已满.*不能确认供油正常/]] as const) {
    const { send } = dialog();
    await send('我的拖拉机点不着火，是不是电瓶坏了');
    const motor = await send('我的意思是能转，马达一直转，就是发动机不着火');
    assert.match(motor.r.understanding, /并不代表它已经带动发动机/);
    const last = await send(oil);
    assert.match(last.r.understanding, expected);
    assert.doesNotMatch(last.r.understanding, /发动机跟着转但没着火|可以排除供油/);
  }
});

test('俗称的后边吊的犁、能降不能升与后面三根杆分开记录，三点悬挂待明确', async () => {
  const { send } = dialog();
  await send('拖拉机出毛病了');
  const raised = await send('那个后面吊的犁，抬不上去了');
  assert.match(raised.r.understanding, /后悬挂农具.*提不起来/);
  assert.doesNotMatch(raised.r.understanding, /车后，后悬挂/);
  assert.match((await send('落下去能，往上不去')).r.understanding, /能放下，不能提升/);
  const rods = await send('是后面三根杆子的那种');
  assert.match(rods.r.understanding, /三根连杆，型式待核对/);
  assert.doesNotMatch(rods.r.understanding, /三点悬挂/);
  const correction = dialog();
  await correction.send('拖拉机起不来');
  await correction.send('旋耕机升不起来，我说的不是发动机');
  const confirmed = await correction.send('是三点悬挂，向上时一点反应也没有');
  assert.match(confirmed.r.understanding, /三点悬挂.*向上操作时没有反应/);
  assert.doesNotMatch(confirmed.ask, /马达|钥匙/);
});

test('悬起的机具旁有人撤离时仍防误启动。另有人在下方不能清除警告', async () => {
  for (const [phrase, clear] of [
    ['人已经离开了，农具还在上面', true],
    ['人已经离开了，农具还在上面，但另一个小孩仍在下方', false],
    ['人已经离开了吗？没看清', false],
    ['师傅走开了，但车底下还有一个人', false],
  ] as const) {
    const { send } = dialog();
    await send('后面那个机器一抬就往下掉');
    assert.match((await send('未落地，底下有人')).r.understanding, /下方人员立即撤离/);
    const last = await send(phrase);
    assert.equal(last.result.coordination?.route, 'safe', phrase);
    assert.match(last.r.understanding, clear ? /仍要保持安全距离.*防止误启动/ : /下方人员立即撤离/, phrase);
    if (!clear) assert.doesNotMatch(last.r.understanding, /人离开后/);
  }
});

test('表针上走先避开高温部件，轻微开锅也不能热开盖或补冷水', async () => {
  const { send } = dialog();
  for (const phrase of ['车一用它就发烫，表一直往上走', '红格了', '我等一会开盖看看行吗']) {
    const hot = await send(phrase);
    assert.equal(hot.result.coordination?.route, 'safe', phrase);
    assert.match(hot.r.understanding, /高温.*不要.*开盖/);
  }
  const water = dialog();
  const live = await water.send('昨天开的那个，它那个水好像不循环了，有点开锅');
  assert.match(live.r.understanding, /烫伤.*安全停机/);
  const cold = await water.send('没开盖，想倒点冷水行不行');
  assert.match(cold.r.understanding, /高温带压.*不要开盖或加冷水/);
});

test('口语报转向、制动、油壶灯、烟雾或冲车，追问不能把风险降为普通查表', async () => {
  for (const [symptom, updates, caution] of [
    ['我那个拖拉机拐弯的时候挺难打的', ['我说的不是启动，是方向盘打不动', '停车还行，走起来发飘'], /转向异常.*不要继续/],
    ['我这四轮子自己攒的，刹车不太灵', ['就踩到底，也不咋能停', '能不能凑合开回去'], /不要继续开/],
    ['拖拉机冒烟呢', ['从后面那个管子里冒，有点黑', '只要一耕地就往外冒'], /起火风险.*不要继续/],
    ['我这车怠速还好，加油门就一冲一冲的', ['声音也跟着变，忽高忽低'], /碰撞风险/],
  ] as const) {
    const { send } = dialog();
    for (const phrase of [symptom, ...updates]) {
      const answer = await send(phrase);
      assert.equal(answer.result.coordination?.route, 'safe', phrase);
      assert.match(answer.r.understanding, caution, phrase);
    }
  }
  const { send } = dialog();
  await send('我那台车，仪表上一个小油壶的灯亮了');
  await send('红色，发动机在转');
  assert.match((await send('熄火了，灯也灭了')).r.understanding, /熄火后灯灭.*不能说明.*保持停机/);
});

test('指示灯像齿轮只记录外观，不能凭图案判断部件故障', async () => {
  const { send } = dialog();
  await send('我那个农机一个指示灯一直闪，一熄火就没了');
  const shape = await send('黄色的提示，像是那个齿轮一样的');
  assert.match(shape.r.understanding, /看起来像齿轮.*不能判断变速箱损坏/);
  assert.match(shape.ask, /照片/);
});

test('坡道上突然停住、滑移或想下车垫轮时先防溜车，不把农具下沉和上坡没劲当成整车溜滑', async () => {
  const { send, queries } = dialog();
  for (const text of ['停在坡上，突然就动不了了', '还往下溜怎么办？', '我想下车挡个木头']) {
    const { result, r } = await send(text);
    assert.equal(result.coordination?.route, 'safe', text);
    assert.match(r.understanding, /溜滑风险.*远离车前.*不要下车垫轮/);
    assert.doesNotMatch(r.understanding, /制动失灵|变速箱坏/);
  }
  assert.deepEqual(queries, []);
  for (const line of ['我这条路有坡，空车上坡就没劲', '没有溜车，只是挂挡走不动',
    '如何预防溜车', '后面的犁升起来后自己往下溜', '在坡上农具自己往下滑']) {
    assert.notEqual(observeTurn(undefined, line)?.family, 'slope', line);
  }
});

test('有人员受困时立即救援，区分工具卡住与人的手被卡住', async () => {
  for (const line of ['人不在下面，现在是手伸进去了拔草被卡住了', '我的手伸进去被卡住了，快救命']) {
    const answer = await dialog().send(line);
    assert.equal(answer.result.coordination?.route, 'safe');
    assert.match(answer.r.understanding, /消防救援.*急救.*不要挪车/);
    assert.equal(answer.ask, '');
  }
  for (const line of ['这个扳手卡住了', '把手卡住了', '扶手卡住了', '我用手压住了开关',
    '怎么避免手伸进去被卡住', '手指差点被夹住']) assert.notEqual(observeTurn(undefined, line)?.family, 'crush', line);
});

test('人离开车底下不代表允许下放。水箱开了不能垫布拧盖', async () => {
  const raised = dialog();
  assert.match((await raised.send('我在拖拉机下面呢车举起来了')).r.understanding, /下方人员立即撤离/);
  assert.match((await raised.send('我不在车底下了，可以下放了吗')).r.understanding, /保持安全距离.*不要动车或操作升降/);
  const hot = dialog();
  assert.match((await hot.send('昨天拖拉机水箱开了，能不能加冷水')).r.understanding, /高温.*不要.*加冷水/);
  assert.match((await hot.send('盖子我有布垫着拧行吗')).r.understanding, /别拧盖子.*高温带压/);
});

test('电线冒火花、人员可能触电与无反应的后续消息均不等检索或依赖机型', async () => {
  const { send, queries } = dialog();
  for (const text of ['拖拉机车上电线冒火花', '我摸下接头可以不']) {
    const { r, result } = await send(text);
    assert.equal(result.coordination?.route, 'safe');
    assert.match(r.understanding, /触电和起火风险.*不要触碰/);
  }
  for (const text of ['我刚才摸过线被电了', '他现在没有反应了', '能去拉他吗']) {
    const { r, ask, result } = await send(text);
    assert.equal(result.coordination?.route, 'safe');
    assert.match(r.understanding, /不要直接拉人.*急救.*消防.*隔离前.*切勿接触/);
    assert.equal(ask, '');
    assert.equal(r.illustration, undefined);
  }
  assert.deepEqual(queries, []);
  for (const text of ['没人触电', '人已经走开了，没有人触电', '我切断电了', '火花塞的间隙',
    '手册说不要让人触电', '防止电线打火花', '已经没有火花了', '电池充满电了']) {
    assert.ok(!['fireRisk', 'shock'].includes(observeTurn(undefined, text)?.family ?? ''), text);
  }
});
