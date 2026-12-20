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
      for (const prefix of ['我不确定是不是', '没有配备', '可能有', '假设有', '我记不清有没有', '是否配备', '说明书上写着']) {
        assert.equal(match(prefix + name, item), undefined, prefix + name);
      }
    }
    assert.equal(match('前制动器没反应', { ...doc, requiredServiceOption: 'deere_l3_front_brakes' }), 'matched');
    assert.equal(match('配备 StarFire', { ...doc, requiredServiceOption: 'deere_l3_rtk' }), undefined);
    assert.equal(match('配备 PowerShift 还是 IVT', { ...doc, requiredServiceOption: 'deere_powershift' }), undefined);
  } finally { configureIndexedModels([fixture]); }
});
