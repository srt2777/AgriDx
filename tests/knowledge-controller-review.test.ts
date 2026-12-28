import { test } from 'node:test';
import assert from 'node:assert/strict';
import { referenceVerification } from '../server/knowledge/evidence';

test('已对照厂商原表的完整控制器复核记录可引用，单独的自动通过、疑问和冲突都不成立', () => {
  const statuses = [
    '自动复核通过。已核对原厂电子手册控制器、完整报码、指示灯栏和表内含义。仅用于核对显示，不是实车诊断。',
    '自动复核通过。按原厂电子手册核对控制器、完整报码和原表说明。用于理解显示，不代替现场诊断。',
  ];
  assert.equal(referenceVerification('自动复核通过。'), 'unspecified');
  for (const status of statuses) {
    assert.equal(referenceVerification(status), 'verified');
    assert.equal(referenceVerification(status + '待核实'), 'pending');
    assert.equal(referenceVerification('计划' + status), 'unspecified');
    assert.equal(referenceVerification(status.split('。')[1] + '？'), 'unspecified');
    assert.equal(referenceVerification(status + '与原文不符。'), 'failed');
  }
});
