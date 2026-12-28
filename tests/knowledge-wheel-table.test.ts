import { configureIndexedModels, resolveScope } from '../server/knowledge/scope';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wheelInquiry } from '../server/diagnosis/wheel-inquiry';
import { wheelTableSubjects, wheelTableKeys, isWheelTable, wheelTableReference } from '../server/knowledge/wheel-table';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';
import type { KnowledgeChunk } from '../server/knowledge/types';

const wheel = '约翰迪尔 5090R，随车手册 OMSU53448 D8 北美版，多位置后轮 12.4R36，无隔套，A位轮距多少？';
const load = '约翰迪尔 6095MC，随车手册 OMAL226282 A0 欧洲版，驱动前桥，前装载作业不超过10 km/h，每轴两条轮胎 340/85R28，SRI 625 mm，LI 127A8/B，允许轴荷多少？';
const front = '约翰迪尔 5095M，整机序列号 NP400001，随车手册 OMTR124423 F3 北美版，多位置 MFWD 前轮 11.2R24，60 毫米隔套，A 位轮距多少？';

test('多位置轮距按前桥、轮胎、隔套和字母精确查表，别名只指向本行', () => {
  const keys = wheelTableKeys([['整机表型REAR'], ['整机胎号12.4R36', '整机胎号320/85R36'], ['整机栏位0MMA']]);
  assert.deepEqual(keys, [wheel, wheel.replace('12.4R36', '320/85R36')].map(q => [...wheelTableSubjects(q)].join('＋')));
  assert.deepEqual([...wheelTableSubjects(front)], ['整机表型mfwd', '整机胎号11.2r24', '整机栏位60mma']);
  assert.ok(matchesManualLookupTerm(front, '', '整机栏位60MMA'));
  assert.ok(!matchesManualLookupTerm(front, '', '整机栏位0MMA'));
  assert.equal(wheelTableKeys([['整机表型REAR'], ['整机胎号12.4R36'], ['轮辋栏1']]), undefined);
});

test('驱动前桥、后桥、工况和速度等级不可互换，允许轴荷不等于胎压', () => {
  const key = [...wheelTableSubjects(load)];
  assert.deepEqual(key, ['整机表型drivel', '整机胎号340/85r28', '整机栏位625li127a8/b']);
  assert.equal([...wheelTableSubjects(load.replace('前装载作业不超过10', '普通行驶≤40'))][0], '整机表型driven');
  assert.equal([...wheelTableSubjects(load.replace('驱动前桥，前装载作业不超过10', '后桥行驶不超过40'))][0], '整机表型rear');
  assert.ok(!matchesManualLookupTerm(load, '', '整机栏位625LI127A8'));
  for (const wrong of [
    wheel.replace('无隔套', ''), wheel.replace('A位', 'A或B位'), wheel.replace('12.4R36', '12.4R36-R4'),
    '改装车，' + wheel, wheel + '轮子晃，能继续开吗？', '高地隙型' + wheel, front.replace('60 毫米', '3 cm'),
    load.replace('每轴两条', '每轴四条'), load.replace('不超过10', '不超过40'), load.replace('允许轴荷', '胎压'),
    load.replace('625 mm', '625'), load.replace('LI 127A8/B', ''), load.replace('LI 127A8/B', 'LI 127A8/B 或 127D'),
  ]) assert.equal(wheelTableSubjects(wrong).size, 0, wrong);
});

test('追问只补回明确给出的条件，换车、增加症状和未知值不提供表值', () => {
  for (const [question, model, missing, answer] of [
    [wheel, '5090R', '无隔套，', '没有'],
    [wheel, '5090R', 'A位', 'A'],
    [load, '6095MC', 'LI 127A8/B，', '127A8/B'],
  ]) {
    const scope = { model, brand: '约翰迪尔', machineType: '拖拉机' };
    const first = { role: 'user' as const, content: question.replace(missing, '') };
    const reply = wheelInquiry([first], scope)?.reply;
    assert.equal(reply?.supportLevel, 'none', question);
    assert.equal(reply?.questions.length, 1);
    const second = { role: 'assistant' as const, content: reply!.understanding + reply!.questions[0].text };
    const history = [first, second, { role: 'user' as const, content: answer }];
    const got = wheelInquiry(history, scope)?.question;
    assert.ok(got);
    assert.deepEqual(wheelTableSubjects(got), wheelTableSubjects(question));
    assert.equal(wheelInquiry(history, { ...scope, model: '6120R' }), undefined);
    assert.equal(wheelInquiry(history, { ...scope, engineModel: '4045' }), undefined);
    assert.equal(wheelInquiry([first, second, { role: 'user', content: answer + '，轮胎冒烟了' }], scope), undefined);
    assert.equal(wheelInquiry([first, second, { role: 'user', content: '不知道' }], scope)?.question, undefined);
  }
});

