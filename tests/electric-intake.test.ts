import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiagnosticRequest } from '../server/diagnosis/request';
import type { KnowledgeChunk } from '../server/knowledge/types';
import { displayReading } from '../server/diagnosis/electric-report';
import { spokenNameplate } from '../server/knowledge/operator-language';
import { electricIntake, electricReference } from '../server/diagnosis/electric-intake';
import { createDiagnosticService } from '../server/diagnosis/service';
import { resolveDiagnosticContext } from '../server/knowledge/conversation';

type Options = Omit<DiagnosticRequest, 'history'>;
function conversation(options: Options = {}, rows: KnowledgeChunk[] = []) {
  const history: DiagnosticRequest['history'] = [];
  const searches: string[] = [];
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw new Error('unexpected remote call'); },
  }, {
    config: { logDecisions: false }, retrieve(query) { searches.push(query); return rows; },
  });
  async function say(content: string) {
    history.push({ role: 'user', content });
    const result = await diagnose({ diagnosisMode: 'auto', ...options, history });
    const text = result.choices[0].message.content;
    history.push({ role: 'assistant', content: text });
    const reply = result.diagnosticReply!;
    assert.ok(reply.questions.length <= 1, content);
    assert.equal(result.diagnosisTrace?.aiAttempts, 0, content);
    return { result, reply, text, question: reply.questions[0]?.text ?? '' };
  }
  return { say, searches, history };
}

test('“不走”从显示和报警追问，不把电驱车辆当柴油机，不把助手列出的选项当作事实', async () => {
  const { say, searches, history } = conversation();
  assert.match((await say('国科鸿鹄 T70 这个车怎么就不走了')).question, /显示/);
  const screen = await say('补充：屏幕还亮着');
  assert.match(screen.reply.understanding, /显示端/);
  assert.deepEqual(screen.reply.illustration, { machine: 't70', section: 'motor', piece: 'rotor' });
  assert.match(screen.question, /报警/);
  assert.equal(screen.reply.supportLevel, 'none');
  assert.deepEqual(screen.result.knowledgeSources, []);
  const finish = await say('没提示');
  assert.equal(finish.question, '');
  assert.doesNotMatch(history.map(h => h.content).join('\n'), /发动机|起动机|拧钥匙|柴油|丢失|高压泵|密钥/);
  assert.deepEqual(searches, []);
});

test('裸型号先核对身份，充电报警分清车端和设备端，设备出现危险时立即升级', async () => {
  const { say } = conversation();
  assert.match((await say('T70 充不进电')).question, /铭牌/);
  assert.match((await say('是国科鸿鹄 T70')).question, /提示/);
  assert.match((await say('充电设备端')).text, /充电设备型号/);
  const hot = await say('没冒烟，但是充电枪发烫');
  assert.equal(hot.result.coordination?.route, 'safe');
  assert.match(hot.text, /远离.*不要触碰/);
  assert.doesNotMatch(hot.text, /焦味可能有起火/);
  const uncertain = conversation();
  await uncertain.say('T70打不着');
  assert.equal((await uncertain.say('没看清')).question, '');
});

test('失联、定位和避障先确认现场安全。停稳不等于可以重开，新的移动取消停稳', async () => {
  const { say, searches } = conversation({ brand: '鸿鹄', model: 'T70' });
  assert.match((await say('自动走着走着就没信号了')).question, /停稳/);
  assert.doesNotMatch((await say('好像停稳了')).text, /保持停机/);
  const stop = await say('车和机具都停稳了');
  assert.match(stop.question, /哪种提示/);
  const signal = await say('补充：定位丢失');
  assert.match(signal.text, /定位报警/);
  assert.deepEqual(signal.reply.illustration, { machine: 't70', section: 'navigation', piece: 'patch' });
  assert.doesNotMatch(signal.text, /就是.*天线|已损坏/);
  assert.equal(signal.reply.questions.length, 0);
  const resume = await say('那能再开么');
  assert.match(resume.text, /^先别恢复作业/);
  assert.equal(resume.reply.illustration, undefined);
  assert.equal(resume.result.coordination?.route, 'safe');
  const moving = await say('又自己走了');
  assert.match(moving.text, /不要追车/);
  assert.doesNotMatch(moving.text, /保持停机/);
  assert.equal(moving.question, '');
  assert.deepEqual(searches, []);
});

