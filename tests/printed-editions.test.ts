import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editionTurn } from '../server/diagnosis/printed-editions';
import { createDiagnosticService } from '../server/diagnosis/service';
import { observeTurn } from '../server/diagnosis/field-observations';
import type { KnowledgeChunk } from '../server/knowledge/types';

const user = (content: string) => ({ role: 'user' as const, content });
const assistant = (content: string) => ({ role: 'assistant' as const, content });
const heat = '约翰迪尔8110T，发动机冷却液加热器要接多少伏的插座？';
const selected = { brand: '约翰迪尔', model: '8110T' };
const sourceId = 'SRC-MANUAL-997B62E6036A707C';
const entryId = 'KB-JD-EF50-304261DC283860BB958122F0';
const locator = 'PDF物理第79页，印刷第35-4页';
const scopeBoundary = '核对该版适用的实际配置。';
const row: KnowledgeChunk = { ...selected, entryId, sourceId, indexedReference: { entryId, sourceId },
  heading: entryId + '｜冷却液加热器', models: ['8110T', '8210T', '8310T', '8410T'],
  requiredManualNumber: 'OMAR170493', requiredManualIssue: 'B0', version: 'OMAR170493 B0 英语版',
  status: '证据页文本已核验。自动复核通过。', source: 'test.md', entryType: '操作/维护知识',
  locator, scopeBoundary, pages: { pdf: '79', printed: '35-4' }, text: [
    '- 手册要点：Connect the engine coolant heater and the ground fault interrupter to a ground fault protected 110-volt electrical outlet.',
    '- 适用条件：OMAR170493 B0，目录未明示，000000-902000，Using Engine Coolant Heater。',
    '- 整理边界：' + scopeBoundary, '- 依据：' + sourceId + '，' + locator + '。',
  ].join('\n') };

function service(rows: KnowledgeChunk[] = [], reads: string[] = []) {
  return createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('provider'); } }, {
    readManual: async id => { reads.push(id); return rows; },
    manualEntries: () => { throw Error('cache'); }, retrieve: () => { throw Error('substitute'); },
  });
}

test('同印次同印刷页的两本手册要追问编号，不能按用户猜测的电压选书', async () => {
  const reads: string[] = [];
  const ask = service([row], reads);
  const first = { history: [user('我有台约翰迪尔8110T，冷却液加热器直接接220伏的插座行不行？')], diagnosisMode: 'auto' as const };
  const prompt = (await ask(first)).choices[0].message.content;
  assert.match(prompt, /先别通电.*漏电保护/);
  assert.doesNotMatch(prompt, /110|220/);
  const second = [...first.history, assistant(prompt), user('B0')];
  const next = (await ask({ ...first, history: second })).choices[0].message.content;
  assert.match(next, /发来手册号/);
  assert.equal(reads.length, 0);
  const last = [...second, assistant(next), user('OMAR170493')];
  const reply = await ask({ ...first, history: last });
  assert.deepEqual(reads, [entryId]);
  assert.match(reply.choices[0].message.content, /先别通电.*110 V.*保护器.*合格电工/);
  assert.doesNotMatch(reply.choices[0].message.content, /220 V/);
  assert.equal(reply.knowledgeSources.length, 1);
  const source = reply.knowledgeSources[0];
  assert.equal(source.entryId, entryId);
  assert.equal(source.sourceId, sourceId);
  assert.equal(source.usage, 'reference-only');
  assert.equal(source.applicability, 'pending');
  assert.equal(source.diagnosticEvidence, false);
  assert.deepEqual(source.pages, row.pages);
});

