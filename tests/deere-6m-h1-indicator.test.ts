import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { loadKnowledgeBase } from '../server/knowledge/retriever';

test('发动机和电气表共用一条预热灯报码知识，保留两个印刷页', async () => {
  loadKnowledgeBase();
  const agent = new ToolExecutor(buildContextRegistry());
  const id = 'KB-JD-6M-OMAL235255-H1-CN-016';
  for (const [brand, model, eligible] of [
    ['约翰迪尔','6M-1654',true],['约翰迪尔','6M-1854',true],['约翰迪尔','6M-2104',true],
    ['约翰迪尔','6M-2104A',false],['东方红','6M-2104',false]
  ] as const) {
    const result = await agent.execute('search_knowledge',{query:'预热器指示灯持续闪烁时何处读取报码',context:{brand,model},limit:5});
    assert.ok(result.ok, result.content);
    const {chunks} = JSON.parse(result.content) as {chunks:{entryId:string; locator:string; text:string}[]};
    const matches = chunks.filter(c => c.entryId === id);
    assert.equal(matches.length, Number(eligible));
    if (eligible) {
      assert.match(matches[0].locator,/135-2、135-3/);
      assert.ok(matches[0].text.includes('发动机控制单元') && matches[0].text.includes('经销商读取诊断码'));
    }
  }
});