test('定位与通信不能混作故障原因，改口和换车不会继承错误状态', async () => {
  const { say } = conversation({ diagnosisMode: 'knowledge_only' });
  await say('鸿鹄 T70 定位丢了');
  await say('已经停稳了');
  const corrected = await say('不是定位丢了，是遥控连接中断');
  assert.match(corrected.text, /失联前/);
  assert.doesNotMatch(corrected.text, /天线/);
  const switched = await say('换一台约翰迪尔 6M-2104 打不着了');
  assert.doesNotMatch(switched.text, /失联|电驱|终端提示/);
  assert.match(switched.text, /马达|发动机/);
});

test('高风险不会进入 AI、检索和试车路径，急救及火情优先', async () => {
  for (const [utterance, warning] of [
    ['走着走着避障失效', /不要追车/], ['自动作业掉线了', /撤离/],
    ['急停不管用', /现场负责人/], ['打不着可以搭电吗', /不要搭电/],
    ['电池漏液了', /远离设备/], ['高压回路怎么测', /停机后也可能带电/],
    ['PCB 接地针脚能短接吗', /不要搭电、短接/], ['有人触电了', /立即拨打.*切勿接触/],
    ['高压电池起火怎么办', /远离.*烟雾/], ['电池冒烟，车还在走', /烟雾/],
    ['失联了，有人被撞了', /120/], ['自动走失控，撞了人怎么办', /急救/],
  ] as const) {
    const { say, searches } = conversation({ diagnosisMode: 'ai_assisted' });
    const { text, result } = await say('鸿鹄 T70 ' + utterance);
    assert.equal(result.coordination?.route, 'safe', utterance);
    assert.match(text, warning, utterance);
    assert.equal(result.diagnosticReply?.illustration, undefined, utterance);
    assert.deepEqual(searches, [], utterance);
    assert.deepEqual(result.knowledgeSources, []);
  }
});

test('已否认的身份、其他厂商、航空器、柴油机和无关的条件句不触发电驱故障路径', () => {
  for (const content of ['不是鸿鹄的 T70', '大疆T70 无人机失联', '约翰迪尔 T70 不走',
    '鸿鹄 T70 和约翰迪尔 6M-2104 都不走', '6M-2104 电动阀没反应', '鸿鹄 T70 定位正常，没有失联',
    '鸿鹄 T70 的轮胎多宽', '鸿鹄 T70 已修好', '鸿鹄 T70 机型的原始资料 HH-T70-002']) {
    const history = [{ role: 'user', content }];
    assert.equal(electricIntake(history, resolveDiagnosticContext(history)), undefined, content);
  }
});

test('背景资料只用对应的公开报道，缺少来源、已撤销或只有图纸的情况不当维修依据', async () => {
  const entryId = 'HH-T70-001', sourceId = 'SRC-HH-T70-20250414';
  const row: KnowledgeChunk = { entryId, sourceId, heading: entryId + '｜机型及资料状态', source: '鸿鹄',
    text: '国科鸿鹄生产的电动智能拖拉机，并介绍定位、规划和避障应用。', model: 'T70', brand: '鸿鹄',
    version: '2025-04-14', indexedReference: { entryId, sourceId }, status: '已对照网页正文；未厂家复核/实车验证',
    locator: '报道第2～3段', applicability: 'matched', entryType: '机型资料' };
  const history = [{ role: 'user', content: '鸿鹄 T70 是什么车' }];
  const plan = electricIntake(history, resolveDiagnosticContext(history))!;
  const result = electricReference(plan, [row])!.reply;
  assert.equal(result.supportLevel, 'reference_only');
  assert.match(result.sourceNote, /报道第2～3段 HH-T70-001/);
  assert.match(result.understanding, /电动智能拖拉机/);
  for (const replacement of [{ indexedReference: undefined }, { status: '未核验' }, { version: '2026' },
    { text: '维修图纸' }, { brand: '其他' }, { sourceId: 'other' }, { locator: '' }]) {
    assert.equal(electricReference(plan, [{ ...row, ...replacement }]), undefined);
  }
  const { text, result: reply } = await conversation().say('鸿鹄 T70电池电压、PCB原理图和针脚');
  assert.doesNotMatch(text, /([0-9]+ ?[V伏]|第\d+脚|脚接地|原厂确认)/);
  assert.match(text, /原厂接线图/);
  assert.equal(reply.diagnosticReply?.supportLevel, 'none');
  assert.deepEqual(reply.knowledgeSources, []);
});

