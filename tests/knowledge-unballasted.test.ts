import { configureIndexedModels, resolveScope } from '../server/knowledge/scope';
import { weightColumnRiskText } from '../server/knowledge/unballasted';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wheelInquiry } from '../server/diagnosis/wheel-inquiry';
import { wheelTableSubjects, wheelTableReference, wheelTableKeys } from '../server/knowledge/wheel-table';

const seven = '约翰迪尔 7R 210，整机序列号 130001，随车手册 OMTA28701 G2 英文出口版，满油未加配重，1300 MFWD，IVT，前胎 420/85R34、后胎 320/105R54 单胎，前轴重量是多少？';
const metric = '约翰迪尔 8225R，随车手册 OMAR276030 C1 北美版，未加配重，1500 MFWD，IVT，前单胎、后单胎，47 组 320/90R54，前轴重量是多少？';
const full = '约翰迪尔 9230，整机序列号 016000，随车手册 OMRE312191 L3 英文出口版，满油未加配重，480/80R46 双胎，无悬挂无 PTO，前轴重量是多少？';

test('未加配重表按机型配置、轴位和轮胎查值，胎号别名沿用同一列', () => {
  const keys = wheelTableKeys([['整机表型LB2'], ['整机胎号480/80R46', '整机胎号18.4R46'], ['整机栏位0F']]);
  assert.deepEqual(keys, [full, full.replace('480/80R46', '18.4R46')].map(q => [...wheelTableSubjects(q)].join('＋')));
  assert.deepEqual([...wheelTableSubjects(metric)], ['整机表型kg1500ivt11g47', '整机胎号320/90r54', '整机栏位wtf']);
  assert.ok(wheelTableSubjects(metric.replace('前轴重量', '前后轴占比')).has('整机栏位wts'));
  assert.ok(wheelTableSubjects(full.replace('无悬挂无 PTO', '有 PTO 无悬挂').replace('前轴重量', '后轴重')).has('整机栏位2r'));
  assert.ok(wheelTableSubjects(metric.replace('后单胎', '后三联胎')).has('整机表型kg1500ivt13g47'));
});

test('重量不替代轴荷限值或配重建议，缺失或相互冲突的配置不猜测', () => {
  for (const text of [
    full.replace('满油', ''), full.replace('满油', '半箱油'), full.replace('双胎', '单胎或双胎'),
    full.replace('无悬挂无 PTO', ''), full.replace('前轴重量', '前轴允许轴荷'), full + '配重该加多少？',
    full.replace('未加配重', '不确定有没有加配重'), full.replace('多少', '多少比例'),
    metric.replace('IVT', ''), metric.replace('47 组', ''), metric.replace('前单胎', ''),
    metric.replace('未加配重', '已加配重'), metric.replace('前轴重量是多少', '前后轴占比是多少公斤'),
    '改装过的' + metric, 'OMAR276030 P2，' + metric,
  ]) assert.equal(wheelTableSubjects(text).size, 0, text);
});

test('缺轮胎数量或组别时只补充一项，出现新故障后不续接重量问题', () => {
  for (const [question, model, missing, answer] of [
    [metric, '8225R', '47 组 ', '第47组'],
    [full, '9230', ' 双胎', '双胎'],
    [seven, '7R 210', ' 单胎', '单胎'],
  ]) {
    const scope = { model, brand: '约翰迪尔', machineType: '拖拉机' };
    const first = { role: 'user' as const, content: question.replace(missing, '') };
    const reply = wheelInquiry([first], scope)?.reply;
    assert.equal(reply?.supportLevel, 'none', question);
    assert.equal(reply?.questions.length, 1);
    const second = { role: 'assistant' as const, content: reply!.understanding + reply!.questions[0].text };
    const history = [first, second];
    const got = wheelInquiry([...history, { role: 'user', content: answer }], scope)?.question;
    assert.ok(got);
    assert.deepEqual(wheelTableSubjects(got), wheelTableSubjects(question));
    for (const content of ['不清楚', answer + '，轮胎冒烟了', answer + '，但是改装过']) {
      assert.equal(wheelInquiry([...history, { role: 'user', content }], scope)?.question, undefined);
    }
  }
});

