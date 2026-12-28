import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cabRimEdition, cabRimModel } from '../server/knowledge/cab-rims';
import { rimPageParts, rimTreadLocator, rimTreadSubjects } from '../server/knowledge/rim-tread';
import { clusterFields, clusterQuestion } from '../server/knowledge/rim-cluster';
import { sriModelEngines } from '../server/knowledge/sri-engines';
import { createDiagnosticService } from '../server/diagnosis/service';
import { standaloneCluster } from '../server/diagnosis/cluster-inquiry';

const rear = '欧洲／出口版随车手册 OMAL243877 03JUL2026。MW27 车架，法兰后桥（螺栓孔分布圆 275 mm），32 位轮辋，后胎 460/85R38 -R2，零件号 AL242126，图组 L32X2 位置 1，后轮距表列多少？';

test('6M 125 和 6M 140 按封面匹配不同的车架和发动机', () => {
  assert.equal(cabRimModel('OMAL243722', '6M 125')?.frame, 'MC47');
  assert.equal(cabRimModel('OMAL243791', '6m125')?.frame, 'MX27');
  assert.equal(cabRimEdition('OMAL243791')?.year, 'MY27');
  assert.equal(cabRimModel('OMAL243791', '6M 140')?.frame, 'MX47');
  assert.equal(cabRimModel('OMAL243877', '6M 140')?.frame, 'MM17');
  assert.equal(cabRimModel('OMAL243842', '6M 175'), undefined);
  assert.equal(cabRimModel('OMAL243877', '6M 210'), undefined);
  assert.equal(cabRimModel('OMAL243877', '6155M'), undefined);
  assert.equal(cabRimModel('OMAL243722', '6MH 155'), undefined);
});

test('MW27 的普通版和高地隙专表即使件号、胎号、位置相同也不能混查', () => {
  assert.equal(clusterFields(rear)?.issue, '03JUL2026');
  const hi = [...rimTreadSubjects(rear, '6MH 155')];
  const standard = [...rimTreadSubjects(rear, '6M 155')];
  assert.deepEqual(hi, ['轮辋表型rf275k326mh155al242126l32x2', '轮辋胎号460/85r38-r2', '轮辋栏1']);
  assert.deepEqual(standard, ['轮辋表型rf275k32mwal242126l32x2', '轮辋胎号460/85r38-r2', '轮辋栏1']);
  assert.deepEqual([...rimTreadSubjects(clusterQuestion(clusterFields(rear)!)!, '6mh155')], hi);
  assert.equal(rimTreadSubjects(rear.replace('MW27', 'MW17'), '6MH 155').size, 0);
  assert.equal(rimTreadSubjects(rear + '轮子松了还能开吗', '6MH 155').size, 0);
  assert.equal(rimTreadSubjects(rear.replace('位置 1', '位置 33'), '6MH 155').size, 0);
  const input = { brand: '约翰迪尔', model: '6MH 155' };
  assert.ok(standaloneCluster(rear + '无驾驶室', input)?.reply?.understanding.includes('带驾驶室'));
  assert.equal(standaloneCluster(rear + '轮子松了还能开吗', input), undefined);
});

test('图号不参与日期识别，单位 mm 不充当 MM 车架，VF 与胎纹后缀保持完整', () => {
  const mixed = rear.replace('MW27', 'MM').replace('460/85R38 -R2', 'VF 600/65R38').replace('L32X2', 'L32×2');
  assert.equal(clusterFields(mixed)?.frame, 'mm');
  assert.equal(clusterFields(mixed.replace('MM 车架，', ''))?.frame, undefined);
  assert.equal(clusterFields(mixed)?.tyre, 'vf600/65r38');
  assert.equal(clusterFields(mixed.replace('VF ', ''))?.tyre, '600/65r38');
  const eight = rear.replace('275', '335').replace('32 位', '8 位').replace('L32X2', 'I8X1');
  assert.equal(clusterFields(eight)?.axle, 'rf335');
  assert.equal(clusterFields(eight)?.diagram, 'i8x1');
  assert.equal(clusterFields(eight)?.issue, '03JUL2026');
  assert.equal(clusterFields(eight.replace('I8X1', 'RF16X1')), undefined);
});

test('实际页和印刷页一一对应，数量异常、缺页和其他机型不能借用', () => {
  const locator = 'PDF物理第611、593、610页，印刷第80A-27、80A-9、80A-26页（6MH 155）';
  assert.deepEqual(rimPageParts(locator), ['PDF物理第611页，印刷第80A-27页（6MH 155）',
    'PDF物理第593页，印刷第80A-9页（6MH 155）', 'PDF物理第610页，印刷第80A-26页（6MH 155）']);
  assert.equal(rimTreadLocator(locator, '6mh155'), 'PDF物理第611页，印刷第80A-27页；PDF物理第593页，印刷第80A-9页；PDF物理第610页，印刷第80A-26页');
  assert.equal(rimTreadLocator(locator, '6M 155'), '');
  for (const change of ['、593', '、80A-9', '80A-9']) {
    assert.equal(rimTreadLocator(locator.replace(change, ''), '6mh155'), '');
  }
});