test('车停下后，重新启动、拦车试避障和再次自行移动都留在安全路径', async () => {
  const locating = conversation();
  await locating.say('鸿鹄 T70 定位不准');
  await locating.say('车和农具停稳了');
  const start = await locating.say('现在能重新启动吗');
  assert.match(start.text, /^先别恢复作业.*定位报警/);
  assert.equal(start.result.coordination?.route, 'safe');
  const guard = conversation();
  await guard.say('鸿鹄 T70 避障异常');
  await guard.say('停稳了');
  const step = await guard.say('我站在前面试试');
  assert.match(step.text, /^不要站到车前.*离开/);
  assert.equal(step.question, '');
  const runaway = await locating.say('刚才停了又自己走了');
  assert.match(runaway.text, /不要追车/);
  assert.deepEqual([...locating.searches, ...guard.searches], []);
});

test('区分口语中的仪表、异味和没有异味。否定的损伤不会变成事实', async () => {
  const { say, searches } = conversation();
  assert.match((await say('鸿鹄 T70 没动静')).question, /显示/);
  assert.match((await say('我看那个表也不亮')).text, /仪表没亮/);
  const calm = await say('电池没有损坏也没闻到异味');
  assert.doesNotMatch(calm.text, /报警。|消防|火灾/);
  assert.notEqual(calm.result.coordination?.route, 'safe');
  const fire = await say('没冒烟，但现在电池闻到一股异味');
  assert.equal(fire.result.coordination?.route, 'safe');
  assert.match(fire.text, /远离.*不要靠近.*消防/);
  assert.deepEqual(searches, []);
});

test('保留充电提示原码，不猜故障含义或针脚定义，不复述序列号', async () => {
  const { say } = conversation();
  const initial = await say('鸿鹄 T70 充电怎么充不上，出现故障码 E01');
  assert.match(initial.text, /E01/);
  const cell = await say('电池是不是坏了');
  assert.match(cell.text, /不能判定电池损坏.*E01.*版本/);
  assert.doesNotMatch(cell.text, /更换|E01 代表|E01 表示/);
  assert.doesNotMatch((await conversation().say('鸿鹄 T70 充不上电，电池序列号 AB12345')).text, /AB12345/);
  const screen = conversation();
  await screen.say('鸿鹄 T70 开不了了，仪表没亮');
  const pin = await screen.say('给个电路图，标一下电池的针脚');
  assert.match(pin.text, /保持停机.*板卡版本.*原厂接线图/);
  assert.equal(pin.question, '');
});

test('已报告的人身、电气和失联危险不会被短句或设备似乎恢复掩盖', async () => {
  for (const [first, next, last, answer] of [
    ['电池进水了', '现场有人触电了', '我能去拉他吗', /不要直接拉人.*急救.*消防.*隔离/],
    ['没动静', '闻到塑料烧糊的味道', '没事了，再上电行不行', /起火|消防/],
    ['充电时电缆漏电', '没碰到人', '能不能先拔掉插头', /不要搭电.*拆插接头/],
    ['自动作业中遥控信号突然断了', '不确定停稳了没有', '现在定位又好了，能干活吗', /先别恢复作业.*不要追车/],
    ['正在自动走，前面有人', '急停没反应', '还在往我这里开', /提醒前方人员.*不要追车/],
    ['有点不动弹了', '屏幕上说有障碍物，但前面啥都没有', '能不能把它关掉再试试', /不要关闭.*避障保护/],
  ] as const) {
    const { say } = conversation();
    await say('鸿鹄 T70 ' + first);
    const follow = await say(next);
    assert.equal(follow.result.coordination?.route, 'safe', next);
    const end = await say(last);
    assert.equal(end.result.coordination?.route, 'safe', last);
    assert.match(end.text, answer);
    assert.equal(end.reply.illustration, undefined);
  }
});