test('仅完整查重句和缺轮胎数的原表问句把 PTO 视作选装栏，故障与安全问题原样保留', () => {
  for (const question of [full, full.replace(' 双胎', ''), full.replace('无悬挂无 PTO', '有 PTO 无悬挂')]) {
    assert.ok(!weightColumnRiskText(question).includes('PTO'));
  }
  for (const question of ['PTO 轴有异响', '拆检 PTO 怎么做？', full + '转向失灵', 'PTO 失控了，' + full,
    full + '能开 PTO 吗？', full.replace('无 PTO', 'PTO 卡死了'), '配重不对，PTO 挂不上']) {
    assert.equal(weightColumnRiskText(question), question);
  }
});

test('20.8R42 是英制胎号，不会切换到 8R 系列，明确给出的第二个机型仍有冲突', () => {
  const context = { brand: '约翰迪尔', model: '9410R', machineType: '拖拉机' };
  const q = '约翰迪尔 9410R，随车手册 OMRE346324 L3 欧洲版，满油未加配重，20.8R42 双胎，无悬挂无 PTO，前轴重量是多少？';
  configureIndexedModels(['9410R', '8R', '8330'].map(model => ({ model, models: [model], source: '', heading: '', text: '' })));
  try {
    for (const text of [q, q.replace(' 双胎', '')]) {
      const scope = resolveScope(text, context);
      assert.equal(scope.identityConflict, false);
      assert.deepEqual(scope.models, ['9410r']);
      assert.equal(resolveScope(text + ' 另一台型号 8330。', context).identityConflict, true);
    }
  } finally {
    configureIndexedModels([]);
  }
});

test('7R 210 以完整前后胎和表列桥型查重量，不复用 7210R 或相邻行', () => {
  const keys = ['整机表型7rmivt1f420/85r34', '整机胎号320/105r54', '整机栏位wtf'];
  for (const q of [seven, seven.replace('IVT', 'AutoPowr'), seven.replace('前轴重量是多少', '前轴重多少千克')]) {
    assert.deepEqual([...wheelTableSubjects(q)], keys);
  }
  assert.ok(wheelTableSubjects(seven.replace('1300 MFWD', 'TLS Plus')).has('整机表型7rpivt1f420/85r34'));
  assert.ok(wheelTableSubjects(seven.replace('1300 MFWD', 'TLS')).has('整机表型7rlivt1f420/85r34'));
  assert.ok(wheelTableSubjects(seven.replace('320/105R54', 'IF710/70R42')).has('整机胎号if710/70r42'));
  for (const bad of [seven.replace('7R 210', '7210R'), seven.replace('满油', ''), seven.replace('前胎 420/85R34', ''),
    seven.replace('320/105R54', ''), seven.replace('1300 MFWD', '1300 MFWD 或 TLS'), seven.replace('单胎', ''),
    seven.replace('前轴重量', '允许轴荷'), seven + '可以加多少配重？', seven.replace('后胎', '改装后胎')]) {
    assert.equal(wheelTableSubjects(bad).size, 0, bad);
  }
});

test('7R 表格按物理页和印刷页逐项引用，车型和机号必须在原件内', () => {
  const row = { entryId: 'KB-JD-OMTA28701-G2-W7-P306-001', sourceId: 'SRC-JD-OMTA28701-G2-EXPORT', source: '', heading: '', text: '',
    requiredManualNumber: 'OMTA28701', requiredManualIssue: 'G2', requiredMarket: 'EXPORT' as const, models: ['7R 210'],
    scopeBoundary: '限约翰迪尔 7R 210，随车英文出口版 OMTA28701 G2，整机序列号 130001 至 135000。',
    minimumMachineSerial: '130001', maximumMachineSerial: '135000', locator: 'PDF物理第306、304页，印刷第100-15、100-13页' };
  assert.ok(wheelTableReference(row, '7R 210')?.citation.includes(row.locator));
  assert.equal(wheelTableReference(row, '7210R'), undefined);
  assert.equal(wheelTableReference({ ...row, maximumMachineSerial: undefined }, '7R 210'), undefined);
  assert.equal(wheelTableReference({ ...row, locator: row.locator.replace('、100-13', '') }, '7R 210'), undefined);
});
