import { axleIndexKeys, axleSubjects } from '../server/knowledge/axle-chart';
import { changesMachine } from '../shared/machine-change';
import { rimTreadSubjects, rimTreadLocator } from '../server/knowledge/rim-tread';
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

test('6R 轮辋识别保存胎号、位置与前桥版本，拒绝混合或超界条件', () => {
  const tire = '三段式前桥（版本 1），16 位标准轮辋，前胎 VF 520/60R28，位置 12，前轮距是多少？';
  assert.deepEqual([...rimTreadSubjects(tire)], ['轮辋表型3f1n16', '轮辋胎号vf520/60r28', '轮辋栏12']);
  for (const q of [tire.replace('版本 1', '版本 12'), tire.replace('12', '17'),
    tire.replace('16 位', '8 位'), tire.replace('前胎', '后胎'), tire.replace('标准', '非标准'),
    tire + '或者位置 2，哪个合适？', tire + '能安装吗？', tire.replace('VF', '也许是 VF')]) {
    assert.deepEqual([...rimTreadSubjects(q)], [], q);
  }
  const where = 'PDF物理第393页，印刷第65-9页（6145R、6155R）；PDF物理第395页，印刷第65-11页（6155R）';
  assert.equal(rimTreadLocator(where, '6145r'), 'PDF物理第393页，印刷第65-9页');
  assert.equal(rimTreadLocator(where, '6155rh'), '');
  assert.equal(rimTreadLocator('PDF物理第393页，印刷第65-9页', '6145r'), '');
});

test('另换一台车和换车胎、车轮不能混淆', () => {
  for (const text of ['我另换一台拖拉机', '另外个车，换成 7R', '换辆车', '换个车问', '另一辆车']) assert.ok(changesMachine(text));
  for (const text of ['我得换个车轮', '另外一个车胎', '换车胎', '换个车灯', '方向盘歪了']) assert.equal(changesMachine(text), false);
});

test('7R 210 的胎侧标记、整桥档位和联装列必须全部命中，不借 7210R 的压力表', () => {
  const text = '后轮第48组VF650/75R42三联胎，载荷指数170，速度级别D，实测轴荷4536kg，基准胎压是多少？';
  const selectors = ['胎压规格后vf650/75r42三联胎', '胎压组别48', '胎压等级170d', '胎压轴荷4536'];
  assert.deepEqual([...axleSubjects(text)], selectors);
  assert.equal(sevenRTyreField('7R 210，' + text, { brand: '约翰迪尔' }), undefined);
  assert.equal(sevenRTyreField('7R，' + text, machine), 'pressure');
  assert.equal(axleSubjects(text.replace('VF650/75R42', 'LSW1000/45R32')).size, 4);
  assert.equal(axleSubjects(text.replace('VF650/75R42', '320/105R54')).size, 4);
  const keys = axleIndexKeys([[selectors[0]], [selectors[1]], [selectors[2], '胎压等级170b'], ['胎压轴荷4536,4763']]);
  assert.equal(keys?.length, 8);
  assert.ok(keys?.includes(selectors.join('＋')));
  assert.ok(!keys?.some(key => key.includes('4537')));
  for (const unsafe of ['，转向发飘', '，制动异常', '，Mitas', '，特瑞堡', '，仿佛是双胎', '，实测轴荷4800kg',
    '，犁沟内', '，还能继续吗', '，怎么打气', '，前装载机', '，速度级别B', '，另一个是170A8']) {
    assert.equal(axleSubjects(text + unsafe).size, 0, unsafe);
  }
  for (const invalid of [text.replace('后轮', '前轮'), text.replace('VF', 'HD'), text.replace('kg', 'lb'),
    text.replace('轴荷', '单胎重量'), text.replace('轴荷', '整机重量'), text.replace('170', '170或171'),
    text.replace('4536kg', '约4536kg'), text.replace('速度级别D，', ''), text.replace('载荷指数170，', '')]) {
    assert.equal(axleSubjects(invalid).size, 0, invalid);
  }
});

test('按原表每胎载荷查值，不把整桥重量或非额定胎压当成载荷指数', () => {
  const text = '双胎，载荷指数180，最大额定胎压下每条轮胎的最大载荷是多少？';
  assert.deepEqual([...axleSubjects(text)], ['胎载指数180', '胎载布置双胎']);
  assert.deepEqual(axleIndexKeys([['胎载指数179', '胎载指数180'], ['胎载布置双胎']]),
    ['胎载指数179＋胎载布置双胎', '胎载指数180＋胎载布置双胎']);
  for (const invalid of [text.replace('每条轮胎', '整车'), text.replace('最大额定胎压', '60 kPa'),
    text.replace('每条轮胎', '整桥'), text.replace('双胎', '单胎或双胎'), text.replace('指数180', '指数180至185'),
    text + '，外侧轮胎漏气', text + '，轴荷5500公斤']) assert.equal(axleSubjects(invalid).size, 0, invalid);
});

test('按原印胎号及桥型选择轮辋表，未写桥型与明确二段式分开', () => {
  const q = '约翰迪尔 6140M 北美版 OMAL213158 F4，前轮未分桥型表，8 位轮辋，前胎 320/85R34 -R1，位置 5，前轮距多少？';
  assert.deepEqual([...rimTreadSubjects(q)], ['轮辋表型frn8', '轮辋胎号320/85r34-r1', '轮辋栏5']);
  assert.equal([...rimTreadSubjects(q.replace('320/85R34 -R1', '10.5/80-18 -I3'))][1], '轮辋胎号10.5/80-18-i3');
  assert.equal([...rimTreadSubjects(q.replace('320/85R34 -R1', '480/70R-38'))][1], '轮辋胎号480/70r-38');
  for (const extra of ['改装', '普通', '标准', '二段式前桥', '三段式前桥（版本 1）', '后胎', '能调吗', '非标准', '位置 4']) {
    assert.equal(rimTreadSubjects(q + extra).size, 0, extra);
  }
  const r = '法兰后桥 2 位轮辋，后胎 VF 650/60R38，交付时的后轮距是多少？';
  assert.equal(rimTreadSubjects(r).size, 0);
  assert.equal([...rimTreadSubjects(r.replace('轮辋', '重型轮辋'))][0], '轮辋表型rrh2');
  assert.equal([...rimTreadSubjects(r.replace('轮辋', '普通轮辋'))][0], '轮辋表型rrn2');
  assert.equal(rimTreadSubjects(r.replace('轮辋', '普通重型轮辋')).size, 0);
});
