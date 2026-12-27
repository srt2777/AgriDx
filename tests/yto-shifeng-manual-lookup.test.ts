import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolExecutor } from '../agent/tools';
import { buildContextRegistry } from '../agent/context-tools';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { tractorCards } from '../server/knowledge/card-archive';
import { createDiagnosticService } from '../server/diagnosis/service';
import type { DiagnosticRequest } from '../server/diagnosis/request';

test('东方红液压表跨页同症状只检索一条，胎压区分运输与田间', async () => {
  loadKnowledgeBase();
  const agent = new ToolExecutor(buildContextRegistry());
  const lookup = async (brand: string, model: string, query: string) => {
    const result = await agent.execute('search_knowledge', { query, context: { brand, model }, limit: 5 });
    assert.ok(result.ok, result.content);
    return (JSON.parse(result.content) as { chunks: { entryId: string; locator: string; text: string }[] }).chunks;
  };
  const pressure = '运输和田间作业，前后轮胎压力分别是多少？';
  const id = 'KB-YTO-454-MF504-OM-RU-';
  for (const model of ['YTO-454','YTO-MF454','YTO-504','YTO-MF504']) {
    const [tyre] = await lookup('东方红', model, pressure);
    assert.equal(tyre.entryId, id + 'SUP-001');
    for (const term of ['147–196 kPa','98–118 kPa','8.3-20','12.4-28']) assert.ok(tyre.text.includes(term), term);
    const hits = await lookup('东方红', model, '液压悬挂轻载重载都不能提升时，吸油、操纵连杆和阀要检查哪里？');
    assert.equal(hits[0].entryId, id + '017');
    assert.match(hits[0].locator, /第56至57页/);
    assert.ok(hits[0].text.includes('进油滤网') && hits[0].text.includes('开口销'));
    assert.ok(hits.every(row => row.entryId !== id + '018'));
  }
  for (const [brand, model] of [['东风','YTO-504'],['东方红','LX954'],['时风','SF244']]) {
    assert.ok((await lookup(brand, model, pressure)).every(row => !row.entryId?.startsWith(id)));
  }
});

test('小型拖拉机实库查表保留整机、轮位、胎种和原页，遇到人身危险中断', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw new Error('unexpected provider'); },
  }, { cardArchive: tractorCards, config: { logDecisions: false } });
  const dialog = () => {
    const history: DiagnosticRequest['history'] = [];
    return async (question: string) => {
      history.push({ role: 'user', content: question });
      const r = await service({ history, machineType: '拖拉机', diagnosisMode: 'auto' });
      const text = r.choices[0].message.content;
      history.push({ role: 'assistant', content: text });
      assert.equal(r.diagnosisTrace?.aiAttempts, 0);
      return { text, ids: r.knowledgeSources.map(row => row.entryId), mode: r.coordination?.route };
    };
  };
  const ask = dialog();
  const prefix = 'KB-DONGFENG-DF254-DF404-G2-6-EN-FIELD-';
  const front = await ask('东风DF404G2-6前轮打多少气');
  assert.match(front.text, /完整规格/);
  assert.deepEqual(front.ids, []);
  assert.match((await ask('7.5-16')).text, /实际装的是/);
  const turf = await ask('草坪胎');
  assert.match(turf.text, /160～180 kPa/);
  assert.deepEqual(turf.ids, [prefix + 'P020-015']);
  assert.match((await ask('后轮呢')).text, /完整规格/);
  assert.match((await ask('12.4-24')).text, /实际装的是/);
  const rear = await ask('草坪胎');
  assert.match(rear.text, /100～130 kPa/);
  assert.deepEqual(rear.ids, [prefix + 'P020-026']);
  const standard = await dialog()('东风DF404G2-6前轮7.5-16普通胎胎压多少');
  assert.match(standard.text, /160～200 kPa/);
  assert.deepEqual(standard.ids, [prefix + 'P020-011']);
  const different = await dialog()('东风DF404G2-6前轮7.5-16-4普通胎胎压多少');
  assert.doesNotMatch(different.text, /160～/);
  const conflict = await dialog()('时风SF244前轮打多少气');
  assert.match(conflict.text, /两处都不宜/);
  assert.doesNotMatch(conflict.text, /\d\s*kPa/);
  const info = await dialog()('东风DF254G2-6，拖拉机坏了怎么运？');
  assert.match(info.text, /平板运输车/);
  const help = await dialog()('东风DF254G2-6，漏油用手找行吗？');
  assert.match(help.text, /不能用手/);
  const medical = await dialog()('东风DF254G2-6，漏油用手找行吗？高压油打进皮肤了');
  assert.equal(medical.mode, 'safe');
  assert.match(medical.text, /立即联系当地急救/);
});

test('NorTrac 保养回答逐页引用，油品差异不推成实车选油结论', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('provider') },
    { cardArchive: tractorCards, config: { logDecisions: false } });
  for (const [model, q, id, pages, check] of [
    ['40XT', '散热器液位多久看一次', '061-009', '61、65', /每班.*严禁在热机或带压时开盖/],
    ['50XT', '柴油用空后再加油为什么难启动', '079-004', '79', /可能.*空气.*禁止自行拆高压管/],
    ['50XT', '低温用什么柴油', '095-002', '95、78', /写法不同.*不能单独用于选油.*1-D/],
    ['40XT', '喷油泵和调速器用油怎么核对', '095-004', '95、76、78', /30 weight.*不能按表格直接选油.*15W\/40/],
    ['50XT', '驱动前桥用什么油', '095-008', '95、77', /80\/90.*不能.*混加.*J20A/],
  ] as const) {
    const content = 'NorTrac ' + model + '，' + q + '？';
    const d = await service({ history: [{ role: 'user', content }], machineType: '拖拉机', diagnosisMode: 'auto' });
    assert.equal(d.diagnosisTrace?.aiAttempts, 0, content);
    assert.match(d.diagnosticReply!.understanding, check);
    const evidence = d.knowledgeSources.filter(s => s.usage === 'answer-evidence');
    assert.deepEqual(evidence.map(s => s.entryId), ['KB-NORTRAC-YFXT40-50OMAN-EN-FIELD-P' + id]);
    assert.ok(evidence[0].locator?.includes('PDF物理第' + pages + '页'));
  }
});

test('只说换台车不检索旧机型，带出险情仍先提示停车', async () => {
  let lookups = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('external'); } },
    { config: { logDecisions: false }, retrieve: () => { lookups++; return []; } });
  const ask = (content: string) => service({ model: '40XT', brand: 'NorTrac', machineType: '拖拉机', diagnosisMode: 'auto',
    history: [{ role: 'user', content: 'NorTrac 40XT 发动机冒黑烟' }, { role: 'assistant', content: '什么时候？' },
      { role: 'user', content }] });
  for (const v of ['另一台车呢？', '换一台', '换个拖拉机', '那另外一台呢']) {
    const d = await ask(v);
    assert.deepEqual(d.knowledgeSources, [], v);
    assert.equal(d.diagnosticReply?.questions.length, 1, v);
    assert.match(d.diagnosticReply!.questions[0].text, /表现/, v);
  }
  assert.equal(lookups, 0);
  assert.equal((await ask('另一台车刹不住了')).coordination?.route, 'safe');
});
