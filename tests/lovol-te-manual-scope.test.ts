import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';

test('TE manual keeps contradictory drive labels pending until the machine drive is identified', () => {
  loadKnowledgeBase();
  const context = { brand: '雷沃', model: 'TE304' };
  const id = 'KB-LOVOL-TE-SM034-TS-017';
  const entry = (question: string, model = context.model) =>
    retrieve(question + ' ' + id, 6, { ...context, model }).find(row => row.entryId === id);
  assert.equal(entry('传动轴护套发热')?.applicability, 'pending');
  assert.equal(entry('四轮驱动，传动轴护套发热')?.applicability, 'matched');
  assert.equal(entry('两轮驱动，传动轴护套发热'), undefined);
  assert.equal(entry('四驱，传动轴护套发热', 'TE304-G4'), undefined);
});

test('雷沃后桥图表用独立的预紧力矩与页码答复，指定其他手册时排除该来源', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('expected local'); } });
  const question = '图5-6二轴圆锥轴承的游隙多少才需重调，转动力矩量在哪个齿轮上？';
  async function ask(book: string) {
    return service(parseDiagnosticRequest({ machineType: '拖拉机', brand: '雷沃', model: 'TE304', diagnosisMode: 'knowledge_only',
      messages: [{ role: 'user', content: ['雷沃 TE304',book,question].join(' ') }] }));
  }
  for (const edition of ['', 'TE-SM-03.4 英文手册']) {
    const result = await ask(edition);
    assert.match(result.diagnosticReply!.understanding, /1\.5～2\.5 N·m/);
    assert.match(result.diagnosticReply!.understanding, /主动锥齿轮/);
    assert.match(result.diagnosticReply!.sourceNote, /PDF物理第69页，印刷第58页/);
    assert.equal(result.diagnosticReply!.supportLevel, 'reference_only');
  }
  for (const wrong of ['TL2-SM-02 手册', 'TE-SM-03.4-A 手册', 'DEVONN 手册']) {
    const result = await ask(wrong);
    assert.doesNotMatch(result.diagnosticReply!.understanding, /1\.5～2\.5/);
    assert.ok(result.knowledgeSources?.every(source => source.sourceId !== 'SRC-LOVOL-TE-SM-03-4-2015-EN'));
  }
});
