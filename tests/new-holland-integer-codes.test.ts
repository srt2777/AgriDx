import assert from 'node:assert/strict';
import test from 'node:test';
import { requestedFaultCodes } from '../server/knowledge/fault-codes';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';

test('纯数字表只接收明确报码，按整机型号、换挡配置和控制系统过滤', async () => {
  loadKnowledgeBase();
  assert.equal(requestedFaultCodes('转速 3002 rpm、机型 T1404', []).length, 0);
  assert.equal(requestedFaultCodes('报码3002小时', []).length, 0);
  assert.equal(requestedFaultCodes('报码3002', [])[0].number, '3002');
  assert.deepEqual(requestedFaultCodes('故障代码 ECM 3002、3003', []).map(x => x.number), ['3002', '3003']);
  const match = 'KB-NH-T6000-CN-2021-ECM-3001';
  const find = (q: string, model: string) => retrieve(q, 5, {brand:'纽荷兰', model});
  assert.equal(find('报码3002','T1554')[0]?.entryId, match);
  for (const [q,model] of [['报码3002','T1404-B'],['报码3002 EDC','T1554'],
    ['全动力换挡 报码2347','T1554'],['机械式发动机 报码3002','T1554'],
    ['未安装前电控输出阀 报码4501','T1554'],['报码99999','T1654']]) {
    assert.ok(find(q,model).every(x=>!x.entryId?.startsWith('KB-NH-T6000-CN-2021-')), q);
  }
  const diagnose = createDiagnosticService({hasAnyConfigured:()=>false,chat:async()=>{throw Error('local');}});
  for (const [code,id,page,subject] of [
    ['3002',match,'58','脚油门'], ['2347','KB-NH-T6000-CN-2021-TCU-2347','56','过压'],
    ['16129','KB-NH-T6000-CN-2021-HVAC-16129','69','高压']]) {
    const r = await diagnose(parseDiagnosticRequest({diagnosisMode:'knowledge_only',machineType:'拖拉机',
      brand:'纽荷兰',model:'T1554',messages:[{role:'user',content:'纽荷兰 T1554 报码'+code+'是什么意思？'}]}));
    const reply=r.diagnosticReply!;
    assert.ok(reply.sourceNote.includes(id) && reply.understanding.includes('物理第'+page+'页') &&
      reply.understanding.includes(subject), JSON.stringify({code,reply,route:r.coordination?.route}));
  }
});
