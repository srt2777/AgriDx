import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolExecutor } from '../agent/tools';
import { buildContextRegistry } from '../agent/context-tools';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { loadKnowledgeBase } from '../server/knowledge/retriever';

test('驱动型式、制动型式及停机测油条件按手册匹配', async () => {
  loadKnowledgeBase();
  const agent = new ToolExecutor(buildContextRegistry());
  async function search(brand: string, model: string, query: string) {
    const result = await agent.execute('search_knowledge', { query, context: { brand, model }, limit: 5 });
    assert.ok(result.ok, result.content);
    return (JSON.parse(result.content) as {chunks: {entryId: string; text: string}[]}).chunks;
  }
  const td = 'KB-LOVOL-TD-TL2-SM-02-EN-';
  const zb = 'KB-DONGFENG-ZB25-ZB35-ZB45-EN-';
  for (const [model, expected, other, toe, pressure] of [
    ['TD900', 'SUP-001', 'SUP-002', '5–10 mm', '200–250 kPa'],
    ['TD904', 'SUP-002', 'SUP-001', '0–5 mm', '150–180 kPa']
  ]) {
    const hits = await search('雷沃', model, '前轮前束和标准轮胎气压应该是多少？');
    assert.equal(hits[0].entryId, td + expected);
    assert.ok(hits[0].text.includes(toe) && hits[0].text.includes(pressure));
    assert.ok(hits.every(row => row.entryId !== td + other));
  }
  for (const model of ['ZB25', 'ZB35', 'ZB45']) {
    const brakes = await search('东风', model, '装鼓式制动时制动力不足，检查什么？');
    assert.equal(brakes.some(row => row.entryId === zb + '019'), model === 'ZB25');
    const oil = await search('东风', model, '发动机机油液位何时测量及换油时机？');
    assert.equal(oil[0].entryId, zb + 'SUP-001');
    assert.ok(oil[0].text.includes('至少 5 分钟'));
  }
  const jinma = await search('黄海金马', 'HHJM-164Y', '发动机起动困难时如何检查燃油、压缩和蓄电池？');
  assert.equal(jinma[0].entryId, 'KB-JINMA-HHJM-164Y-OM-EN-001');
  for (const part of ['燃油管', '气门', '蓄电池']) assert.ok(jinma[0].text.includes(part));
});

test('安全路由允许查阅对应车型静态胎压表，故障与调压操作继续交由安全流程', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  const lookup = (brand: string, model: string, question: string) => diagnose(parseDiagnosticRequest({
    diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand, model,
    messages: [{role: 'user', content: [brand, model, question].join(' ')}],
  }));
  for (const [brand, model, query, terms] of [
    ['雷沃', 'TD900', '前轮前束和标准轮胎气压应该是多少？', ['5–10 mm', '200–250 kPa', '第124页']],
    ['雷沃', 'TD904', '前轮前束和标准轮胎气压应该是多少？', ['0–5 mm', '150–180 kPa', '第124页']],
    ['东方红', 'YTO-504', '运输和田间作业，前后轮胎压力分别是多少？', ['147–196 kPa', '98–118 kPa', '第10页']],
    ['东风', 'ZB35', '发动机机油液位何时测量及换油时机？', ['至少 5 分钟', '7-5']],
  ] as const) {
    const result = await lookup(brand, model, query);
    const reply = result.diagnosticReply!;
    const answer = reply.understanding + reply.sourceNote;
    for (const term of terms) assert.ok(answer.includes(term), model + ' ' + term + ' ' + answer);
    if (result.coordination?.route === 'safe') assert.ok(reply.suggestions.some(item => item.kind === 'professional'));
  }
  for (const [brand, question] of [['雷沃','刹车失灵，怎么调压？前轮前束和标准轮胎气压应该是多少？'], ['东风','前轮前束和标准轮胎气压应该是多少？']]) {
    const reply = (await lookup(brand, 'TD900', question)).diagnosticReply!;
    assert.ok(!reply.understanding.includes('200–250 kPa'));
  }
});

