import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { dimensionBooks, sixM } from '../shared/deere-6m-dimensions';
import { configureIndexedModels, resolveScope } from '../server/knowledge/scope';
import { dimensionInquiry, measurementTurn } from '../server/diagnosis/dimension-inquiry';
import { createDiagnosticService } from '../server/diagnosis/service';

const scope = { machineType: '拖拉机', brand: '约翰迪尔', model: '6M-2104' };
const user = (content: string) => ({ role: 'user' as const, content });
const read = (text: string) => dimensionInquiry([user(text)], scope);

test('6M exhibit page references match the active Chinese source, original digest and print', () => {
  const sources = JSON.parse(fs.readFileSync('知识库/整理后的知识库/农用拖拉机知识库/sources.json', 'utf8'));
  for (const ref of dimensionBooks) {
    const source = sources.find((s: { source_id: string }) => s.source_id === ref.source);
    assert.ok(source && source.models.includes(ref.model));
    assert.ok(source.version.startsWith(ref.book));
    assert.ok(source.manual_pdf_pages >= ref.page);
    assert.equal(source.manual_sha256, ref.sha256);
    assert.equal(source.url, ref.href);
    assert.match(source.status, /已核对原件|已核验/);
  }
});

test('compare manuals when no print is identified, and follow only the immediately confirmed print', () => {
  const result = read('这台的轴距是多少？');
  assert.match(result!.understanding, /H1.*2685.*\n.*G4.*2800/);
  assert.equal(result!.questions.length, 1);
  assert.equal(result!.supportLevel, 'reference_only');
  assert.match(result!.sourceNote, /145-1.*123.*\n.*500A-1.*310/);
  const follow = dimensionInquiry([user('这台的轴距是多少？'),
    { role: 'assistant', content: '随车手册是哪一版？' }, user('OMAL235255 H1')], scope);
  assert.match(follow!.understanding, /2685/);
  assert.doesNotMatch(follow!.understanding, /2800/);
  assert.equal(follow!.questions.length, 0);
  assert.ok(follow!.sourceNote.includes(sixM.h1.source));
  assert.equal(dimensionInquiry([user('6M-1854轴距？')], { ...scope, model: '6M-1854' }), undefined);
  assert.equal(dimensionInquiry([user('6M-2104的轴距？')], { ...scope, brand: '东方红' }), undefined);
  for (const text of ['轴距异响怎么修', '轴距多少？还有人被压住了', '欧洲版 G4 轴距', '轴距和轮距怎么调', '6M-2104 H2 车长', '前悬挂多长？']) {
    assert.equal(read(text), undefined, text);
  }
  for (const text of ['G4 H1 轴距', 'OMAL249104 序列号099999车长', 'OMAL235255 第500A-1页的轴距']) {
    assert.equal(read(text)?.supportLevel, 'none', text);
    assert.doesNotMatch(read(text)!.understanding, /2800|2685|5580|5450/);
  }
});

test('converts only the requested field and retains the printed dimensions and provenance', () => {
  const metres = read('6M-2104 G4 的轴距和总长各是多少米？');
  assert.match(metres!.understanding, /轴距 2\.8 米（2800 毫米）.*总长 5\.58 米（5580 毫米）/);
  assert.match(metres!.sourceNote, /500A-1/);
  assert.match(read('H1 的轴距是多少厘米？')!.understanding, /268\.5 厘米（2685 毫米）/);
  assert.match(read('H1 的轴距是多少mm？')!.understanding, /2685 毫米/);
  assert.equal(read('H1 的车长多少英寸？'), undefined);
});

test('direct dimensional questions cite only the matched print without triggering fault retrieval', async () => {
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('unrelated diagnostic records'),
    prepareRetrieval: async () => assert.fail('should not read fault shards'),
  });
  for (const [text, expected] of [
    ['这台的轴距是多少？', '2685'],
    ['约翰迪尔 6M-2104 的轴距是 2685 还是 2800？', '2800'],
    ['约翰迪尔 6M-2104(G4) MR47，OMAL249104 15SEP2026 第 500A-1 页的轴距是多少？', '2800'],
    ['迪尔6M-2104，OMAL235255 H1的整车长度能帮我查一下吗', '5450'],
  ]) {
    const result = await run({ history: [user(text)], diagnosisMode: 'knowledge_only',
      ...text.startsWith('这台') ? scope : { machineType: '拖拉机' } });
    assert.ok(result.choices[0].message.content.includes(expected), text + ' ' + result.choices[0].message.content);
    assert.equal(result.knowledgeSources.length, 0);
    assert.match(result.diagnosticReply!.sourceNote, /SRC-JD-6M-OMAL/);
  }
});

