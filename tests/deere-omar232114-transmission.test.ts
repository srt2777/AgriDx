import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveScope } from '../server/knowledge/scope';

test('OMAR232114 分开处理两种 Plus 变速箱和其他换挡系统', () => {
  const options = (name: string) => resolveScope(
    `欧洲版随车手册 OMAR232114 L7，整机序列号 000001。${name} 换挡设置`,
    { brand: '约翰迪尔', model: '7630' },
  ).serviceOptions ?? [];
  assert.ok(options('PowrQuad Plus').includes('deere_ptq'));
  assert.ok(options('PowrQuad Plus').includes('powrquad_plus'));
  for (const name of ['AutoQuad Plus', 'AutoQuad Plus 或 PowrQuad Plus', '未配备 PowrQuad Plus', 'CommandQuad', 'AutoPowr', '']) {
    assert.ok(!options(name).includes('powrquad_plus'), name);
  }
  assert.ok(!options('PowrQuad Plus').includes('autoquad_plus'));
  assert.ok(options('AutoQuad Plus').includes('deere_ptq'));
  assert.ok(options('AutoQuad Plus').includes('autoquad_plus'));
  for (const name of ['', 'CommandQuad', 'AutoPowr', 'PowerShift', 'AutoQuad Plus 和 AutoPowr']) {
    assert.ok(!options(name).includes('deere_ptq'), name);
    assert.ok(!options(name).includes('autoquad_plus'), name);
  }
  assert.ok(!options('AutoQuad Plus 或 PowrQuad Plus').includes('autoquad_plus'));
  assert.ok(resolveScope('OMRE560402 L3 CommandQuad 换挡设置', {
    brand: '约翰迪尔', model: '7200R',
  }).serviceOptions?.includes('deere_ptq'));
});