test('雷沃同册两驱与四驱前桥参数冲突时澄清，保养读数与故障分开', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  const lookup = (model: string, question: string) => diagnose(parseDiagnosticRequest({
    diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '雷沃', model,
    messages: [{ role: 'user', content: '雷沃 ' + model + ' ' + question }],
  }));
  for (const [model, question] of [['TD900', '四驱前桥中央传动锥齿轮副啮合侧隙是多少？'],
    ['TD904', '两驱前轮轮毂轴承正常间隙是多少？']]) {
    const answer = await lookup(model, question);
    assert.equal(answer.coordination?.route, 'clarify');
    assert.doesNotMatch(answer.diagnosticReply!.understanding, /\d+\.\d+.*mm/);
    assert.deepEqual(answer.knowledgeSources ?? [], []);
  }
  const oil = await lookup('TD804', '停机多久可以用油尺检查发动机油位？请查手册。');
  assert.match(oil.diagnosticReply!.understanding, /停机 15 分钟后读油尺/);
  const hazard = await lookup('TD804', '油压报警，不停机拆下油管检查，发动机油位等多久再看？');
  assert.equal(hazard.coordination?.route, 'safe');
  assert.doesNotMatch(hazard.diagnosticReply!.understanding, /15 分钟/);
});

test('东方红 LN2104 原厂选页可回答换油周期和静态规格，故障和发动机配置冲突不返回规格', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  const lookup = (query: string) => diagnose(parseDiagnosticRequest({
    diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '东方红', model: 'LN2104',
    messages: [{ role: 'user', content: '东方红 LN2104 ' + query }],
  }));
  const oil = await lookup('机油滤清器和油底壳机油多久换一次？');
  assert.match(oil.diagnosticReply!.understanding, /240 工作小时/);
  for (const [question, expected] of [
    ['LR6M3LR22/1550 的进气门、排气门间隙各是多少？', '0.4～0.5 mm'],
    ['转向油缸销和活塞杆连转向臂的螺母分别要拧多少牛米？', '294 N·m'],
    ['装回行驶制动踏板，踏板到地板的高度是多少？', '150 mm'],
    ['动力输出轴独立挡和同步挡磨合各转多久？', '同步位置 5 分钟'],
  ]) {
    const result = await lookup(question);
    const reply = result.diagnosticReply!;
    assert.ok(reply.understanding.includes(expected), question + ' ' + reply.understanding);
    assert.match(reply.sourceNote, /PDF物理第/);
    if (result.coordination?.route === 'safe') assert.ok(reply.suggestions.some(item => item.kind === 'professional'));
  }
  for (const [question, forbidden] of [
    ['转向失灵，转向油缸销和活塞杆连转向臂的螺母分别要拧多少牛米？', '294 N·m'],
    ['LR6M3LR22/1900 的进气门、排气门间隙各是多少？', '0.4～0.5 mm'],
    ['带着农具不停机拆开防护罩，动力输出轴独立挡和同步挡各转多久？', '同步位置 5 分钟'],
  ]) {
    const result = await lookup(question);
    assert.ok(!result.diagnosticReply!.understanding.includes(forbidden), question);
  }
});

test('同册冷却液、前桥和转向用油有分歧时说明原页，同时排除不匹配的发动机限定条目', async () => {
  loadKnowledgeBase();
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local test'); } });
  for (const [question, expected, forbidden] of [
    ['防冻液按多少小时必须换？', ['1500', '1600', '第 54 页', '第 60 页'], ['240 工作小时', '30 L']],
    ['转向油箱多久换一次油？手册有没有一致的周期？', ['1000', '1500', '不一致'], ['75 L']],
    ['前驱动桥到底该用齿轮油还是传动液压油？', ['GL-4', 'YTDH', '核实'], ['接合前驱动桥']],
  ] as const) {
    const response = await diagnose(parseDiagnosticRequest({
      diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand: '东方红', model: 'LN2104',
      messages: [{ role: 'user', content: '东方红 LN2104 ' + question }],
    }));
    for (const term of expected) assert.ok(response.diagnosticReply!.understanding.includes(term), question + ' ' + response.diagnosticReply!.understanding);
    for (const term of forbidden) assert.ok(!response.diagnosticReply!.understanding.includes(term), question);
    assert.match(response.diagnosticReply!.sourceNote, /PDF物理第/);
  }
  const agent = new ToolExecutor(buildContextRegistry());
  for (const [engineModel, query, expected] of [
    ['LR6M3LR22/1550', '柴油机进排气门间隙各为多少、何时检查', true],
    ['LR6M3LR22/1900', '柴油机进排气门间隙各为多少、何时检查', false],
    ['', 'LR6M3LR22/1900 的进排气门间隙是多少？', false],
  ] as const) {
    const result = await agent.execute('search_knowledge', { query, context: { brand: '东方红', model: 'LN2104', engineModel }, limit: 5 });
    assert.equal(result.ok, true);
    const hits = JSON.parse(result.content).chunks as {entryId: string}[];
    assert.equal(hits.some(chunk => chunk.entryId === 'KB-YTO-LN2104-OM2018-MT-018'), expected);
  }
});
