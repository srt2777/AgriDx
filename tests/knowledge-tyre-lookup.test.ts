import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sevenRTyreField, standaloneTyreField, tyreFailure } from '../server/knowledge/tyre-lookup';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';

const machine = { model: '7210R', brand: '约翰迪尔', machineType: '拖拉机' };
const pressure = '前轮42组380/85R34单胎，载荷指数145，速度级别A8，实测轴荷1814kg，原表基准胎压是多少？';

test('7R 外胎规格、轮距和轴荷查表保持独立', () => {
  assert.equal(sevenRTyreField('7R 外侧轮胎规格？', {}), 'outerSize');
  assert.equal(sevenRTyreField('后双胎外侧胎多大？', machine), 'outerSize');
  assert.equal(sevenRTyreField('外侧轮胎什么规格', { ...machine, brand: '久保田' }), undefined);
  assert.equal(sevenRTyreField('外侧轮胎规格？', { ...machine, model: '7230' }), undefined);
  assert.equal(standaloneTyreField('夹式双胎，铸造后轮的最大外轮距是多少？', machine), 'outerTread');
  assert.equal(standaloneTyreField('夹式双胎，钢制后轮的外轮距上限是多少？', machine), 'outerTread');
  assert.equal(standaloneTyreField(pressure, machine), 'pressure');
  for (const suffix of ['还伴有转向异常', '另外制动失灵', '油封有问题', '热机能否开盖', '其他未识别词']) {
    assert.equal(standaloneTyreField(pressure + suffix, machine), undefined);
  }
  assert.equal(matchesManualLookupTerm(pressure, pressure, '载荷档145'), false);
  const load = '前轮载荷指数145，单胎每胎最大载荷是多少？';
  assert.equal(matchesManualLookupTerm(load, load, '载荷档145'), true);
});

test('轮胎损伤的实际报告不作普通查表请求', () => {
  for (const q of ['爆胎了', '轮胎侧面鼓包了', '外侧轮胎爆裂还能继续开吗', 'the tire burst']) {
    assert.ok(tyreFailure(q));
    assert.equal(sevenRTyreField(q + '，外侧胎多大？', machine), undefined);
  }
});