test('驾驶室版的范围必须有本机车架、对应发动机和封面日期', () => {
  const scopeBoundary = '仅限约翰迪尔 6MH 155 的 OMAL243877 03JUL2026 英文欧洲／出口版随车手册，发动机按车架识别表与封面逐型核对，轮辋与轮胎按原表。适用年款及范围为 带驾驶室 MY25 起。6MH 155 MW27 配 6068U 或 6068L 或 6068G。';
  const view = { scopeBoundary, entryId: 'KB-JD-6M-OMAL243877-03JUL2026-RIM-P655-001',
    models: ['6MH 155'], requiredManualNumber: 'OMAL243877' };
  assert.deepEqual(sriModelEngines(view), { '6mh155': ['6068U', '6068L', '6068G'] });
  for (const missing of ['MW27', '6068G', '03JUL2026', 'MY25']) {
    assert.deepEqual(sriModelEngines({ ...view, scopeBoundary: scopeBoundary.replace(missing, '') }), {});
  }
});

test('轮距问题中报告轮子正在晃动，先给停车提示，不等待知识分片或模型', async () => {
  const blocked = (): never => { throw new Error('wheel emergency must not wait for lookup'); };
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => true, chat: blocked },
    { prepareRetrieval: blocked, retrieve: blocked });
  for (const diagnosisMode of ['auto', 'knowledge_only'] as const) {
    const response = await diagnose({ brand: '约翰迪尔', model: '6MH 155', diagnosisMode,
      history: [{ role: 'user', content: rear + '轮子晃了，还要继续开吗' }] });
    const text = response.choices[0].message.content;
    assert.match(text, /安全停车|停机/);
    assert.doesNotMatch(text, /2356|2136|轮距表值/);
    assert.equal(response.knowledgeSources?.length ?? 0, 0);
    assert.equal(response.diagnosisTrace?.aiAttempts, 0);
  }
});

const classic = '随车手册 OMAL229725 J5 欧洲版，MW 车架，三段式前桥（版本 2），16 位标准轮辋，前胎 320/90R50，零件号 AL242160，图组 LI16X3 位置 1，前轮距表列多少？';
const sixR = '随车手册 OMAL234699 07AUG2026 欧洲版，MW 车架，三段式前桥（版本 2），16 位标准轮辋，前胎 320/90R42，零件号 AL242110，图组 LI16X1 位置 1，前轮距表列多少？';

test('同一 MW 车架按 6155MH 专表选位置，不借用 6155M 或开放驾驶台表', () => {
  const keys = (model: string) => [...rimTreadSubjects(classic, model)];
  assert.deepEqual(keys('6155MH'), ['轮辋表型3f2k16mhal242160li16x3', '轮辋胎号320/90r50', '轮辋栏1']);
  assert.equal(keys('6155M')[0], '轮辋表型3f2k16mwal242160li16x3');
  assert.deepEqual(keys('6MH 155'), []);
  assert.deepEqual(keys('6210M'), []);
  assert.equal(cabRimEdition('OMAL229749'), undefined);
  assert.equal(cabRimEdition('OMAL229766')?.market, 'NA');
  assert.equal(cabRimModel('OMAL229676', '6140M')?.engines[0], '4045U');
  const open = classic + '无驾驶室';
  assert.ok(standaloneCluster(open, { brand: '约翰迪尔', model: '6155MH' })?.reply);
  assert.equal(rimTreadSubjects(open, '6155MH').size, 0);
});

test('七册带驾驶室的印次、车型与图组约束保留在查值条件中', () => {
  assert.equal(cabRimEdition('OMAL234699')?.year, 'MY22');
  assert.equal(clusterFields(sixR)?.issue, '07AUG2026');
  assert.equal(rimTreadSubjects(sixR, '6R 185').size, 3);
  assert.equal(rimTreadSubjects(sixR, '6R 145').size, 3);
  assert.equal(rimTreadSubjects(sixR, '6R 175').size, 0);
  assert.equal(rimTreadSubjects(sixR, '6145R').size, 0);
  assert.equal(cabRimModel('OMAL234641', '6R 185'), undefined);
  assert.equal(cabRimModel('OMAL234828', '6R 150'), undefined);
  assert.equal(rimTreadSubjects(sixR.replace('LI16X1', 'L32X1'), '6R 145').size, 0);
  assert.equal(rimTreadSubjects(sixR.replace('标准', ''), '6R 145').size, 0);
  assert.equal(rimTreadSubjects(sixR.replace('位置 1', '位置 17'), '6R 145').size, 0);
});

test('6145M 的 203 mm 分布圆不能套用同册 6140M 的列', () => {
  const q = '随车手册 OMAL229717 K5 北美版，MX 车架，法兰后桥分布圆 203 mm，16 位轮辋，后胎 16.9R34，零件号 AL218728，图组 LI16X1 位置 1，后轮距表列多少？';
  assert.equal(rimTreadSubjects(q, '6140M').size, 3);
  assert.equal(rimTreadSubjects(q, '6145M').size, 0);
  assert.equal(rimTreadSubjects(q.replace('203', '275'), '6145M').size, 3);
  assert.equal(rimTreadSubjects(q + '怎么装？', '6140M').size, 0);
});

test('改装车和手工拼装机只提示核对配置，现场险情仍交给安全路由', () => {
  const vehicle = { brand: '约翰迪尔', model: '6155MH' };
  for (const kind of ['改装车', '手搓的拖拉机', '小厂拼装机', '自制车']) {
    const q = kind + '，' + classic;
    const reply = standaloneCluster(q, vehicle);
    assert.equal(reply?.reply?.supportLevel, 'none');
    assert.match(reply?.reply?.understanding ?? '', /轮辋零件号/);
    assert.equal(reply?.question, undefined);
    assert.equal(standaloneCluster(q + '前轮突然松了', vehicle), undefined);
  }
});