test('整机轮胎表引用保留手册印次和两种页码，来源或机型不符不返回', () => {
  const row = {
    entryId: 'KB-JD-OMSU53448-D8-WPOS-P230-001', sourceId: 'SRC-JD-OMSU53448-D8-NA',
    requiredManualNumber: 'OMSU53448', requiredManualIssue: 'D8', requiredMarket: 'NA', models: ['5090R', '5100R', '5115R', '5125R'],
    locator: 'PDF物理第230页，印刷第280-10页', scopeBoundary: '限约翰迪尔 5090R、5100R、5115R、5125R，随车北美版 OMSU53448 D8。排除高地隙型。',
  } as KnowledgeChunk;
  assert.ok(isWheelTable(row));
  assert.ok(wheelTableReference(row, '5090R')?.citation.includes(row.locator!));
  assert.equal(wheelTableReference(row, '5090RH'), undefined);
  assert.equal(wheelTableReference({ ...row, requiredMarket: 'EU' }, '5090R'), undefined);
  assert.equal(wheelTableReference({ ...row, locator: '230' }, '5090R'), undefined);
  assert.equal(isWheelTable({ entryId: 'KB-JD-OMSU53448-D8-AXP-P230-001' }), false);
});


test('表中 LI 178D 不与另一品牌 178 机型混淆，额外声明的机型仍保留', () => {
  const machine = { brand: '约翰迪尔', model: '6145R', machineType: '拖拉机' };
  const text = '约翰迪尔 6145R，随车手册 OMAL218252 L4 北美版，后桥，行驶不超过40 km/h，每轴两条轮胎 VF710/70R38，SRI 925 mm，LI 178D，允许轴荷多少？';
  const fixture = ['178', '6145R'].map(model => ({ model, models: [model], source: '', heading: '', text: '' }));
  configureIndexedModels(fixture);
  try {
    const scope = resolveScope(text, machine);
    assert.deepEqual(scope.models, ['6145r']);
    assert.equal(scope.identityConflict, false);
    assert.ok(wheelTableSubjects(text).has('整机栏位925li178d'));
    const another = resolveScope(text.replace('LI 178D', '机型 178D'), machine);
    assert.ok(another.identityConflict || another.ambiguous || another.models.length !== 1);
  } finally {
    configureIndexedModels([]);
  }
});

test('按前桥驱动型式和工况定位，层级、花纹与速度符号要完整', () => {
  const text = '约翰迪尔 6110R，随车手册 OMAL219392 L4 北美版，非驱动前桥，前装载作业不超过10 km/h，每轴两条轮胎 10.00-16-F2，SRI 425 mm，层级 10PR，允许轴荷多少？';
  const fields = (q: string) => [...wheelTableSubjects(q)];
  assert.deepEqual(fields(text), ['整机表型plainl', '整机胎号10.00-16-f2', '整机栏位425li10pr']);
  assert.deepEqual(fields(text.replace('允许轴荷', '两胎合计承载能力')), fields(text));
  assert.equal(fields(text.replace('非驱动', '驱动'))[0], '整机表型drivel');
  assert.equal(fields(text.replace('前装载作业不超过10', '普通行驶≤40'))[0], '整机表型plainn');
  assert.notDeepEqual(fields(text.replace('-F2', '')), fields(text));
  assert.notDeepEqual(fields(text.replace('10PR', '12PR')), fields(text));
  for (const bad of ['不是' + text, text.replace('10PR', '10'), text.replace('10PR', '10PR或12PR'),
    text.replace('非驱动前桥', '前桥'), text.replace('两条', '四条'), text.replace('10 km', '40 km'),
    text.replace('允许轴荷', '单胎承载能力'), text.replace('10.00-16-F2', '10.00-16-F2或11L-15')]) {
    assert.deepEqual(fields(bad), [], bad);
  }
  const machine = { model: '6110R', brand: '约翰迪尔', machineType: '拖拉机' };
  const start = { role: 'user', content: text.replace('层级 10PR，', '') };
  const intake = wheelInquiry([start], machine)?.reply;
  assert.match(intake?.questions[0].text ?? '', /10PR/);
  const next = wheelInquiry([start, { role: 'assistant', content: intake!.topic + ' ' + intake!.questions[0].text },
    { role: 'user', content: '10PR' }], machine);
  assert.deepEqual(fields(next!.question!), fields(text));
});

test('带 SRI 的每轴两胎表不将 F2 或 F3 花纹误读成第二台车', () => {
  const machine = { brand: '约翰迪尔', model: '6110R', machineType: '拖拉机' };
  configureIndexedModels(['F2', 'F3', '6110R'].map(model => ({ model, models: [model], source: '', heading: '', text: '' })));
  try {
    for (const tyre of ['10.00-16-F2', '11L-15-F3', '14L-16.1-F2']) {
      const q = '约翰迪尔 6110R，随车手册 OMAL219392 L4 北美版，非驱动前桥，前装载作业不超过10 km/h，每轴两条轮胎 ' +
        tyre + '，SRI 425 mm，层级 10PR，允许轴荷多少？';
      assert.deepEqual(resolveScope(q, machine).models, ['6110r']);
      assert.equal(resolveScope(q, machine).identityConflict, false);
      const other = resolveScope(q + '另一台机型 F2', machine);
      assert.ok(other.identityConflict || other.ambiguous || other.models.length > 1);
    }
  } finally { configureIndexedModels([]); }
});
