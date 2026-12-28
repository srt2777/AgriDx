import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standaloneCluster } from '../server/diagnosis/cluster-inquiry';
import { observeTurn } from '../server/diagnosis/field-observations';
import { rimInquiry } from '../server/diagnosis/rim-inquiry';
import { clusterFields, clusterQuestion } from '../server/knowledge/rim-cluster';
import { rimTreadReference, rimTreadSubjects } from '../server/knowledge/rim-tread';
import { sriModelEngines } from '../server/knowledge/sri-engines';

const tractor = { brand: '约翰迪尔', model: '6135M' };
const front = '欧洲／出口版随车手册 OMAL232873 J5。MW05 车架，三段式前桥（版本 2），8 位标准轮辋，前胎 320/85R28，零件号 AL242146，图组 WF8X1 位置 1，前轮距表列多少？';
const key = ['轮辋表型3f2k8mw05al242146wf8x1', '轮辋胎号320/85r28', '轮辋栏1'];
const selector = (text: string) => [...rimTreadSubjects(text)];

function ask(...turns: string[]) {
  const history: { role: string; content: string }[] = [];
  let result: ReturnType<typeof rimInquiry>;
  for (const [i, content] of turns.entries()) {
    history.push({ role: 'user', content });
    result = rimInquiry(history, tractor);
    if (i === turns.length - 1) break;
    assert.ok(result?.reply?.questions[0], JSON.stringify({ content, result }));
    history.push({ role: 'assistant', content: result.reply.understanding + result.reply.questions[0].text });
  }
  return result;
}

test('轮距表保留图组、零件、车架、轮胎和位置的完整组合', () => {
  for (const q of [front, '我的约翰迪尔 6135M ' + front, front + front,
    front.replace('版本 2', '版本二').replace('位置 1', '第1号位置').replace('WF8X1', 'wf8×1').replace('轮辋', '钢圈')]) {
    assert.deepEqual(selector(q), key);
    const fields = clusterFields(q);
    assert.ok(fields);
    assert.deepEqual(selector(clusterQuestion(fields)!), key);
  }
  const wide = front.replace('8 位', '32 位').replace('WF8X1', 'L32×2')
    .replace('320/85R28', '13.6-38 -R2').replace('位置 1', '第10号位置');
  assert.equal(clusterFields(wide)?.issue, 'J5');
  assert.deepEqual(selector(wide), ['轮辋表型3f2k32mw05al242146l32x2', '轮辋胎号13.6-38-r2', '轮辋栏10']);
  for (const fragment of ['MW05', 'AL242146', 'WF8X1', '位置 1', '标准', '版本 2', '320/85R28']) {
    assert.deepEqual(selector(front.replace(fragment, '')), []);
  }
  for (const [find, change] of [
    ['位置 1', '位置 9'], ['位置 1', '位置 1.5'], ['8 位', '16 位'], ['前胎', '后胎'],
    ['版本 2', '版本 1'], ['标准', '非标准'], ['R28', 'R28-R9'], ['320', 'VF320'],
  ]) assert.deepEqual(selector(front.replace(find, change)), []);
  for (const extra of ['AL242147', 'MW15', 'WF8X2', '位置 2', '480/70R38', '要拆轮吗', '不是这个图', '改装了', '装驾驶室', '危险，轮子松了']) {
    assert.deepEqual(selector(front + ' ' + extra), [], extra);
  }
});

test('后桥孔分布圆不等于轴径，轮胎后缀与印次各自独立', () => {
  const rear = '北美版随车手册 OMAL232870 K5，MX25 车架，法兰后桥螺栓孔分布圆 203 mm，16 位轮辋，后胎 480/80R34 -R4，零件号 AL218728，图组 LI16X1 位置 10，后轮距表列多少？';
  const fields = clusterFields(rear);
  assert.equal(fields?.issue, 'K5');
  assert.equal(fields?.tyre, '480/80r34-r4');
  assert.deepEqual(selector(rear), ['轮辋表型rf203k16mx25al218728li16x1', '轮辋胎号480/80r34-r4', '轮辋栏10']);
  assert.deepEqual(selector(rear.replace('螺栓孔分布圆 203 mm', '螺栓孔节圆直径 203 毫米')), selector(rear));
  assert.deepEqual(selector(rear.replace('螺栓孔分布圆', '轴径')), []);
  assert.deepEqual(selector(rear.replace('203 mm', '203')), []);
  assert.notDeepEqual(selector(rear.replace('203', '275')), selector(rear));
  assert.notDeepEqual(selector(rear.replace('-R4', '')), selector(rear));
  assert.equal(clusterFields(rear + '，印次 J5'), undefined);
});

test('只使用用户逐步确认的记录，未给出图组和位置时不代填', () => {
  const first = front.replace('，图组 WF8X1 位置 1', '');
  assert.match(ask(first)?.reply?.questions[0].text ?? '', /图组/);
  assert.match(ask(first, 'WF8X1')?.reply?.questions[0].text ?? '', /几号/);
  assert.deepEqual(selector(ask(first, 'WF8X1', '1号')?.question ?? ''), key);
  assert.equal(ask(first, '不清楚')?.reply?.questions.length, 0);
  for (const reply of ['不知道', 'WF8X1 后轮', 'WF8X1 位置 9', 'WF8X1 位置 1 但是改装了', '换成 6145M WF8X1 位置 1']) {
    assert.equal(ask(first, reply)?.question, undefined);
  }
  assert.equal(ask(front.replace('随车手册', '').replace('欧洲／出口版', ''))?.question, undefined);
});