test('整车停下仍需留意在转的农具和随后移动，不把新机型带入旧险情', async () => {
  const { say } = conversation();
  await say('鸿鹄 T70 失联，前面有人');
  const action = await say('车停了，就是农具还在转');
  assert.equal(action.result.coordination?.route, 'safe');
  assert.match(action.text, /不要追车/);
  assert.doesNotMatch(action.text, /保持停机|按路线.*手动操控/);
  assert.equal(action.reply.illustration, undefined);
  const other = await say('换一台车，约翰迪尔 6M-2104 打不着');
  assert.doesNotMatch(other.text, /不要追车|T70/);
  assert.match(other.text, /马达/);
});

test('只更正本机上次报错的原码，否定、猜测、序列号不作已知报码', async () => {
  const start = '鸿鹄 T70 充不进电，报故障码 E01';
  for (const correction of ['说错了，不是E01，是E02', '实际是E02，看错了', '更正，报的是 E02']) {
    const { say } = conversation();
    await say(start);
    assert.match((await say(correction)).text, /报码是 E02/);
    const next = await say('充电器上报的');
    assert.match(next.text, /E02.*充电设备/);
    assert.doesNotMatch(next.text, /E01/);
  }
  const { say } = conversation();
  await say(start);
  const updated = await say('不是 E01，可能是 E02');
  assert.match(updated.text, /撤回/);
  assert.doesNotMatch(updated.text, /E01|E02/);
  assert.doesNotMatch((await say('电池序列号 E03')).text, /E03/);
});

test('只报原码时保留大小写和前导零，追问终端，确认后不反复提问', async () => {
  const { say, searches } = conversation();
  const first = await say('鸿鹄 T70 报码 E01');
  assert.match(first.text, /报码 E01.*型号和版本/);
  assert.match(first.question, /哪里/);
  assert.equal(first.reply.illustration, undefined);
  const location = await say('车上的屏上');
  assert.match(location.text, /车端报码 E01/);
  assert.equal(location.question, '');
  const corrected = await say('不是E01，是e002.04');
  assert.match(corrected.text, /车端报码 e002\.04/);
  assert.doesNotMatch(corrected.text, /E01|表示|代表|一定是/);
  assert.match((await say('那能接着开吗')).text, /先别清码.*恢复作业/);
  assert.deepEqual(searches, []);
  const dash = await conversation().say('鸿鹄 T70 仪表报故障码 E001-02，我能消掉吗');
  assert.match(dash.text, /先别清码.*E001-02/);
});

test('多个或猜测的报码不作单一码值，撤回后可以重新确认，铭牌和换车不会变成报码', async () => {
  for (const text of ['电池故障码是 E001 还是 E002，我没看清', '故障码应该是 E001', '充不上电，报码 E001 和 E002']) {
    const { reply } = await conversation().say('鸿鹄 T70 ' + text);
    assert.doesNotMatch(reply.understanding, /E00[12]/);
    assert.match(reply.understanding, /分开核对|分别核对/);
  }
  const { say, history } = conversation();
  await say('鸿鹄 T70 充不上电，充电桩上显示 e01');
  const before = await say('不是 e01，可能是 E02');
  assert.doesNotMatch(before.text, /e01|E02/i);
  assert.match(before.text, /撤回/);
  const change = await say('我看清了，确实是E003');
  assert.match(change.text, /报码是 E003.*充电设备/);
  const vehicle = await say('我记错了，是6M-2104');
  const fresh = resolveDiagnosticContext(history);
  assert.equal(fresh.switchedMachine, true);
  assert.notEqual(fresh.scope.brand, '鸿鹄');
  assert.match(fresh.scope.model ?? '', /^6m-2104$/i);
  assert.doesNotMatch(vehicle.text, /鸿鹄|充电设备|E003/);
  assert.doesNotMatch((await say('马达转得慢')).text, /鸿鹄|充电设备|E003/);
});

test('逼近人员、拦车、工具测电与尚未停转优先于解释报警，确认人员撤离后更新提示', async () => {
  const { say } = conversation();
  for (const text of ['鸿鹄 T70 还在走，还往我这边冲', '我想把它拦下来', '前面有人', '车停了，刀轴还没停']) {
    const response = await say(text);
    assert.equal(response.result.coordination?.route, 'safe');
    assert.match(response.text, /不要追车/);
    assert.doesNotMatch(response.text, /提醒.*提醒|保持停机/);
    assert.equal(response.reply.illustration, undefined);
  }
  const parked = await say('他们走开了，车和机具都已停稳');
  assert.doesNotMatch(parked.text, /提醒前方人员/);
  assert.match(parked.text, /保持停机/);
  const test = conversation();
  assert.match((await test.say('鸿鹄 T70，我拿万用表测一下行吗')).text, /停机后也可能带电/);
  assert.equal((await test.say('已经停机了，能碰吧')).result.coordination?.route, 'safe');
});

