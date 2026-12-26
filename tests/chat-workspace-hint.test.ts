import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offerOverheatWorkspace } from '../src/features/chat/presentation';

test('engine overheating tools are contextual and do not match unrelated heat or negations', () => {
  for (const text of ['发动机水温过高怎么办？', '水温指针进红区', '发动机温度太高', '柴油机过热', '拖拉机开了一会，水箱开锅了', '水温高', 'Engine overheating', 'High coolant temperature']) {
    assert.equal(offerOverheatWorkspace(text), true, text);
  }
  for (const text of ['', '排白烟', '液压提升无力、油温偏高', '发动机没有过热', '发动机机油压力报警', '发动机转速过高', '冷却液液位报警', 'Engine is not overheating', 'Overheating transmission']) {
    assert.equal(offerOverheatWorkspace(text), false, text);
  }
});
