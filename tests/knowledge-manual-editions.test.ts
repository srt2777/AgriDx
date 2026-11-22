import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';

before(() => { loadKnowledgeBase(); });

test('repeated declarations of the same machine serial are usable, conflicting or qualified ones are not', () => {
  const serial = (question: string) => resolveScope(question, {brand: '约翰迪尔', model: '6M-1854(G4)'}).machineSerial;
  assert.equal(serial('整机号 100001，整机序列号是 100001。'), '100001');
  for (const question of ['整机号 100001，整机号 100002', '整机号 100001，整机号 100001 以上',
    '整机号 100001，假设整机号 100001', '零件号 100001', '整机号不清楚，整机号 100001']) {
    assert.equal(serial(question), undefined, question);
  }
});

test('a shared rear lamp question returns the source and turning direction of the actual lamp assembly', async () => {
  const query = '后挡泥板组合灯转向灯座往哪边转才能取下？';
  const context = {brand:'约翰迪尔', model:'6M-1654(G4)'};
  const old = retrieve('随车手册 OMAL232272，' + query, 10, context).find(x => x.entryId === 'KB-JD-6M-20261013-039');
  assert.ok(old?.text.includes('转向灯座 D 顺时针拆'));
  const id = 'KB-CNOM-R016-004';
  const later = retrieve('随车手册 OMAL249104，整机号 100001，' + query, 10, context).find(x => x.entryId === id);
  assert.ok(later?.text.includes('逆时针转出灯座 D'));
  assert.ok(retrieve('整机号 100001，'+query, 10, context).every(hit => hit.entryId !== id && hit.entryId !== old.entryId));
  const second = retrieve('整机号 100001，'+query, 10, {brand:'约翰迪尔',model:'7M-2304'}).find(hit => hit.entryId === id);
  assert.equal(second?.sourceId, 'SRC-JD-7M-OMAL249107-100001-CN');
  const executor=new ToolExecutor(buildContextRegistry());
  const detail=JSON.parse((await executor.execute('get_knowledge_entry', {entryId:id,sourceId:second.sourceId})).content);
  assert.equal(detail.sourceId, second.sourceId);
  assert.ok(detail.content.includes('392、393页') && !detail.content.includes('274、275页'));
  const wrong=JSON.parse((await executor.execute('get_knowledge_entry',{entryId:id,sourceId:'SRC-UNRELATED'})).content);
  assert.equal(wrong.error,'NOT_FOUND');
});

test('European 8R codes require the cited edition and machine serial and expose only the reported code', () => {
  const machine = {brand:'约翰迪尔',model:'8245R'};
  const match=(question:string)=>retrieve(question,5,machine).filter(hit=>hit.sourceId==='SRC-JD-8R-OMRE314063-D1-EU');
  const complete='欧洲版 OMRE314063 D1，整机号 016001，仪表报码 ECU 97.16';
  assert.ok(match(complete)[0]?.text.includes('油水分离器'));
  for(const query of [complete.replace('欧洲版 ',''),complete.replace('016001','016000'),complete.replace('D1','D2'),
    complete.replace('D1',''),complete.replace('ECU ',''),complete.replace('欧洲版','中国版')]) assert.equal(match(query).length,0,query);
  const cvt='欧洲版 OMRE314063 D1，整机号 016001，仪表报码 PTI 754.18';
  assert.equal(match(cvt).length,0);
  assert.equal(match(cvt+'，实车未装AutoPowr').length,0);
  assert.ok(match(cvt+'，实车装有AutoPowr')[0]?.text.includes('754.18'));
});