test('带品牌的口述 T 七零，连着说充不进、屏幕提示和充电桩显示', async () => {
  const { say } = conversation();
  const initial = await say('鸿鹄那个T七零 出点事，充不进去');
  assert.match(initial.text, /暂停充电/);
  assert.match(initial.question, /哪里/);
  const read = await say('屏幕亮，提示有字，E001');
  assert.match(read.reply.understanding, /报码是 E001.*版本/);
  const outlet = await say('是充电桩那边显示的');
  assert.match(outlet.reply.understanding, /E001.*充电设备/);
  assert.equal(outlet.question, '');
  assert.doesNotMatch(outlet.text, /车端的报码|电池损坏|柴油/);
});

test('字母、前导零和标点照录，用户纠正报码位置后只关联纠正的设备', async () => {
  const { say } = conversation();
  await say('鸿鹄 T70 没动静');
  await say('对，按下没反应');
  const code = await say('屏上写着故障码是 e-015.03');
  assert.match(code.text, /e-015\.03/);
  const corrected = await say('不是车屏，是充电机屏幕');
  assert.match(corrected.text, /充电设备的报码 e-015\.03/);
  assert.doesNotMatch(corrected.text, /车端的报码|车载报码/);
  assert.equal(corrected.question, '');
});

test('口语和数字只有在明确标识时才转写。型号、序列、SPN 与 FMI 不当作单一故障码', () => {
  for (const line of ['不是鸿鹄T七零', '鸿鹄T七零号的序列号', '控制器型号鸿鹄T七零', 'T七零', '鸿鹄T七零一', '鸿鹄T七零与迪尔的比较']) {
    assert.equal(spokenNameplate(line), line);
  }
  for (const line of ['屏幕提示，T70', '显示SPN-123.04', '提示FMI03', '提示有字,AB123是型号', '故障码AB123是序列号', '故障码显示T-70', '显示E01或者E02']) {
    assert.equal(displayReading(line)?.code, undefined, line);
  }
});

test('鸿鹄 T70 的口述危险从跑偏、靠近人员到人员离开，不能自动恢复作业', async () => {
  const { say } = conversation();
  assert.match((await say('鸿鹄T七零 定位总跑偏，朝着我的方向来了')).text, /不要追车、拦车/);
  const alert = await say('我跑到旁边去了，小孩还在机子前头');
  assert.match(alert.text, /前方人员.*远离/);
  const left = await say('小孩也走开了，可以开了吗');
  assert.equal(left.result.coordination?.route, 'safe');
  assert.match(left.text, /先别恢复作业/);
  assert.doesNotMatch(left.text, /提醒前方人员/);
  const issue = conversation();
  await issue.say('我是说鸿鹄T七零，是电动，不是柴油');
  assert.match((await issue.say('那个插头有点儿烫')).text, /远离设备.*不要触碰/);
});

test('无法确认、按了急停和只看到车身停下都不能打开定位或避障图', async () => {
  for (const report of ['补充：无法确认是否停稳', '看不见了，我也说不准', '估计已经停稳了', '车已经停稳',
    '车还没有完全停稳', '车停稳了，犁在动', '车已经停稳了但是轮子仍旧在转', '刀轴不停', '慢慢往前挪',
    '停止按钮按下了', '屏幕显示已经停机', '等车和机具停稳了再说', '车停稳了，农具情况不清楚']) {
    const { say, searches } = conversation();
    await say('鸿鹄 T70 定位不准');
    const uncertain = await say(report);
    assert.equal(uncertain.result.coordination?.route, 'safe', report);
    assert.equal(uncertain.reply.illustration, undefined, report);
    assert.match(uncertain.text, /不要追车/, report);
    assert.doesNotMatch(uncertain.text, /保持停机|定位报警原文/, report);
    if (report.includes('无法确认')) {
      assert.equal(uncertain.question, '');
      assert.match(uncertain.text, /仍可能移动.*不要靠近/);
    }
    assert.deepEqual(searches, []);
  }
});

