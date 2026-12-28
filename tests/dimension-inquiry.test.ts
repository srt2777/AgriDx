import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { dimensionBooks, sixM } from '../shared/deere-6m-dimensions';
import { dimensionInquiry } from '../server/diagnosis/dimension-inquiry';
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
