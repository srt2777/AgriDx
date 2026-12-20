import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnosticService, PLANNER_COMMIT, type DiagnosticMemory } from '../server/diagnosis/service';
import { resolveDiagnosticContext } from '../server/knowledge/conversation';
import { fieldReply, observeTurn } from '../server/diagnosis/field-observations';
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
  assert.doesNotMatch(maybe.r.topic, /车轮打滑/);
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
