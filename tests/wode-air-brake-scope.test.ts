import assert from 'node:assert/strict';
import test from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { archiveApplicability, resolveScope } from '../server/knowledge/scope';

test('沃得气刹压力故障表区分缺气与未配气刹，并排除国四机型', () => {
  loadKnowledgeBase();
  const context = { brand: '沃得', model: 'WF1804' };
  const id = 'KB-WD-WF22-FT-015';
  const page = retrieve('气刹系统气压不足', 8, context).find(c => c.entryId === id);
  assert.ok(page);
  assert.equal(page.requiredBrakeSystem, 'air');
  for (const query of ['气刹没有压力', '制动气压太低', '气压制动的安全阀关不严']) {
    assert.equal(archiveApplicability(page, resolveScope(query, context)), 'matched', query);
  }
  for (const query of ['没有安装气刹，气刹系统气压不足这一行可以用吗？',
    '本车只有液压制动，仪表显示气压不足，是否更换气泵？', '没有气刹，怎么检查气压表？',
    'without air brakes', '轮胎打不进气', '国四拖拉机气刹压力不足']) {
    assert.equal(archiveApplicability(page, resolveScope(query, context)), undefined, query);
    assert.ok(retrieve(query, 8, context).every(c => c.entryId !== id), query);
  }
});
