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