test('先核对手册印次和车架，再查桥型和图组，方向和安全限制不能丢失', () => {
  const turns = ['图组 WF8X1，前轮距怎么查？', 'OMAL232873', 'J5', 'MW05', '补充：三段式前桥版本 2', '标准轮辋', '320/85R28', 'AL242146', '1'];
  assert.deepEqual(selector(ask(...turns)?.question ?? ''), key);
  assert.equal(ask(...turns.slice(0, 4), '法兰后桥分布圆 203 mm')?.question, undefined);
  assert.equal(ask(...turns.slice(0, -1), '轮子突然晃了，1号')?.question, undefined);
  assert.equal(ask(front.replace('欧洲／出口版', '北美版'))?.question, undefined);
});

test('开放驾驶台查表逐版逐机型限制发动机，缺失、跨版或冲突不提供范围', () => {
  const view = {
    entryId: 'KB-JD-6M-OMAL232873-J5-RIM-P199-001',
    requiredManualNumber: 'OMAL232873', requiredManualIssue: 'J5', requiredMarket: 'EU',
    models: ['6135M'], locator: 'PDF物理第199页，印刷第80A-24页',
    scopeBoundary: '仅限约翰迪尔 6135M 的 OMAL232873 J5 英文欧洲／出口版随车手册，发动机按车架识别表与封面逐型核对，轮辋与轮胎按原表。适用年款及范围为 开放式驾驶台 MY20 起。6135M 配 4045U。非标准轮辋不适用。',
  };
  assert.deepEqual(sriModelEngines(view), { '6135m': ['4045U'] });
  assert.match(rimTreadReference(view, '6135M')?.citation ?? '', /4045U.*开放式驾驶台 MY20 起.*OMAL232873 J5.*199页/);
  for (const altered of [
    { requiredManualNumber: 'OMAL232870' }, { models: ['6120M'] }, { models: ['6145M'] },
    { scopeBoundary: view.scopeBoundary.replace('4045U', '6068U') },
    { scopeBoundary: view.scopeBoundary.replace('4045U', '4045G') },
    { scopeBoundary: view.scopeBoundary.replace('MY20', 'MY19') },
    { scopeBoundary: view.scopeBoundary + '\n' + view.scopeBoundary },
  ]) assert.deepEqual(sriModelEngines({ ...view, ...altered }), {});
});

test('明确的图表冲突走本地核对，不能从临近车型回答，也不能掩盖其他问题', () => {
  for (const q of [
    front.replace('J5', '01OCT25'), front.replace('J5', 'K5'), front.replace('MW05', 'MW05、MW15'),
    front.replace('欧洲／出口版', '北美版'), front.replace('位置 1', '位置 9'),
    front.replace('标准轮辋', '非标准轮辋'), front + '2019年款', front + '带驾驶室', front + '小厂自制拖拉机',
  ]) {
    const route = standaloneCluster(q, tractor);
    assert.equal(route?.reply?.supportLevel, 'none', q);
    assert.equal(route?.question, undefined);
  }
  for (const machine of [{ ...tractor, brand: '久保田' }, { ...tractor, model: '6135R' }, { ...tractor, model: '6145M' }]) {
    assert.equal(standaloneCluster(front, machine)?.reply?.supportLevel, 'none');
  }
  assert.equal(standaloneCluster(front, { ...tractor, engineModel: '4045U' })?.question, front);
  for (const extra of ['机油灯亮了', '爆胎了还能动吗', '想问怎么换挡', 'brakes failed']) {
    assert.equal(standaloneCluster(front + extra, tractor), undefined);
  }
});

test('轮距问题与现场晃动、松动同报时先处置车轮风险，否定和假设不当实况', () => {
  for (const sign of ['轮子晃了，还要继续开吗', '后轮突然松了', '轮胎鼓包了', '车轮一直在晃']) {
    assert.equal(observeTurn(undefined, front + sign)?.family, 'wheelIssue', sign);
    assert.equal(standaloneCluster(front + sign, tractor), undefined);
  }
  for (const q of [front, front + '轮子没晃', front + '没有轮子晃动', front + '如何防止轮胎鼓包']) {
    assert.notEqual(observeTurn(undefined, q)?.family, 'wheelIssue');
  }
});

test('同一轮辋位置按指定脚注查阅，追问保留脚注，禁止把双星当成解除禁令', () => {
  const small = front.replace('320/85R28', '420/85R28').replace('AL242146', 'AL242156').replace('位置 1', '位置 8');
  for (const [row, note, suffix] of [
    [front, '单星表示什么', 'wide'], [small, '双星是什么意思', 'kit'], [small, '单胎禁用条件是什么', 'ban'],
  ] as const) {
    const q = row.replace('表列多少', note);
    const fields = clusterFields(q);
    assert.ok(fields);
    assert.equal(fields.note, suffix);
    assert.equal(standaloneCluster(q, tractor)?.question, q);
    const original = selector(row);
    assert.deepEqual(selector(q), [original[0] + suffix, ...original.slice(1)]);
    assert.deepEqual(selector(clusterQuestion(fields)!), selector(q));
    assert.deepEqual(selector(q.replace(note, '双星和单星表示什么')), []);
    assert.deepEqual(selector(q.replace(note, note + '，怎么调')), []);
    assert.deepEqual(selector(q.replace('WF8X1', '')), []);
  }
});
