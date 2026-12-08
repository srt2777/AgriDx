import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';

test('MF300 lift control lookups cite the original page and respect Intermix model coverage', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({
    hasAnyConfigured: () => false,
    chat: async () => { throw new Error('Expected local manual lookup'); },
  }, { config: { logDecisions: false } });
  const answer = async (model: string, question: string) => {
    const { diagnosticReply } = await service(parseDiagnosticRequest({
      brand: '麦赛福格森',
      machineType: '拖拉机',
      model,
      diagnosisMode: 'knowledge_only',
      messages: [{ role: 'user', content: `请查维修手册 1856 559 M1。${question}` }],
    }));
    return diagnosticReply;
  };

  const limitQuestion = 'Intermix 怎么限制最大入土深度？';
  const limit = await answer('MF399', limitQuestion);
  assert.match(limit.understanding, /上升位.*最大深度/s);
  assert.match(limit.sourceNote ?? '', /PDF物理第356页.*P356-007/s);
  const differentModel = await answer('MF390', limitQuestion);
  assert.doesNotMatch(differentModel.sourceNote ?? '', /P356-007/);

  const linkage = await answer('MF399', '连续泵送选择阀的右侧盖连杆怎么动作？');
  assert.match(linkage.understanding, /右侧盖.*吸油位/s);
  assert.match(linkage.sourceNote ?? '', /PDF物理第358页.*P358-007/s);

  const transferCase = await answer('MF390', '图 TL601 带四驱分动箱的拉杆接哪个孔？');
  assert.match(transferCase.understanding, /B 组下孔/);
  assert.match(transferCase.sourceNote ?? '', /PDF物理第370页.*TL601/s);
  const noSpacer = await answer('MF390', '图 TL601 没有间隔件的控制拉杆接哪个孔？');
  assert.match(noSpacer.understanding, /A 组上孔/);
  assert.match(noSpacer.sourceNote ?? '', /PDF物理第370页.*TL601/s);
});

test('MF300 footstep configurations require a confirmed equipment statement', () => {
  const identity = { brand: '麦赛福格森', machineType: '拖拉机', model: 'MF399' };
  const options = (description: string) => resolveScope(
    `维修手册 1856 559 M1。${description}，提升盖工序。`, identity,
  ).serviceOptions;
  assert.ok(options('踏板平台型').includes('open_platform'));
  assert.ok(options('没有驾驶室').includes('open_platform'));
  for (const description of [
    '不确定是否踏板平台型', '未确认是否是脚踏平台型',
    '不确定是否没有驾驶室', '踏板平台型、驾驶室型',
  ]) {
    assert.ok(!options(description).includes('open_platform'), description);
    assert.ok(!options(description).includes('mf300_cab'), description);
  }
});

test('MF300 lift pump procedures distinguish ground-speed from independent PTO', () => {
  const identity = { brand: '麦赛福格森', machineType: '拖拉机', model: 'MF399' };
  const groundSpeed = 'mf300_ground_speed_540_pto';
  const independent = 'mf300_two_speed_independent_pto';
  const options = (description: string) => resolveScope(
    `维修手册 1856 559 M1。${description}，提升泵工序。`, identity,
  ).serviceOptions;

  assert.ok(options('单速540地速式动力输出轴').includes(groundSpeed));
  assert.ok(options('双速独立动力输出').includes(independent));
  for (const description of [
    '单速独立动力输出', '未确认是否为单速540地速式动力输出轴',
    '单速540地速式动力输出轴、双速独立动力输出',
  ]) {
    assert.ok(!options(description).includes(groundSpeed), description);
    assert.ok(!options(description).includes(independent), description);
  }
});

test('MF300 lift-assist repair uses the original equipment scope', () => {
  const identity = { brand: '麦赛福格森', machineType: '拖拉机', model: 'MF399' };
  const option = 'mf300_lift_assist_cylinder';
  const options = (description: string) => resolveScope(
    `维修手册 1856 559 M1。${description}，图 TL629 的检修工序。`, identity,
  ).serviceOptions;

  assert.ok(options('装有辅助提升缸').includes(option));
  assert.ok(options('实装提升助力油缸').includes(option));
  for (const description of [
    '辅助提升缸', '只装有主提升缸', '配备辅助液压', '没有装有辅助提升缸',
    '不确定是否装有辅助提升缸', '装有辅助提升缸但没确认是否配备辅助提升缸',
    '装有辅助提升缸，但没有辅助提升缸',
  ]) {
    assert.ok(!options(description).includes(option), description);
  }
});

test('MF300 auxiliary combined flow requires the documented pump and PTO together', () => {
  const identity = { brand: '麦赛福格森', machineType: '拖拉机', model: 'MF399' };
  const standard = 'mf300_auxiliary_standard_pump_combined_flow';
  const high = 'mf300_auxiliary_high_pump_combined_flow';
  const options = (description: string) => resolveScope(
    `维修手册 1856 559 M1。${description}，辅助液压快接的流量。`, identity,
  ).serviceOptions;

  assert.ok(options('标准流量泵，单速动力输出轴，合流模式').includes(standard));
  assert.ok(options('大流量泵，双速动力输出轴，合流模式').includes(high));
  for (const description of [
    '标准流量泵，双速动力输出轴，合流模式', '大流量泵，单速动力输出轴，合流模式',
    '双速动力输出轴，合流模式', '大流量泵，双速动力输出轴',
    '大流量泵，双速动力输出轴，没有合流', '不确定是否有大流量泵，双速动力输出轴，合流模式',
    '标准流量泵或大流量泵，双速动力输出轴，合流模式',
  ]) {
    assert.ok(!options(description).includes(standard), description);
    assert.ok(!options(description).includes(high), description);
  }
});
