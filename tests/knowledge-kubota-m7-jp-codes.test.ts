import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {createDiagnosticService} from '../server/diagnosis/service';
import {loadKnowledgeBase, retrieve} from '../server/knowledge/retriever';

const prefix = 'KB-KUBOTA-M7-134-174-JP-';
const archive = {brand:'久保田', machineType:'拖拉机'};
const diagnose = createDiagnosticService({hasAnyConfigured:()=>true, chat:async()=>{throw Error('expected a local manual lookup');}},
  {config:{logDecisions:false}});
const ask = (model:string, question:string, faultCodes?:string[]) => diagnose({...archive, model, faultCodes,
  diagnosisMode:'auto', history:[{role:'user',content:question}]});

before(() => loadKnowledgeBase());

test('P0217 and its ECU SPN/FMI row return the current machine edition and the same reviewed operator action', async () => {
  for (const [model,edition,physical,printed,code] of [
    ['M7-151','3J070-1011-7','302','258','P0217'],
    ['M7-172','3J036-9413-7','315','271','发动机 ECU 报 SPN 110、FMI 0'],
    ['M7-154','3J037-3430-6','312','304','P0217 和 ECU 000110.00'],
  ]) {
    const question = `日本版 ${model}，手册 ${edition}，${code}，怎么处理？`;
    const reply = await ask(model, question);
    const hit = reply.knowledgeSources?.[0];
    assert.equal(hit?.entryId, prefix+'001');
    assert.ok(hit?.sourceId?.endsWith(edition));
    assert.equal(hit?.locator, `PDF物理第${physical}页，印刷第${printed}页`);
    assert.match(reply.diagnosticReply?.understanding ?? '', /P0217.*SPN 110、FMI 0.*同一行.*中断作业.*冷却液量.*散热器翅片.*风扇皮带张紧度/);
    assert.equal(reply.coordination?.route, 'local');
  }
  const structured = await ask('M7-154','日本版 M7-154，仪表报错，怎么处理？',['ECU SPN 110 FMI 0']);
  assert.equal(structured.knowledgeSources?.[0]?.entryId, prefix+'001');
});

test('a stated edition, controller or FMI mismatch cannot select an adjacent M7 row', () => {
  const hits = (model:string, q:string) => retrieve(q, 6, {...archive,model}).filter(c=>c.entryId?.startsWith(prefix));
  for (const question of [
    '仪表报码 P0217。', '中国销售的 M7-154，P0217，可套用日本版手册吗？',
    '不确定是否日本版，仪表报码 P0217。', '日本版，手册 3J070-1011-7，P0217。',
    '日本版，ACU 110.0 与 P0217。', '日版，ACU 报 P0217。',
    '日本版，P0217，SPN 110、FMI 3。', '日本版，SPN 110 FMI 0，控制器是 ACU。',
    '日本版，P0217，但只有 SPN 168，FMI 未抄。', '日版，只有 SPN 110。',
    '日本版，ACU P204F。', '日本版，ECU 168.0。',
  ]) assert.deepEqual(hits('M7-154',question), [], question);
  assert.deepEqual(hits('M7-153','日本版 P0217。'), []);
  assert.deepEqual(hits('M704K','日本版 P0217。'), []);
});

test('the two ARU battery rows retain their distinct actions and a mismatched book gives the correct reference', async () => {
  for (const [code,id,action,adjacent] of [
    ['ARU 168.0','012','检查充电系统','充电或更换蓄电池'], ['ARU 168.1','013','充电或更换蓄电池','检查充电系统'],
  ]) {
    const reply=await ask('M7-132',`日本版 M7-132，${code} 怎么处理？`);
    assert.equal(reply.knowledgeSources?.[0]?.entryId,prefix+id);
    assert.ok(reply.diagnosticReply?.understanding.includes(action));
    assert.ok(!reply.diagnosticReply?.understanding.includes(adjacent));
  }
  const query='日本版 M7-131，手中是 3J037-3430-6，可以按印刷第304页查 P0217 吗？';
  const local = createDiagnosticService({hasAnyConfigured:()=>false,chat:async()=>{throw Error('local only');}});
  const reply=await local({...archive,model:'M7-131',diagnosisMode:'knowledge_only',history:[{role:'user',content:query}]});
  assert.match(reply.diagnosticReply?.understanding ?? '', /3J070-1011-7.*物理第302页，印刷第258页/);
  assert.ok(reply.knowledgeSources?.every(c=>!c.entryId?.startsWith(prefix)));
});
