import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { resolveDiagnosticContext } from '../server/knowledge/conversation';
import { getKnowledgeCatalog } from '../server/knowledge/catalog';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('同品牌两册都列 TT500-D 时，等分的完整故障标题进入 Agent 引用', async () => {
  loadKnowledgeBase();
  const scope = { machineType: '拖拉机', brand: '潍泰', model: 'TT500-D' };
  const chat = resolveDiagnosticContext([{ role: 'user', content: '潍泰 TT500-D 后桥中央传动噪声增大' }], scope);
  assert.equal(retrieve(chat.query, 5, scope)[0]?.entryId, 'KB-WT-TYTE-FT-004');
  const agent = new ToolExecutor(buildContextRegistry());
  const result = await agent.execute('search_knowledge', {
    query: '后桥中央传动噪声增大', context: { brand: '潍泰', model: 'TT500-D' }, limit: 5,
  });
  assert.ok(result.ok, result.content);
  const first = JSON.parse(result.content).chunks[0];
  assert.equal(first.entryId, 'KB-WT-TYTE-FT-004');
  assert.match(first.locator, /物理第48页/);
});

test('潍泰四驱传动表按四张规格页的型号限制，气制动与排放边界分别核对', () => {
  loadKnowledgeBase();
  const brand = '潍泰';
  const id = 'KB-WT-TYTE-FT-010';
  const context = { brand, model: 'TT704' };
  const query = '四驱传动噪声大时应检查哪些部位';
  assert.equal(retrieve(query, 5, context)[0]?.entryId, id);
  assert.ok(retrieve(query, 5, { brand, model: 'TT700' }).every(item => item.entryId !== id));
  const filters = { ...context, component: 'transmission', part: '4wd-intermediate-bearing' };
  assert.ok(getKnowledgeCatalog(filters).selected?.entries.some(row => row.entryId === id));
  assert.throws(() => getKnowledgeCatalog({ ...filters, model: 'TT700' }), /零部件没有/);
  assert.ok(retrieve('本车只有油刹，气刹系统气压不足的故障表适用吗', 8, context)
    .every(row => row.requiredBrakeSystem !== 'air'));
  assert.ok(retrieve('国四拖拉机，前照灯远近光都不亮', 8, context)
    .every(row => row.sourceId !== 'SRC-WT-TYTE-20-70HP-EN'));
});
