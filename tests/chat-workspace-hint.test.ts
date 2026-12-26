import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offerOverheatWorkspace } from '../src/features/chat/presentation';

test('engine overheating tools are contextual and do not match unrelated heat or negations', () => {
  for (const text of ['发动机水温过高怎么办？', '拖拉机开了一会，水箱开锅了', '水温高', 'Engine overheating', 'High coolant temperature']) {
    assert.equal(offerOverheatWorkspace(text), true, text);
  }
  for (const text of ['', '排白烟', '液压提升无力、油温偏高', '发动机没有过热', 'Engine is not overheating', 'Overheating transmission']) {
    assert.equal(offerOverheatWorkspace(text), false, text);
  }
});
