import { diagramReference } from '../server/diagnosis/reply';
import { assessSuggestedAction } from '../server/diagnosis/answerGuard';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { figureLabelKeys, figureLabelQuery, figureLabelReference, standaloneFigureId } from '../server/knowledge/figure-legend';
import { resolveScope } from '../server/knowledge/scope';
import type { KnowledgeChunk } from '../server/knowledge/types';

test('图注按编号查阅可带市场、日期版次和前缀机号，不能吞掉另一版或额外动作', () => {
  assert.ok(standaloneFigureId('北美版， 查阅 ，随车手册 ', 'L3'));
  assert.ok(standaloneFigureId('欧洲版，版次 07aug2026， 查阅 ，随车手册 07aug2026', '07AUG2026'));
  assert.ok(standaloneFigureId('澳大利亚版， 查阅，随车手册 ，整机序列号 NP000001', 'L3', 'NP000001'));
  for (const extra of ['，怎么换', '，版次 10jul2026', '，整机序列号 NP000002', '，再看故障码']) {
    assert.equal(standaloneFigureId('欧洲版，查阅，随车手册 ' + extra, '07AUG2026', 'NP000001'), false);
  }
});

const identity = { machineType: '拖拉机', brand: '约翰迪尔', model: '9230' };
const prefix = '约翰迪尔 9230，整机序列号 013000，随车手册 OMAR309179 F9 简体中文出口版，';
const question = prefix + '印刷第 155-3 页图里 K1 是什么？';
const label = (text: string) => figureLabelQuery(text, identity.model);

test('印刷页、PDF 页和图中标号各自精确匹配，K1 不被当成版次或机型', () => {
  assert.equal(label(question), '155-3:s:k1');
  assert.equal(label(prefix + 'PDF 物理第 339 页图中标号 K1 代表什么？'), '339:s:k1');
  assert.equal(label(prefix + '第 339 页图中标号 K1 代表什么？'), undefined);
  assert.equal(label(prefix + '图里 K1 是什么？'), undefined);
  const scope = resolveScope(question, identity);
  assert.deepEqual(scope.manualIssues, ['F9']);
  assert.deepEqual(scope.models, ['9230']);
  assert.equal(scope.machineSerial, '013000');
  assert.equal(resolveScope(question + '版次 K1', identity).manualIssues?.includes('K1'), true);
});

test('名称反查保留带引号的按钮名，螺钉规格不能替换真正声明的机型', () => {
  assert.equal(label(prefix + '图注里““确认”按钮”在哪一页？'), 'n:“确认”按钮');
  assert.equal(label(prefix + '第 40-3 页图中“有头螺钉，M22”是哪个标号？'), '40-3:n:有头螺钉,m22');
  assert.deepEqual(resolveScope(prefix + '图中“M20有头螺钉”在哪一页？', identity).models, ['9230']);
  const other = resolveScope(prefix + '图中“M20有头螺钉”在哪一页？机型 M20', identity);
  assert.ok(other.identityConflict || other.models.length > 1);
});

test('图示仅用于单独查图，维修、冲突和危险描述不落到图注答案', () => {
  for (const extra of ['怎么拆？', '要拧多少牛米？', '启动不了怎么办', '转向失控', '另有图中 A', '还要看 155-4']) {
    assert.equal(label(question + extra), undefined);
    assert.equal(label(extra + question), undefined);
  }
});

test('补充分册须从自身的摘要、页码和标号取得答案，不能继承主册页码', () => {
  const text = '图中 A 指“试验标记”。见《图示》。';
  const locator = 'PDF物理第51页，印刷第25-3页';
  const view = { entryId: 'KB-JD-TEST-L1-LEGEND-P48-A', entryType: '机型资料',
    applicability: 'matched', sourceId: 'S2', locator,
    text: '- 手册要点：' + text + '\n- 依据 S2｜' + locator + '｜A—试验标记' } as KnowledgeChunk;
  assert.equal(figureLabelReference(prefix + 'PDF第51页图中 A 是什么？', view, '9230')?.text, text);
  assert.equal(figureLabelReference(prefix + 'PDF第48页图中 A 是什么？', view, '9230'), undefined);
  assert.deepEqual(figureLabelKeys({ ...view, sourceId: 'S1' }), []);
  assert.deepEqual(figureLabelKeys({ ...view, locator: locator.replace('51', '48') }), []);
  assert.deepEqual(figureLabelKeys({ ...view, text: view.text.replace('A—', 'B—') }), []);
});

test('只允许独立的跨接软管图注，不能把部件名当作跨接操作许可', () => {
  assert.equal(assessSuggestedAction('图中 A 指“跨接软管”。见《液压系统预热》。').restricted, false);
  for (const question of ['跨接软管', '直接跨接继电器', '图中 A 指“跨接软管”并跨接启动', '图中 A 指“跨接软管”。跨接开关。']) {
    assert.equal(assessSuggestedAction(question).restricted, true);
  }
});