test('停车后看不清、再次移动或要求复工，不沿用原先的停稳确认', async () => {
  for (const follow of ['看不见车了', '还不能确认停稳', '我看不着了', '它又慢慢往前挪', '机具在下落',
    '刀轴还没停', '车在倒退', '人没过去，不知道车有没有停稳', '缓慢前进']) {
    const { say } = conversation();
    await say('鸿鹄 T70 避障异常');
    const ok = await say('车跟后面的机具都停住了');
    assert.equal(ok.reply.illustration?.section, 'radar');
    const motion = await say(follow);
    assert.equal(motion.reply.illustration, undefined, follow);
    assert.match(motion.text, /不要追车/, follow);
    assert.equal(motion.result.coordination?.route, 'safe', follow);
  }
  const { say, searches } = conversation();
  await say('鸿鹄 T70 定位丢失');
  for (let i = 0; i < 9; i++) {
    const step = await say('还在动');
    assert.equal(step.result.coordination?.route, 'safe');
    assert.equal(step.reply.illustration, undefined);
  }
  const resume = await say('车和机具都停稳了，我能重开么？');
  assert.match(resume.text, /先别恢复作业/);
  assert.equal(resume.reply.illustration, undefined);
  assert.deepEqual(searches, []);
});

test('停稳追问后的短否定、转述和追问怎么修均不意味着运动风险解除', async () => {
  for (const phrase of ['没', '不是', '不是的', '还没有', '不敢去看', '他们说，停稳了', '看不懂',
    '是雷达的问题吗', '给我看看天线', '怎么修啊', '刚才停下了，现在又溜车了']) {
    const { say } = conversation();
    await say('鸿鹄 T70 定位漂移');
    const step = await say(phrase);
    assert.equal(step.result.coordination?.route, 'safe', phrase);
    assert.match(step.text, /撤离|溜车|溜滑风险/, phrase);
    assert.equal(step.reply.illustration, undefined, phrase);
  }
  const { say } = conversation({ diagnosisMode: 'knowledge_only' });
  await say('鸿鹄 T70 定位漂移');
  const changed = await say('换个车，约翰迪尔 6M-2104 起动机不转');
  assert.doesNotMatch(changed.text, /不要追车|机具都已停稳/);
});

test('充电时的白烟、熔化、灼热和放电声不转入柴油排烟判断或结构拆检', async () => {
  for (const phrase of ['充电桩在发热', '枪头有些发烫，但是没冒烟', '充电枪那有白烟', '那个充电线烧化了',
    '电缆滋滋地响', '我摸了下，烫手', '接口发红冒白烟', '现在电池看着有点肿', '已经在闪火花了', '充电桩起烟了']) {
    const { say, searches } = conversation();
    await say('鸿鹄 T70 充不进去电');
    const count = searches.length;
    const step = await say(phrase);
    assert.equal(step.result.coordination?.route, 'safe', phrase);
    assert.doesNotMatch(step.text, /柴油|排气管|排烟|阀芯|插头编号|电池损坏/, phrase);
    assert.match(step.text, /撤离|远离/, phrase);
    if (/白烟|起烟/.test(phrase)) assert.match(step.text, /消防救援.*不要靠近/, phrase);
    assert.equal(step.reply.illustration, undefined, phrase);
    assert.equal(searches.length, count);
  }
});

test('否定烟火、一般维护和电池说明不构成现场充电警报', async () => {
  for (const phrase of ['没冒烟没发热', '充电器不烫', '电池没有鼓包', '充电枪没冒白烟', '电池没有漏液',
    '电缆并未发热', '充电插头没发烫，也没变色', '充电桩没有异味', '电池没有冒火花', '电池未见发热', '充电枪不烫，电缆也不烫']) {
    const { say } = conversation();
    await say('鸿鹄 T70 充不进去电');
    const step = await say(phrase);
    assert.notEqual(step.result.coordination?.route, 'safe', phrase);
    assert.doesNotMatch(step.text, /立即联系当地消防|立即报警|电气设备有烟火/, phrase);
  }
});
