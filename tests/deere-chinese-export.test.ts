import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { archiveApplicability, configureIndexedModels, manualNumbersIn, resolveScope } from '../server/knowledge/scope';
import type { KnowledgeChunk, ServiceOption } from '../server/knowledge/types';

const fixture: KnowledgeChunk = {
  source: 'synthetic', text: 'test', heading: 'test', brand: '约翰迪尔', models: ['7720', '7820', '7920'],
  version: 'OMAR194992 F5，简体中文出口版', requiredManualNumber: 'OMAR194992',
  requiredMarket: 'EXPORT', requiredManualIssue: 'F5',
};
const applies = (question: string, row = fixture) => archiveApplicability(row,
  resolveScope(question, { brand: '约翰迪尔', machineType: '拖拉机', model: '7720' }));
before(() => configureIndexedModels([fixture]));

test('封面编号可分写，型号、版次和序列号不能拼到编号中', () => {
  assert.deepEqual(manualNumbersIn('OMAR 194992 F5，OMAR194992 F5，整机编号 123456'), ['OMAR194992']);
  assert.deepEqual(manualNumbersIn('OMAR 7720 或 7920'), []);
  for (const version of ['OMAR 194992 F5', 'OMAR194992 F5', 'OMAR 194992，版次 F5']) {
    assert.equal(applies('随车手册 ' + version + ' 简体中文出口版 ACU 000177.17 是什么？'), 'matched', version);
  }
  for (const version of ['OMAR194992', 'OMAR194988 F5', 'OMAR194992 B4', 'OMAR 194992 F5 版本 B4',
    'OMAR194992 F5，OMAR194988 F5', '不是 OMAR194992 F5', '可能是中文出口版 OMAR194992 F5', '未核对随车手册 OMAR194992 F5']) {
    assert.equal(applies(version), undefined, version);
  }
});

test('文字语言不等于销售市场，中文和英文出口版不能互相替代', () => {
  for (const market of ['英文出口版', '英文手册', '日本版', '中国版', '国行', '法文版', '繁体中文版', '欧洲版', '南美洲版']) {
    assert.equal(applies('OMAR194992 F5 ' + market), undefined, market);
  }
  const en = { ...fixture, version: 'OMAR194992 F5 英文出口版' };
  assert.equal(applies('英文出口版 OMAR194992 F5', en), 'matched');
  for (const other of ['中文出口版', '中文版', '简体中文手册', '国内版']) {
    assert.equal(applies(other + ' OMAR194992 F5', en), undefined, other);
  }
});

test('选装件与控制器名称分开识别，不能仅凭报码确认配备', () => {
  for (const [requiredServiceOption, name, code] of [
    ['deere_f5_climatrak', 'ClimaTrak', 'ATC 000170.03'],
    ['deere_f5_powrquad', 'PowrQuad', 'PTQ'],
    ['deere_f5_tls', '三连杆悬架', 'SFA'],
    ['deere_f5_front_brakes', '前制动器', 'FBC'],
    ['deere_f5_optional_scv', '选装的选择控制阀', 'SCO'],
    ['deere_ivt', 'IVT', 'PTI'], ['deere_active_seat', '主动座椅', 'ASU'], ['deere_autotrac', 'AutoTrac', 'SSU'],
  ] as [ServiceOption, string, string][]) {
    const row = { ...fixture, requiredServiceOption };
    const q = '随车手册 OMAR 194992 F5 ' + code + ' ';
    assert.equal(applies(q + '配备' + name, row), 'matched', name);
    for (const extra of ['', '没有配备' + name, '未确认' + name]) assert.equal(applies(q + extra, row), undefined, name + extra);
  }
  for (const opt of ['IVT PowrQuad', 'PowrQuad Plus', 'AutoQuad', 'CommandQuad', 'PowerShift']) {
    assert.equal(applies('OMAR194992 F5 ' + opt, { ...fixture, requiredServiceOption: 'deere_f5_powrquad' }), undefined, opt);
  }
});

