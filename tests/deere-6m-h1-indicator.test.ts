import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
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


test('天津版 6M 的节温器判据和照明编号只回答适配机型的资料查询', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  async function ask(model: string, question: string) {
    const result = await diagnose(parseDiagnosticRequest({
      diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '约翰迪尔', model,
      messages: [{ role: 'user', content: '约翰迪尔 ' + model + ' ' + question }],
    }));
    return result.diagnosticReply!;
  }
  const thermostat = await ask('6M-1654', '额定82度节温器水浴检查怎样判定开启和关闭？');
  assert.match(thermostat.understanding, /80～84.*94/);
  assert.match(thermostat.sourceNote, /130-8/);
  const circuit = '左右近光灯和远光灯的保险丝编号是什么？';
  const lights = await ask('6M-2104', circuit);
  assert.match(lights.understanding, /F111、F112/);
  assert.match(lights.sourceNote, /130-5/);
  const otherEdition = await ask('6M-2104(G4)', circuit);
  assert.doesNotMatch(otherEdition.understanding, /F111|F112/);
  const fault = await ask('6M-2104', '近光灯保险丝烧了，可以短接吗？');
  assert.doesNotMatch(fault.understanding, /F111|F112/);
  assert.match(fault.understanding, /停止|停机/);
});
