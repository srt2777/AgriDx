import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';

test('已登记的时风发动机按语境保留发动机身份，同时核对整机与实际配套', async () => {
  loadKnowledgeBase();
  const context = { brand: '时风', model: 'SF240' };
  const engineEntry = 'KB-SHIFENG-SF240-SF244-RU-SVC-001';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  for (const [identity, expected, conflict] of [
    ['时风SF240配SF138-2', true, false],
    ['时风SF240，发动机型号为SF138-2', true, false],
    ['时风SF240搭载的SF138-2发动机', true, false],
    ['时风SF244配SF138-2', false, true],
    ['时风SF240和SF244均配SF138-2', false, true],
    ['时风SF138-2拖拉机', false, true],
    ['时风SF240，发动机型号为ZS1105', false, true],
  ] as const) {
    const question = identity + '，发动机空载磨合各运转几分钟？';
    const scope = resolveScope(question, context);
    assert.equal(scope.identityConflict, conflict, identity);
    if (expected) assert.deepEqual(scope.engineModels, ['SF138-2']);
    const answer = await diagnose(parseDiagnosticRequest({
      ...context, machineType: '拖拉机', diagnosisMode: 'knowledge_only', messages: [{role:'user', content: question}],
    }));
    assert.equal(answer.knowledgeSources.some(source => source.entryId === engineEntry), expected, identity);
    assert.equal(answer.diagnosticReply!.understanding.includes('低速运行 7 分钟'), expected, identity);
    if (expected) assert.match(answer.diagnosticReply!.sourceNote, /#page=3/);
  }
});

test('原课按时间段引用，配套变速箱和零件拆换问题按实装范围回答', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  const ask = (brand: string, model: string, question: string) => diagnose(parseDiagnosticRequest({
    brand, model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{role:'user', content: brand + model + '，' + question}],
  }));
  const sleeve = await ask('常发','CFH1804-M','副离合拉杆套管要反转几圈？');
  assert.match(sleeve.diagnosticReply!.understanding, /3\.5 圈/);
  assert.match(sleeve.diagnosticReply!.sourceNote, /\.mp4#t=189,217/);
  const video = sleeve.knowledgeSources.find(source => source.entryId === 'KB-CF-CN-CFH1804-M-HVT-1200-002');
  assert.ok(video);
  assert.equal(video.pages, undefined);
  const damaged = await ask('常发','CFH1804-M','副离合手柄的U形槽叉头磨损，怎样更换销轴？');
  assert.doesNotMatch(damaged.diagnosticReply!.understanding, /3\.5 圈/);
  const gearbox = await ask('时风','SF244','换过变速箱，只有(3+1)×2挡。还能照表2给有载磨合各挡分配时间吗？');
  assert.match(gearbox.diagnosticReply!.understanding, /核对实装变速箱/);
  assert.doesNotMatch(gearbox.diagnosticReply!.understanding, /共 22 小时/);
  assert.match(gearbox.diagnosticReply!.sourceNote, /#page=2/);
});