test('L3 在确认设备后才匹配，不能把提问、回忆不清或手册题头当作实装', () => {
  const doc: KnowledgeChunk = { ...fixture, models: ['9360R'], version: 'OMRE346368 L3，简体中文出口版',
    requiredManualNumber: 'OMRE346368', requiredManualIssue: 'L3' };
  configureIndexedModels([fixture, doc]);
  try {
    const match = (text: string, item: KnowledgeChunk) => archiveApplicability(item,
      resolveScope('约翰迪尔 9360R，随车手册 OMRE346368 L3。' + text + '。报码是什么意思？', { brand: '约翰迪尔', model: '9360R' }));
    for (const [key, name] of [
      ['deere_l3_front_brakes', '前制动器'], ['deere_l3_trailer_brakes', '拖车制动器'],
      ['deere_l3_itec', 'iTEC'], ['deere_l3_joystick', '单手柄控制'], ['deere_l3_filter', '排气滤清器'],
      ['deere_l3_manual', '手动换挡变速箱'], ['deere_powershift', 'PowerShift 动力换挡变速箱'],
      ['deere_l3_scv', '选择控制阀'], ['deere_l3_rtk', 'StarFire RTK'], ['deere_l3_ims', '农具管理系统 IMS'],
      ['deere_l3_trailer_lights', '拖车灯具'], ['deere_active_seat', '主动座椅'], ['deere_rear_pto', '后动力输出轴'],
      ['deere_jdlink', 'JDLink'], ['deere_starfire', 'StarFire'], ['deere_autotrac', 'AutoTrac'],
      ['rear_hitch', '后部悬挂'], ['front_hitch', '前置三点悬挂'],
    ] as const) {
      const item: KnowledgeChunk = key === 'front_hitch' ? { ...doc, requiredAttachment: key } : { ...doc, requiredServiceOption: key };
      assert.equal(match('实车配备' + name, item), 'matched', name);
      for (const prefix of ['我不确定是不是', '没有配备', '可能有', '假设有', '我记不清有没有', '是否配备', '说明书上写着', '手册中有', '说明书里写着，', '听别人说这车有', '网上说装了', '手册上看见']) {
        assert.equal(match(prefix + name, item), undefined, prefix + name);
      }
    }
    assert.equal(match('前制动器没反应', { ...doc, requiredServiceOption: 'deere_l3_front_brakes' }), 'matched');
    assert.equal(match('配备 StarFire', { ...doc, requiredServiceOption: 'deere_l3_rtk' }), undefined);
    assert.equal(match('配备 PowerShift 还是 IVT', { ...doc, requiredServiceOption: 'deere_powershift' }), undefined);
  } finally { configureIndexedModels([fixture]); }
});

test('同型号的 F9 和 L3 出口手册分别核对整机序列号、印次和实装配置', () => {
  const f9: KnowledgeChunk = { ...fixture, models: ['9230'], version: 'OMAR309179 F9 简体中文出口版',
    requiredManualNumber: 'OMAR309179', requiredManualIssue: 'F9', minimumMachineSerial: '013000',
    maximumMachineSerial: '015999', requiredServiceOption: 'deere_powershift' };
  const l3: KnowledgeChunk = { ...f9, version: 'OMRE312193 L3 简体中文出口版', requiredManualNumber: 'OMRE312193',
    requiredManualIssue: 'L3', minimumMachineSerial: '016000', maximumMachineSerial: '021999' };
  configureIndexedModels([fixture, f9, l3]);
  try {
    for (const [book, serial, correct] of [
      ['OMAR309179 F9', '013000', f9], ['OMAR309179 F9', '015999', f9], ['OMRE312193 L3', '016000', l3],
      ['OMRE312193 L3', '015999', undefined], ['OMAR309179 F9', '016000', undefined],
      ['OMAR309179 F9', '012999', undefined], ['OMAR309179 L3', '013000', undefined],
      ['OMRE312193 F9', '016000', undefined], ['OMAR309179 F9', '', undefined],
    ] as const) {
      const ask = (equipment: string) => resolveScope('随车手册 ' + book + '。整机序列号 ' + serial + '。' +
        equipment + '。PTP 000126.16 是什么意思？', { brand: '约翰迪尔', model: '9230' });
      for (const doc of [f9, l3]) {
        assert.equal(archiveApplicability(doc, ask('实车配备 PowerShift')), doc === correct ? 'matched' : undefined, book + serial);
        assert.equal(archiveApplicability(doc, ask('不清楚有没有 PowerShift')), undefined);
        assert.equal(archiveApplicability(doc, ask('实车装的是 IVT')), undefined);
        assert.equal(archiveApplicability(doc, ask('手册中有 PowerShift')), undefined);
        assert.equal(archiveApplicability(doc, ask('手册中有 PowerShift。实车也确实配备 PowerShift')),
          doc === correct ? 'matched' : undefined, book + serial);
        assert.equal(archiveApplicability(doc, ask('手册中有 PowerShift。实车没配 PowerShift')), undefined);
      }
    }
  } finally { configureIndexedModels([fixture]); }
});