test('in a populated model vocabulary, retain actual identities while reading a dimension or a printed page', async t => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔',
    models: ['2800', '6M-2104', '6M-2104(G4)'] }]);
  t.after(() => configureIndexedModels([]));
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('irrelevant fault shards'),
    prepareRetrieval: async () => assert.fail('irrelevant fault search'),
  });
  const both = '约翰迪尔 6M-2104 的轴距是 2685 还是 2800？';
  const follow = [user(both), { role: 'assistant' as const, content: '随车手册封面是哪一版？' }];
  const plate = '约翰迪尔 6M-2104(G4) MR47，OMAL249104 15SEP2026 第 500A-1 页的轴距是多少？';
  for (const [selected, history, expected] of [
    [{}, [user(both)], /H1.*2685.*\n.*G4.*2800/],
    [{}, [user('约翰迪尔６Ｍ－２１０４的轴距是２６８５还是２８００？')], /H1.*2685.*\n.*G4.*2800/],
    [scope, [user('这台的轴距是2685还是2800？')], /H1.*2685.*\n.*G4.*2800/],
    [{}, [user(plate)], /G4.*2800/],
    [{ ...scope, model: '6M-2104(G4)' }, [user('OMAL249104 第500A-1页的轴距多少？')], /G4.*2800/],
    [{}, [...follow, user('OMAL249104')], /G4.*2800/],
    [{}, [...follow, user('我这本写着 H1')], /H1.*2685/],
  ] as const) {
    const result = await run({ ...('machineType' in selected ? selected : { machineType: '拖拉机' }), history: [...history], diagnosisMode: 'knowledge_only' });
    assert.match(result.diagnosticReply!.understanding, expected, history.at(-1)!.content);
    assert.match(result.diagnosticReply!.sourceNote, /SRC-JD-6M-OMAL/);
    assert.doesNotMatch(result.choices[0].message.content, /风扇|报警|试车/);
    if (history.length > 1) assert.equal(result.diagnosticReply!.sourceNote.split('\n').length, 1);
  }
  assert.deepEqual(resolveScope('约翰迪尔 2800 的轴距是多少？', {}).models, ['2800']);
  assert.deepEqual(resolveScope('约翰迪尔 2800 和6M-2104的轴距是多少？', {}).models, ['2800', '6m2104']);
  assert.ok(resolveScope(both, { model: '2800' }).identityConflict);
  assert.ok(resolveScope(plate, scope).identityConflict);
  assert.ok(resolveScope('6M-2104 的轴距是 2685，另一台型号 2800', scope).identityConflict);
  assert.ok(resolveScope('6M-2104 的轴距是多少？另一台型号 MR47', scope).identityConflict);
});

test('carry a dimension through the chosen machine and book, without reusing an assistant suggestion', async t => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔',
    models: ['2800', '6M-2104', '6M-2104(G4)'] }]);
  t.after(() => configureIndexedModels([]));
  const ask = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('unexpected diagnostic retrieval'),
  });
  for (const first of ['我这个拖拉机的轴距是多少？', '6M-2104 和 2800 的轴距分别是多少？']) {
    const history: { role: 'user' | 'assistant'; content: string }[] = [];
    for (const [question, expected] of [
      [first, /型号/], ['先看6M-2104', /H1.*2685.*\n.*G4.*2800/], ['G4', /序列号 100001 起.*2800/],
    ] as const) {
      history.push(user(question));
      const result = await ask({ history, machineType: '拖拉机', diagnosisMode: 'knowledge_only' });
      const reply = result.choices[0].message.content;
      assert.match(reply, expected);
      if (question === 'G4') {
        assert.match(reply, /OMAL249104.*500A-1/);
        assert.doesNotMatch(reply, /2685|OMAL235255/);
      }
      history.push({ role: 'assistant', content: reply });
    }
  }
});

