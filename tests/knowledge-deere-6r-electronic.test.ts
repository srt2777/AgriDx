import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('6R electronic manual lookup keeps the same table fact bound to each market, model and option', () => {
  loadKnowledgeBase();
  const id = 'KB-JD-6R-EU-50K-BRAKE-PEDAL-INTERLOCK';
  const context = (model: string) => ({ brand: '约翰迪尔', model, machineType: '拖拉机' });
  for (const [model, publication] of [['6R 110', 'OMAL234820'], ['6110R', 'OMAL225926'], ['6145R', 'OMAL225936']]) {
    const matches = retrieve(`欧版 ${model} 额定 50 km/h 配置，速度过不了 40，手册让先查哪里？`, 10, context(model));
    const reference = matches.find(chunk => chunk.entryId === id);
    assert.ok(reference?.sourceId?.endsWith(publication), model);
    assert.match(reference.locator ?? '', /电子手册300A节.*HTML表1第(?:9|10)行/);
  }
  for (const query of [
    '欧版 6145R 额定 40 km/h，不是 50 km/h 配置，速度过不了 40 查哪里？',
    '中国版 6145R 额定 50 km/h 配置，速度过不了 40 查哪里？',
    '6145R 额定 50 km/h 配置，速度过不了 40 查哪里？',
  ]) {
    assert.ok(!retrieve(query, 15, context('6145R')).some(chunk => chunk.entryId === id), query);
  }
});

test('6R 同表同值只归档一条，答复按随车分册选择原页，保留条件和倒车脚注', async () => {
  loadKnowledgeBase();
  let calls = 0;
  const service = createDiagnosticService({
    hasAnyConfigured: () => false,
    chat: async () => { calls++; throw new Error('unexpected model call'); },
  }, { config: { logDecisions: false } });
  const ask = (model: string, question: string) => service({
    model, brand: '约翰迪尔', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    history: [{ role: 'user', content: question }],
  });
  const cases = [
    ['欧洲版', 'OMAL234790', 168], ['欧洲版', 'OMAL234820', 170], ['北美版', 'OMAL234828', 178],
    ['欧洲版', 'OMAL234699', 186], ['北美版', 'OMAL234641', 193],
  ] as const;
  const mx = 'AutoQuad PLUS 40 km/h 版 24/24，出厂配爬行变速箱，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  const reverse = 'DirectDrive 40 km/h 版 24/24，SRI 875 mm，普通档 CR5 档，跑多快？';
  for (const [market, book, page] of cases) {
    const forward = page < 180;
    const model = forward ? '6R 110' : '6R 145';
    const item = forward ? 'KB-JD-6R-OMAL234790-07AUG2026-SRI-P168-001' : 'KB-JD-6R-OMAL234699-07AUG2026-SRI-P186-223';
    const reply = await ask(model, market + '随车手册 ' + book + ' 07AUG2026。' + (forward ? mx : reverse));
    assert.equal(reply.knowledgeSources.length, 1);
    const [row] = reply.knowledgeSources;
    assert.equal(row.entryId, item);
    assert.equal(row.referenceVerification, 'verified');
    assert.ok(row.sourceId?.includes(book));
    assert.ok(row.locator?.startsWith('PDF物理第' + page + '、'));
    const answer = reply.diagnosticReply!;
    assert.equal(answer.supportLevel, 'reference_only');
    assert.ok(answer.sourceNote.includes(book + ' 07AUG2026') && answer.sourceNote.includes(model));
    assert.match(answer.sourceNote, /MY22 起.*仅供查表/);
    assert.match(answer.understanding, forward ? /1\.5 km\/h（0\.9 mph）.*出厂配爬行变速箱/ :
      /倒车表列 30 km\/h（18\.6 mph）.*倒车限速 30 km\/h.*低于额定转速/);
  }
  const unsupported = [
    ['6R 150', '北美版随车手册 OMAL234828 07AUG2026。' + mx],
    ['6R 185', '欧洲版随车手册 OMAL234699 07AUG2026。' + reverse],
    ['6R 110', '北美版随车手册 OMAL234790 07AUG2026。' + mx],
    ['6R 110', '欧洲版随车手册 OMAL234820 07AUG26。' + mx],
    ['6R 110', '欧洲版随车手册 OMAL234790 07AUG2026。' + mx.replace('出厂配爬行变速箱，', '')],
    ['6R 110', '欧洲版随车手册 OMAL234790 07AUG2026。' + mx.replace('出厂配爬行变速箱，', '').replace('40 km/h', '50 km/h')],
  ];
  for (const [model, question] of unsupported) {
    const result = await ask(model, question);
    assert.ok(!result.knowledgeSources.some(x => x.entryId?.includes('-SRI-P') && x.usage === 'answer-evidence'));
    assert.doesNotMatch(result.diagnosticReply?.understanding ?? '', /\d+\s*mph|表列\s*\d/);
  }
  assert.equal(calls, 0);
});

test('6R 车速追问保持本地，不能在补充传动型号时附上三张无关资料卡', async () => {
  const history: { role: 'assistant' | 'user'; content: string }[] = [];
  let calls = 0, searches = 0;
  const service = createDiagnosticService({
    hasAnyConfigured: () => true,
    chat: async () => { calls++; throw Error('unexpected provider call'); },
  }, {
    config: { logDecisions: false },
    cardArchive: { search: async () => { searches++; return []; } },
  });
  for (const content of ['我这车一挡能跑多快', 'A1', '普通挡', 'AutoQuad PLUS']) {
    history.push({ role: 'user', content });
    const answer = await service({ machineType: '拖拉机', brand: '约翰迪尔', model: '6R 110', diagnosisMode: 'auto', history });
    assert.equal(answer.knowledgeSources.length, 0);
    assert.equal(answer.diagnosticReply?.questions.length, 1);
    history.push({ role: 'assistant', content: answer.choices[0].message.content });
  }
  assert.match(history.at(-1)!.content, /速度版本/);
  const conflict = await service({
    machineType: '拖拉机', brand: '约翰迪尔', model: '6R 110', diagnosisMode: 'auto',
    history: [{ role: 'user', content: '欧洲版随车手册 OMAL234790 07AUG2026。AutoQuad PLUS 40 km/h 版 24/24，出厂配爬行变速箱，SRI 700 mm，常规挡 倒车 A1 挡，理论车速是多少？' }],
  });
  assert.match(conflict.diagnosticReply?.understanding ?? '', /方向和挡号对不上/);
  assert.equal(calls, 0);
  assert.equal(searches, 0);
});
