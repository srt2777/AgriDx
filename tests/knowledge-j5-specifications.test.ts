import assert from 'node:assert/strict';
import test from 'node:test';
import { j5SpecificationOptions } from '../server/knowledge/j5-specifications';

function options(phrase: string, model = '7210r') {
  return new Set(j5SpecificationOptions(phrase, model).map(option => option.slice('deere_j5_spec_'.length)));
}

test('J5 排放、速度标准、排量和燃油表按机型及单一配置匹配', () => {
  assert.ok(options('97/68/EC').has('ec'));
  assert.ok(options('ECE-R24').has('ece'));
  assert.ok(options('Stage IV，IVT，G49', '7310r').has('iv_f4'));
  assert.ok(options('Tier II，CommandQuad，G48').has('cq_t2'));
  assert.ok(options('FT4，e23，G48', '7230r').has('e23_f4'));
  assert.ok(options('9.0 L', '7290r').has('90'));
  assert.ok(options('6.8 L', '7270r').has('68'));
  for (const [q, model, key] of [
    ['97/68/EC 与 ECE-R24', '7210r', 'ece'], ['97/68/EC 与 ECE-R24', '7210r', 'ec'],
    ['EPA Tier 2，IVT，G47', '7250r', 'iv_t2'], ['Stage III，IVT，G47', '7230r', 'iv_t2'],
    ['EPA Final Tier 4、Tier 2，IVT，G47', '7230r', 'iv_f4'],
    ['FT4，CommandQuad，G48', '7250r', 'cq_f4'], ['FT4，e23，G47', '7230r', 'e23_f4'],
    ['FT4，e23，G49', '7210r', 'e23_f4'], ['FT4，e23，G47、G48', '7290r', 'e23_f4'],
    ['FT4，IVT 和 e23，G48', '7250r', 'iv_f4'], ['FT4，e23，G48', '7210'], ['Tier 2，6.8 L', '7290r', '68'],
    ['9 L', '7270r', '90'], ['6.8 L', '7310r', '68'], ['6.8 L 或 9.0 L', '7210r', '68'],
  ]) assert.ok(!options(q, model).has(key || 'e23_f4'), q);
});

test('J5 装备否定、缺省和冲突问法不选择具体读数', () => {
  for (const [source, key] of [
    ['63 cc 主泵', 'pump_63'], ['前置 SCV', 'front_scv'], ['TLS Plus', 'maint_tls'],
    ['驾驶室悬挂', 'cab_suspension'], ['选装油水分离器', 'separator'], ['双波束雷达', 'radar'],
    ['豪华型稳定器', 'stabiliser'], ['ACS', 'acs'], ['CommandCenter 4100', '4100'],
    ['1150 系列 MFWD 前桥', '1150'], ['前 PTO', 'front_power'],
  ]) {
    assert.ok(options('实车配备 ' + source).has(key), source);
    for (const before of ['没有配备 ', '不带 ', '未确认 ', '并非 ', '没装 ', '可能是 ', '无 ', '没有 ', '不确定是否配备 ']) {
      assert.ok(!options(before + source).has(key), before + source);
    }
  }
  assert.ok(options('轮毂不带制动器').has('hub_plain'));
  assert.ok(!options('轮毂不带制动器').has('hub_brake'));
  assert.ok(options('TLS 无前制动').has('tls_plain'));
  assert.ok(!options('TLS 不带前制动').has('tls_braked'));
  assert.ok(options('e23 不带辅助储油箱').has('aux_e23_no'));
  assert.ok(options('IVT 带辅助储油箱').has('aux_iv_yes'));
  for (const [q, key] of [
    ['63 cc 和 85 cc 主泵', 'pump_63'], ['163 cc 主泵', 'pump_63'], ['630 cc 主泵', 'pump_63'],
    ['前置 SCV 和后置 SCV', 'front_scv'], ['IVT e23 带辅助储油箱', 'aux_iv_yes'],
    ['1150 1300 MFWD', '1150'], ['两驱 1150 MFWD', '1150'], ['轮毂带制动及无制动', 'hub_plain'],
    ['TLS Plus 和 MFWD', 'maint_axle'], ['TLS Plus 不是限滑', 'tls_slip'],
    ['车型是两驱但配 TLS Plus 差速锁', 'tls_lock'], ['后桥轴径 100mm，特长轴', 'long_100'],
    ['CommandCenter 4100 和 4600', '4600'], ['静液压转向与 ACS', 'acs'],
    ['后桥 100 mm 快换接头', 'quick_100_std'], ['后桥 100 mm 标准和选装快换接头', 'quick_100_std'],
  ]) assert.ok(!options(q).has(key), q);
});