test('英文图注按整名支持原文和中文查找，中文底本保留配置限定语', () => {
  const locator = 'PDF物理第50页，印刷第15-1页';
  const name = '离合器踏板（Clutch Pedal）';
  const summary = '图中 A 指“' + name + '”。见《Vehicle Controls》。';
  const view = { entryId: 'KB-JD-OMAL211531-L3-LEGEND-P50-A', entryType: '机型资料', source: 'cards/测试-英文图示标号与名称.md',
    applicability: 'matched', sourceId: 'S2', locator,
    text: '- 手册要点：' + summary + '\n- 依据 S2｜' + locator + '｜A—' + name } as KnowledgeChunk;
  const ask = (term: string) => prefix + '印刷第15-1页图中“' + term + '”是哪个标号？';
  for (const term of [name, '离合器踏板', 'Clutch Pedal', 'clutch pedal']) {
    assert.equal(figureLabelReference(ask(term), view, '9230')?.text, summary);
  }
  assert.equal(figureLabelKeys(view).length, 11);
  assert.equal(figureLabelReference(ask('离合器'), view, '9230'), undefined);
  assert.equal(figureLabelReference(ask('Clutch Pedal'), { ...view, source: '中文图注.md' }, '9230'), undefined);
  assert.equal(figureLabelReference(ask('Clutch Pedal'), { ...view, applicability: 'pending' }, '9230'), undefined);
});

test('图注内销、螺钉、继电器和转速挡不能冒充机号、机型或动力类型', () => {
  for (const term of ['Pin', 'Electrical', '电动多功能操纵杆', 'Softkey, PTO Speed 1000', '动力输出轴转速挡 1000E',
    'Electric Heating Element', 'Fuel Cooler (only for 5075E)', '5060E,5070E, and 5080E 4-Cylinders Engine Tractors',
    'Electric Fuel Shut-Off', '9-Pin Harness', 'Fuses F01PLB', 'Relay K02PLB', 'Relays/diodes K03', '继电器 K02', 'Pin in Vertical (Float) Position',
    'Cap Screws, M22', 'M20 螺栓', 'M16 x 45 Hex Head Cap Screw (4 Used)', 'Headlights Relay (K27)', '弹簧锁销（L12491）']) {
    const q = prefix + '图注里“' + term + '”在哪一页？';
    const info = resolveScope(q, identity);
    assert.deepEqual(info.models, ['9230'], term);
    assert.equal(info.machineSerial, '013000', term);
    assert.ok(!info.electric && !info.identityConflict, term);
    assert.ok(resolveScope('机型 M20，' + q, identity).identityConflict, term);
  }
  assert.ok(resolveScope('电动拖拉机，' + prefix + '图注里“Electrical”在哪一页？', identity).electric);
  assert.ok(resolveScope(prefix + '图注里“机型 M20”在哪一页？', identity).identityConflict);
  assert.equal(label(prefix + '图注里“Pin”在哪一页？我能继续开吗？'), undefined);
  assert.equal(label(prefix + '印刷第50J-6页图里 F1 是什么？'), '50j-6:s:f1');
  assert.equal(label(prefix + 'PDF物理第208页图中标号 B2 代表什么？'), '208:s:b2');
  assert.equal(label(prefix + '图里 F1 是什么？'), undefined);
});

test('危险小节标题仅引用中性章节，图注自身或提问涉及操作时不放行', () => {
  const locator = 'PDF物理第105页，印刷第70B-1页';
  const q = prefix + '印刷第70B-1页图里 A 是什么？';
  const section = 'Selective Control Valve Operation · Connect or Disconnect High-Pressure Hoses';
  const item = (name: string, chapter = section) => ({
    entryId: 'KB-JD-OMSU65872-C2-LEGEND-P105-A', entryType: '机型资料',
    source: 'cards/测试-英文图示标号与名称.md', applicability: 'matched', sourceId: 'S1', locator,
    text: '- 手册要点：图中 A 指“' + name + '”。见《' + chapter + '》。\n- 依据 S1｜' + locator + '｜A—' + name,
  } as KnowledgeChunk);
  const printed = item('Coupler Cover (4 or 6 used)');
  assert.equal(diagramReference(q, [printed], '9230')?.text,
    '图中 A 指“Coupler Cover (4 or 6 used)”。见《Selective Control Valve Operation》。');
  assert.ok(printed.text.includes(section));
  assert.equal(diagramReference(q, [item('Disconnect High-Pressure Hoses')], '9230'), undefined);
  assert.equal(diagramReference(q, [item('Cover', 'Disconnect High-Pressure Hoses · Operation')], '9230'), undefined);
  assert.equal(diagramReference(q + ' 怎么拆？', [printed], '9230'), undefined);
});