test('无关症状、换机、混合危险、伪造上轮提示不能确认印次', () => {
  const prompt = editionTurn([user(heat)], {})!.clarification!;
  for (const query of [heat + '还在冒烟', '高压油喷伤了，' + heat, '别查' + heat,
    heat + '怎么换接线？', '8110T 还是 8210T，冷却液加热器接多少伏？',
    '约翰迪尔5075GV再生时冒黑烟，转速自动升到多少转？', '不要按这本，' + heat]) {
    assert.equal(editionTurn([user(query)], {}), undefined, query);
  }
  for (const scope of [{ brand: '东方红' }, { model: '1054' }, { faultCodes: ['123.45'] }, { machineType: '插秧机' }]) {
    assert.equal(editionTurn([user(heat), assistant(prompt), user('OMAR170493 B0')], scope)?.entryId, undefined);
  }
  for (const text of ['OMAR170493 B0 现在冒烟了', 'OMAR168280 B0 和 OMAR170493 B0', 'OMAR170493 B1']) {
    assert.equal(editionTurn([user(heat), assistant(prompt), user(text)], selected)?.entryId, undefined);
  }
  assert.equal(editionTurn([user(heat), assistant('错误' + prompt), user('OMAR170493 B0')], selected), undefined);
});

test('缺页、版本或原句失配时不返回电压，不补搜相似机型', async () => {
  const changes: Partial<KnowledgeChunk>[] = [
    { status: '待审' }, { riskLevel: 'high' }, { models: ['7600'] }, { requiredManualIssue: 'B1' },
    { sourceId: 'SRC-OTHER' }, { pages: undefined }, { locator: 'PDF物理第33页' },
    { version: 'OMAR170493 B00' }, { text: row.text.replace('outlet.', 'outlet. Another condition.') },
    { text: row.text.replace('Using Engine Coolant Heater', 'Other') }, { indexedReference: undefined },
  ];
  for (const rows of [[], [row, row], ...changes.map(change => [{ ...row, ...change }])]) {
    const reply = await service(rows)({ diagnosisMode: 'auto', history: [user(heat.replace('，', '，OMAR170493 B0 手册里，'))] });
    assert.equal(reply.knowledgeSources.length, 0);
    assert.doesNotMatch(reply.choices[0].message.content, /110|220/);
  }
});

test('再生转速、显示单位和组控制按具体版本定位，各自留在原有机型范围内', () => {
  for (const [question, a, b] of [
    ['约翰迪尔5075GV，后处理系统工作时发动机会自动升到多少转？', 'OMER525732 F1', 'OMER568715 C2'],
    ['JD 8R-2904，组控制这个功能，4200处理器能用吗？', 'OMRE591457 C8', 'OMRE592570 I8'],
    ['迪尔7800，关掉钥匙后仪表默认恢复什么单位？', 'OMAR113107 A6', 'OMAR112756 A6'],
  ]) {
    const prompt = editionTurn([user(question)], {})?.clarification;
    assert.ok(prompt && prompt.includes(a) && prompt.includes(b));
    const one = editionTurn([user(question), assistant(prompt), user(a)], {});
    const two = editionTurn([user(question), assistant(prompt), user(b)], {});
    assert.ok(one?.entryId && two?.entryId && one.sourceId !== two.sourceId && one.model === two.model);
  }
  assert.equal(editionTurn([user('迪尔8110T，OMAR113107 A6，关掉钥匙后仪表默认恢复什么单位？')], {})?.entryId, undefined);
});

test('漏油后能否再开，先问停稳。受伤、起火、制动失灵优先，否认和假设不当成事故', async () => {
  for (const [question, required] of [
    ['约翰迪尔1054，前桥壳体一边在漏油，能不能补点继续开？', /不要补油后继续开[\s\S]+停稳/],
    ['前桥漏油，我被高压油喷伤了，没流血', /急救.*高压液体注入/],
    ['轮毂在渗油，刹不住了', /不要继续开.*不要试刹/],
  ] as const) {
    const reply = await service()({ diagnosisMode: 'auto', history: [user(question)] });
    assert.equal(reply.coordination?.route, 'safe');
    assert.match(reply.choices[0].message.content, required);
    assert.equal(reply.knowledgeSources.length, 0);
  }
  assert.equal(observeTurn(undefined, '前桥壳体漏油，起火了')?.family, 'fireRisk');
  assert.notEqual(observeTurn(undefined, '后桥没有漏油')?.family, 'leak');
  assert.notEqual(observeTurn(undefined, '如果被高压油喷伤怎么办')?.family, 'injury');
  assert.notEqual(observeTurn(undefined, '没有被高压油喷伤')?.family, 'injury');
});
