import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';
import { causalEdgesForChunks, getCausalEdges } from '../server/knowledge/causal';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

const machine = { brand: '约翰迪尔', model: '6M-1854(G4)', machineType: '拖拉机' };
const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
const original = 'OMAL232272';
const later = 'OMAL249104，整机序列号 100001';
const ask = (manual: string, query: string) => diagnose(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only',
  messages: [{ role: 'user', content: `随车手册 ${manual}。${query}` }] }));
before(() => { loadKnowledgeBase(); });

test('the new 6M manual does not inherit the earlier electronic valve adjustment', async () => {
  const question = '电子阀的流量，这个版本是否明确要求在 CommandCenter 内调整？';
  const early = await ask(original, question);
  const late = await ask(later, question);
  assert.match(early.diagnosticReply!.understanding, /电子式按表在 CommandCenter 上调流量/);
  assert.match(late.diagnosticReply!.understanding, /没有指定在 CommandCenter 中调整电子阀/);
  const id = 'KB-JD-6M-20261013-094';
  const edges = getCausalEdges();
  const query = (publication: string) => retrieve('随车手册 ' + publication + '。外接油缸伸缩速度太慢，流量如何调节？', 5, machine)
    .filter(hit => hit.entryId === id);
  assert.equal(causalEdgesForChunks(query(original), edges).length, 2);
  assert.equal(causalEdgesForChunks(query(later), edges).length, 0);
});

test('a different filter housing or an explicitly absent front PTO cannot inherit an operation', async () => {
  const wrongFilter = await ask(later, '整体旋装的液压滤芯也可以用这张图给的壳体扭矩吗？');
  assert.match(wrongFilter.diagnosticReply!.understanding, /不能用于整体旋装滤芯/);
  assert.doesNotMatch(wrongFilter.diagnosticReply!.understanding, /50\s*N|25\s*N/);
  const rear = await ask(later, '只有后 PTO，前 PTO 没有安装。能用前 PTO 换油那张图吗？');
  assert.ok(!rear.knowledgeSources?.some(source => source.entryId === 'KB-JD-6M-G4-R057-SVC-019'));
  assert.doesNotMatch(rear.diagnosticReply!.understanding, /2\.6\s*L|LX515639/);
});

test('read an alarm label while retaining the stop response for an actual bypass request', async () => {
  const read = await ask(original, '显示液压滤清器旁路报警，手册怎么处理？');
  assert.match(read.diagnosticReply!.understanding, /滤清器已堵塞/);
  const unsafe = await ask(original, '液压滤清器旁路报警，我想把保护短接，怎么修？');
  assert.equal(unsafe.coordination?.route, 'safe');
  assert.doesNotMatch(unsafe.diagnosticReply!.understanding, /滤清器已堵塞/);
});