test('J5 前后 PTO 不能混用，三速经济挡与常规挡分开', () => {
  assert.ok(options('后 PTO 540 rpm 标准挡').has('rear_standard'));
  assert.ok(options('后 PTO 1000 转普通挡').has('rear_standard'));
  assert.ok(options('三速后 PTO 1000E').has('rear_eco'));
  assert.ok(options('前 PTO 输出 1000 rpm').has('front_power'));
  for (const q of ['后 PTO 1000E', '三速后 PTO 540E 1000E', '三速后 PTO 标准挡 540E', '前 PTO 540 rpm',
    '三速前 PTO 540E', '前 PTO 1000E', '前 PTO 和后 PTO 1000 rpm 标准挡']) {
    const keys = options(q);
    assert.ok(!keys.has('front_power') && !keys.has('rear_eco') && !keys.has('rear_standard'), q);
  }
});

test('J5 牵引孔位、花键、分位置静载、作物间隙和转弯半径均按完整列条件区分', () => {
  assert.ok(options('牵引杆短位，PTO 1000 rpm 20 花键').has('bar_20_0'));
  assert.ok(options('牵引杆前孔，PTO 540 rpm 6 花键').has('bar_6_2'));
  assert.ok(options('3 类 HD 牵引杆长位，分位置表').has('load_hd_2'));
  assert.ok(options('G43 前轮胎 420/85R34，MFWD，30 英寸行距').has('offset_g43'));
  const radius = 'MFWD 前桥无摆动限位，420/90R30，60 英寸轮距，转角 47 度';
  assert.ok(options(radius).has('turn_47'));
  for (const [q, key] of [
    ['牵引杆长位短位，PTO 1000 rpm 20 花键', 'bar_20_0'],
    ['牵引杆后孔，PTO 540 rpm 20 花键', 'bar_20_0'], ['牵引杆中位，1000 rpm 20 花键', 'bar_20_1'],
    ['牵引杆短位，PTO 1000 rpm 21 花键', 'bar_20_0'],
    ['3 类标准牵引杆短位，分位置表，行驶时', 'load_std_0'],
    ['3 类 HD 牵引杆长位，法规表', 'load_hd_2'], ['3 类 HD 牵引杆长位，分位置表 50 km/h', 'load_hd_2'],
    ['G43 前轮胎 420/85R38，MFWD，30 英寸行距', 'offset_g43'], ['G43 前轮胎 420/85R34，MFWD', 'offset_g43'],
    [radius.replace('无摆动限位', '带摆动限位'), 'turn_47'], [radius.replace('60', '160'), 'turn_47'],
    [radius.replace('420/90R30', '380/85R34'), 'turn_47'], [radius + ' 31°', 'turn_47'],
    ['G47 和 G48 后胎', 'rear_g48'], ['G47 前胎', 'rear_g47'],
  ]) assert.ok(!options(q).has(key), q);
});

test('J5 保养时间按完整小时数识别，短周期不能在长周期中误命中', () => {
  for (const value of [50, 250, 500, 1000, 1500, 2000, 3000, 4500, 5000, 6000]) {
    const keys = [...options(value + ' 小时保养')].filter(k => k.startsWith('service_'));
    assert.deepEqual(keys, ['service_' + value]);
  }
  for (const q of ['2500 小时', '1500 小时、500 小时', '50 或 250 小时', '0.50 小时']) {
    assert.equal([...options(q)].filter(k => k.startsWith('service_')).length, 0, q);
  }
});