test('closed LF captions preserve field, source limits and independent machine identities', () => {
  const lf = { brand: '东方红', model: 'LF804S' };
  const ask = (text: string, previous?: string) =>
    measurementTurn([...(previous ? [user(previous), { role: 'assistant', content: 'LF804S 轴距' }] : []), user(text)], lf);
  assert.equal(ask('这台的轴距是多少米？')?.question, '东方红 LF804S 的轴距是多少米');
  for (const prior of ['已经改装过', '国四版本', 'LF954S 轴距是多少', '另一台 LF954S', '油管喷油', '易损件表第3项']) {
    assert.equal(ask('那轴距呢？', prior)?.question, undefined, prior);
  }
  for (const q of ['车长是多少，车着火了', '国四车宽是多少', '车长多少英寸', '轴距和轮距怎么调',
    '这台的轴距，司机受伤了', 'LF954S的轴距是多少', '方向盘转不动，轴距多少']) {
    assert.equal(ask(q)?.question, undefined, q);
  }
  assert.equal(ask('约翰迪尔 LF804S', '轴距是多少')?.question, undefined);
  assert.equal(ask('不知道啥型号', '车宽是多少')?.reply?.questions.length, 1);
  assert.equal(ask('其实我是国四的', '轴距是多少')?.reply?.supportLevel, 'none');
});

test('when the driver has no handbook, stop before choosing an edition or asking for the known machine again', async t => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔', models: ['6M-2104'] }]);
  t.after(() => configureIndexedModels([]));
  const run = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('unexpected search'),
  });
  const request = { machineType: '拖拉机', diagnosisMode: 'knowledge_only' as const };
  const start = user('约翰迪尔 6M-2104 轴距多少');
  const first = await run({ ...request, history: [start] });
  assert.match(first.diagnosticReply!.questions[0].text, /手册/);
  const prev = [start, { role: 'assistant' as const, content: first.choices[0].message.content }];
  for (const term of ['不清楚', '手边没有', '不知道是哪一版', '没带手册']) {
    const end = await run({ ...request, history: [...prev, user(term)] });
    assert.match(end.diagnosticReply!.understanding, /核对封面.*序列号/);
    assert.doesNotMatch(end.choices[0].message.content, /看清哪些字母|2685|2800/);
    assert.equal(end.diagnosticReply!.questions.length, 0);
    assert.equal(end.knowledgeSources.length, 0);
  }
  assert.equal(measurementTurn([...prev, user('不清楚，前轮在冒烟')], scope), undefined);
});

test('a missing tyre size closes the wheel chart without asking for an already known model', async t => {
  configureIndexedModels([{ source: 'fixture', text: 'fixture', heading: 'fixture', brand: '约翰迪尔', models: ['6145R'] }]);
  t.after(() => configureIndexedModels([]));
  const run = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => assert.fail('external API') }, {
    config: { logDecisions: false }, retrieve: () => assert.fail('no tyre data'),
    prepareRetrieval: async () => assert.fail('incomplete chart'),
  });
  for (const diagnosisMode of ['auto', 'knowledge_only'] as const) {
    for (const side of ['前', '后']) {
      const opening = user('约翰迪尔 6145R ' + side + '轮距多少');
      const start = await run({ history: [opening], machineType: '拖拉机', diagnosisMode });
      assert.match(start.diagnosticReply!.questions[0].text, /胎侧/);
      const prompt = { role: 'assistant' as const, content: start.choices[0].message.content };
      for (const missing of ['不清楚', '不知道', '看不清']) {
        const end = await run({ history: [opening, prompt, user(missing)], machineType: '拖拉机', diagnosisMode });
        assert.equal(end.diagnosticReply!.questions.length, 0, end.diagnosticReply!.understanding);
        assert.match(end.diagnosticReply!.understanding, /不用开车或拆轮/);
        assert.equal(end.knowledgeSources.length, 0);
        assert.equal(end.diagnosisTrace?.aiAttempts, 0);
      }
    }
  }
});
