import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveScope, archiveApplicability } from '../server/knowledge/scope';

test('东风 ZB 前装载机检索与后悬挂、后挖及未装附件隔离', () => {
  loadKnowledgeBase();
  const id = 'KB-DONGFENG-ZB25-ZB35-ZB45-EN-FT-005';
  const prefix = 'KB-DONGFENG-ZB25-ZB35-ZB45-EN-FT-';
  for (const model of ['ZB25', 'ZB35', 'ZB45']) {
    const context = { brand: '东风', model };
    const hit = retrieve('前装载机控制阀在中位时下沉 ' + id, 5, context).find(c => c.entryId === id);
    assert.ok(hit);
    assert.ok(hit.locator?.includes('12-2'));
    assert.equal(hit.requiredAttachment, 'front_loader');
    for (const query of ['后悬挂提不起来', '未装前装载机，后悬挂下沉', '前装载机已经拆除，提升慢', '后挖铲斗下沉', 'without a front end loader']) {
      assert.equal(archiveApplicability(hit, resolveScope(query, context)), undefined, query);
      assert.ok(retrieve(query + ' ' + id, 5, context).every(c => !c.entryId?.startsWith(prefix)), query);
    }
    const rear = retrieve('三点悬挂完全不能升起', 5, context);
    assert.ok(rear.some(c => c.sourceId === 'SRC-DONGFENG-ZB25-ZB35-ZB45-EN' && !c.requiredAttachment));
    assert.ok(rear.every(c => !c.entryId?.startsWith(prefix)));
  }
});