test('履带式 RT 严格按下载原件 L3，目录 A4 或 C2、轮式 R 及猜测的前桥悬架不匹配', () => {
  const rt: KnowledgeChunk = { ...fixture, models: ['9460RT'], version: 'OMRE346369 L3 简体中文出口版',
    requiredManualNumber: 'OMRE346369', requiredManualIssue: 'L3', requiredAttachment: 'front_axle_suspension' };
  configureIndexedModels([fixture, rt, { ...rt, models: ['9460R'] }]);
  try {
    const match = (issue: string, equipment: string, model = '9460RT') => archiveApplicability(rt,
      resolveScope('随车手册 OMRE346369 ' + issue + '。' + equipment + '。SFA 000158.04 报码是什么意思？', { brand: '约翰迪尔', model }));
    assert.equal(match('L3', '实车配备前桥悬架'), 'matched');
    for (const issue of ['A4', 'C2', '']) assert.equal(match(issue, '实车配备前桥悬架'), undefined);
    assert.equal(match('L3', '实车配备前桥悬架', '9460R'), undefined);
    for (const prefix of ['没装', '是否配备', '手册上写着', '不清楚有没有', '大概有', '不是']) {
      assert.equal(match('L3', prefix + '前桥悬架'), undefined, prefix);
    }
  } finally { configureIndexedModels([fixture]); }
});

test('9430T 履带式 A9 需核对实装控制单元与前悬挂，报码或题头不能补配置', () => {
  const sco: KnowledgeChunk = { ...fixture, models: ['9430T'], version: 'OMAR291051 A9 简体中文出口版',
    requiredManualNumber: 'OMAR291051', requiredManualIssue: 'A9', minimumMachineSerial: '000001',
    maximumMachineSerial: '910999', requiredServiceOption: 'deere_sco', requiredAttachment: 'front_hitch' };
  const scu: KnowledgeChunk = { ...sco, requiredAttachment: undefined, requiredServiceOption: 'deere_scu' };
  const unit = '辅助液压控制单元 SCO';
  const front = '实车配备前置三点悬挂';
  const check = (row: KnowledgeChunk, answer: string, serial = '910999', model = '9430T') =>
    archiveApplicability(row, resolveScope('随车手册 OMAR291051 A9。整机序列号 ' + serial + '。' +
      answer + '。' + (row === sco ? 'SCO 001973.13' : 'SCU 000158.04') + ' 是什么意思？', { brand: '约翰迪尔', model }));
  configureIndexedModels([fixture, sco, scu]);
  try {
    const full = '实车配备' + unit + '。' + front;
    assert.equal(check(sco, full), 'matched');
    assert.equal(check(sco, full, '000001'), 'matched');
    for (const serial of ['911000', '000000', '']) assert.equal(check(sco, full, serial), undefined);
    assert.equal(check(sco, full, '910999', '9430'), undefined);
    assert.equal(check(scu, '实车配备豪华液压控制单元 SCU'), 'matched');
    assert.equal(check(scu, full), undefined);
    for (const answer of [front, '实车配备' + unit, '实车配备豪华液压控制单元 SCU。' + front,
      '实车配备' + unit + '。没有配备前置三点悬挂', '没配备' + unit + '。' + front,
      '手册上写着' + unit + '。' + front, '不知道有没有' + unit + '。' + front,
      '实车配备' + unit + '。不清楚有没有前置三点悬挂']) {
      assert.equal(check(sco, answer), undefined, answer);
    }
  } finally { configureIndexedModels([fixture]); }
});

test('履带式 AutoPowr 以实车确认为准，IVT 简称与其他变速箱不替代该表适用条件', () => {
  const row: KnowledgeChunk = { ...fixture, models: ['8330T'], version: 'OMAR287624 A9 简体中文出口版',
    requiredManualNumber: 'OMAR287624', requiredManualIssue: 'A9', minimumMachineSerial: '905000',
    requiredServiceOption: 'deere_autopowr' };
  configureIndexedModels([fixture, row]);
  try {
    const check = (equipment: string) => archiveApplicability(row, resolveScope(
      'OMAR287624 A9。整机序列号 905000。' + equipment + '。ACU 523953.02 什么意思？', { brand: '约翰迪尔', model: '8330T' }));
    assert.equal(check('实车配备 AutoPowr 变速箱'), 'matched');
    for (const say of ['配备 IVT', '无级变速箱', '未装 AutoPowr', '手册注明 AutoPowr', '听说有 AutoPowr',
      '实车配备 PowerShift，手册写着 AutoPowr', '配备 AutoPowr 还是动力换挡变速箱']) {
      assert.equal(check(say), undefined, say);
    }
  } finally { configureIndexedModels([fixture]); }
});
