import assert from 'node:assert/strict';
import test from 'node:test';
import { groundSpeedConfiguration, groundSpeedSubjects } from '../server/knowledge/ground-speed';
import { matchesManualLookupTerm } from '../server/knowledge/evidence';

const command = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。实车配备 CommandQuad ECO 变速箱，40 km/h 版，G47 轮胎，前进 B1 挡，地面速度表里是多少？';
const electronic = 'e23 变速箱，50 km/h 版，G48 轮胎，R10 挡，行驶速度原表读数是多少？';
const ivt = 'IVT/AutoPowr 变速箱，轮胎规格 710/75R42，维持 50 km/h 的最低发动机转速是多少？';

test('J5 速度表按变速箱、级别、轮胎组和行驶方向区分相邻挡位', () => {
  assert.deepEqual([...groundSpeedSubjects(command)], ['档速表型cq40', '档速胎组47', '档速挡位fb1']);
  assert.deepEqual([...groundSpeedSubjects(command.replace('前进 B1 挡', 'B1 倒挡').replace('G47', 'Group 48'))],
    ['档速表型cq40', '档速胎组48', '档速挡位rb1']);
  assert.deepEqual([...groundSpeedSubjects(electronic)], ['档速表型e2350', '档速胎组48', '档速挡位r10']);
  assert.deepEqual([...groundSpeedSubjects(electronic.replace('R10', '前进第 10'))],
    ['档速表型e2350', '档速胎组48', '档速挡位f10']);
  assert.ok(matchesManualLookupTerm(electronic, '', '档速挡位R10'));
  assert.equal(matchesManualLookupTerm(electronic, '', '档速挡位R1'), false);
  assert.deepEqual([...groundSpeedSubjects(ivt)], ['档速表型iv50', '档速胎号710/75r42', '档速挡位min']);
  for (const name of ['AutoPowr', 'IVT']) {
    assert.ok(groundSpeedSubjects(ivt.replace('IVT/AutoPowr', name)).has('档速表型iv50'));
  }
});

test('J5 查表仅接受单一变速箱和车速等级，不能把数字、其他箱型或未知配置当作适用证明', () => {
  for (const question of [
    command.replace(' ECO', ''), command.replace('实车配备', '没有配备'), command.replace('实车配备', '不确定是否配备'),
    command.replace('40 km/h', '40 或 50 km/h'), command.replace('40 km/h', '40 mph'),
    command.replace('40 km/h', '140 km/h'), command.replace('40 km/h', '40.50 km/h'),
    electronic.replace('e23', 'AutoQuad Plus'), electronic + '还是 IVT', electronic + ' 自动无级变速箱',
    ivt.replace('50 km/h', ''), ivt + ' e23', command + ' 或者 PowrQuad Plus',
  ]) {
    assert.equal(groundSpeedConfiguration(question), undefined, question);
    assert.equal(groundSpeedSubjects(question).size, 0);
  }
});

test('相邻值、缺列、额外转速、调整动作和复合故障不得被当作单格读数', () => {
  for (const question of [
    command.replace('G47', ''), command.replace('G47', 'G470'), command.replace('B1', 'B11'),
    command.replace('前进', ''), command.replace('前进', '前进或倒车'), command + ' 还有 G48',
    electronic.replace('R10', '10'), electronic.replace('R10', 'R12'), electronic + ' G47',
    electronic.replace('R10', '前进 R10'), electronic.replace('R10', '前进 24'),
    electronic + ' 2100 rpm', electronic + ' 滚动圆周 5850 mm', electronic + ' 怎么调？',
    ivt.replace('最低发动机转速', '车速'), ivt.replace('710/75R42', '710/75R420'),
    ivt + ' 刹不住车', command + ' 转向失灵', electronic + '液压油管在喷油',
  ]) assert.equal(groundSpeedSubjects(question).size, 0, question);
});
