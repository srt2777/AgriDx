import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';
import { rearTreadLookup, rearTreadSubjects } from '../server/knowledge/rear-tread';
import { resolveScope } from '../server/knowledge/scope';

const single = '后轮距表，钢轮单胎，后胎规格 320，轮位 D，2808 mm 车桥最大轮距，原表数值是什么？';
const dual = '后轮距表，钢驱动轮双胎，后胎规格 800，左列位置 IN，右列位置 OUT，右列最小轮距，双胎 10 英寸加长栏';
const air = '实车配备挂车气制动，铸轮 Dish In，胎宽小于 800 mm，内配重方案 2，最小轮距原表标注什么？';
const crop = '铸驱动轮后双胎行距表，后胎规格 480，行距 32 英寸，110.5 英寸车桥双胎轮毂加长栏的原表标注是什么？';
const contains = (q: string, term: string) => matchesManualLookupTerm(q, q.replace(/\s/g, ''), term);

test('后轮距查表区分单胎轮位、轮型和原表公英制车桥长度', () => {
  const expected = new Set(['后距表型ss', '后距胎号320', '后距轮位d', '后距栏s2808n']);
  assert.deepEqual(rearTreadSubjects(single), expected);
  assert.deepEqual(rearTreadSubjects(single.replace('2808 mm', '110.5 英寸')), expected);
  assert.ok(contains(single, '后距表型SS'));
  for (const term of ['后距胎号380', '后距表型CS', '后距栏s3012n', '后距栏s0n', '后距轮位o', '后距轮位d-p']) {
    assert.ok(!contains(single, term));
  }
});

test('双胎的左右列位置和加长件标记均须明确，不把轮位当成拖拉机侧别', () => {
  assert.deepEqual(rearTreadSubjects(dual), new Set(['后距表型sd', '后距胎号800', '后距轮位in-out', '后距栏r0b']));
  assert.ok(contains(dual.replace('10 英寸', '15 英寸'), '后距栏r0a'));
  assert.ok(contains(dual.replace('双胎 10 英寸加长栏', '无上标栏'), '后距栏r0n'));
  for (const q of [dual.replace('左列位置 IN', ''), dual.replace('右列位置 OUT', ''), dual.replace('右列最小', '最小'),
    dual.replace('右列最小', '右侧最小'), dual.replace('10 英寸', '10 毫米'), dual.replace('双胎 10 英寸加长栏', ''),
    dual + '，也可能是双胎 15 英寸加长栏', dual + '，无脚注栏']) assert.equal(rearTreadSubjects(q).size, 0);
});

test('挂车气制动查表区分轮盘、胎宽和方案，缺装、液压或配置不明不借用', () => {
  const vehicle = { brand: '约翰迪尔', machineType: '拖拉机', model: '7210R' };
  const equipped = (q: string) => !!resolveScope(q, vehicle).serviceOptions?.includes('deere_j5_air_trailer');
  assert.deepEqual(rearTreadSubjects(air), new Set(['后距气轮cilt', '后距配重2']));
  assert.equal(equipped(air), true);
  assert.ok(contains(air.replace('小于', '等于').replace('Dish In', 'Dish Out'), '后距气轮coeq'));
  for (const part of ['未装挂车气制动', '实车配备液压挂车制动', '挂车气制动已拆除', '不确定挂车气制动', '只装气制动']) {
    assert.equal(equipped(air.replace('实车配备挂车气制动', part)), false);
  }
  for (const q of [air.replace('小于', '大于'), air.replace('小于', ''), air.replace('Dish In', ''),
    air.replace('方案 2', '方案 22'), air + '，配重方案 3', air.replace('800', '820')]) assert.equal(rearTreadSubjects(q).size, 0);
});

test('作物行距、车桥长度和双胎最小间距是不同字段', () => {
  assert.deepEqual(rearTreadSubjects(crop), new Set(['后距行胎480', '后距行距32', '后距行栏110.5']));
  assert.ok(contains(crop.replace('110.5', '118.5'), '后距行栏118.5'));
  assert.ok(contains('后双胎间距，断面 480 mm，最小值是多少？', '后距间距480'));
  for (const q of [crop.replace('32 英寸', '32 mm'), crop.replace('铸', '钢'), crop.replace('32', '30 到 32'),
    crop + '，行距 30 英寸', '后双胎间距，断面 48 mm，最小值是多少？']) assert.equal(rearTreadSubjects(q).size, 0);
});

test('冲突、含糊、跨表、不同尺寸或安装判断均不能选出后轮距读数', () => {
  for (const q of [single + ' 3012 mm 车桥', single + ' 轮位 OUT', single + ' 或铸轮单胎',
    single.replace('钢轮单胎', '钢轮单胎或铸轮单胎'), single.replace('320', '320/85R38'), single.replace('320', '3200'),
    single.replace('2808', '2808.5'), single.replace('2808 mm', '2808 cm'), single.replace('最大', '最大或最小'),
    '不是' + single, single + '，这个能用吗？', single + '，安全间隙是多少？', single + '，前轮也适用吗？',
    single + '，装内配重时', single + '，最小轮距', dual + crop]) assert.equal(rearTreadSubjects(q).size, 0, q);
});

test('只有独立的原表读数提问才收窄候选，出现症状或其他要求保留安全评估', () => {
  for (const item of [single, dual, crop, air]) {
    assert.equal(rearTreadLookup('拖拉机 英文出口版随车手册 OMRE579770 J5，整机序列号 080001。' + item).tableOnly, true);
    for (const risk of ['刹不住', '还有异响', '高压油管在喷油', '方向沉重', '能继续开吗', '转向失灵', '另外一个问题']) {
      assert.equal(rearTreadLookup(item + risk).tableOnly, false, risk);
    }
  }
});
