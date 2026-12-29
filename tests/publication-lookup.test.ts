import assert from 'node:assert/strict';
import { parsePages } from '../server/knowledge/pages';
import test from 'node:test';
import { pneumaticDiagram, publicationReply, publicationTurn } from '../server/diagnosis/publication-reply';
import { manualReferenceQuestion } from '../shared/manual-reference';
import { publicationRequest, publicationMatches, publicationTerms, publicationPositions, verifiedPoint } from '../server/knowledge/publication-lookup';
import { rankPassages } from '../server/knowledge/passage-rank';
import type { KnowledgeChunk } from '../server/knowledge/types';

function kit(name: string, count: number): KnowledgeChunk {
  const entryId = 'KB-TT50-' + name + '-14M7274';
  const sourceId = 'SRC-JD-II-MHM1780-29AUG22-53C2B82D';
  const locator = 'PDF物理第58页，印刷第56页';
  return {
    entryId, sourceId, locator, source: 'fixture.md', heading: entryId + '｜' + name + ' 套件 · 14M7274 六角螺母的表列数量',
    brand: '约翰迪尔', model: '6110M', models: ['6110M'], entryType: '机型资料',
    version: 'MHM1780 29AUG22 英语版', pages: { pdf: '58', printed: '56' },
    scopeBoundary: '限指定套件列和配置。', indexedReference: { entryId, sourceId },
    status: '证据页文本已核验。核对清单、原件行列与数值。自动复核通过。',
    text: ['- 手册要点：件号 14M7274（Hex Nut, M10）在 ' + name + ' 列的数量为 ' + count + '。',
      '- 适用条件：以该表配置和脚注为准。', '- 整理边界：不合计相邻列，不据此判定适装。',
      '- 依据：' + sourceId + '，' + locator + '，件号 14M7274。'].join('\n'),
  };
}

const selected = { brand: '约翰迪尔', model: '6110M', machineType: '拖拉机' };
const a = kit('BL16039', 2);
const b = kit('BL16040', 1);

test('一件多套不串列，件号不全先问，补全后才引用原行', () => {
  const first = { role: 'user', content: '14M7274 这个件号有几个？' };
  const incomplete = publicationTurn([first], selected)!;
  const prompt = publicationReply(incomplete, publicationMatches(incomplete, [a, b], selected));
  assert.equal(prompt.knowledgeChunks, 0);
  assert.match(prompt.choices[0].message.content, /套件号/);
  for (const [last, expected, number] of [['BL16039', a, 2], ['bl16040', b, 1]] as const) {
    const query = publicationTurn([first, prompt.choices[0].message, { role: 'user', content: last }], selected)!;
    assert.deepEqual(publicationTerms(expected), [last.toUpperCase(), '14M7274']);
    const rows = publicationMatches(query, [b, a], selected);
    assert.deepEqual(rows, [expected]);
    const reply = publicationReply(query, rows);
    const citation = reply.knowledgeSources![0];
    assert.equal(citation.entryId, expected.entryId);
    assert.equal(citation.referenceVerification, 'verified');
    assert.equal(citation.diagnosticEvidence, false);
    assert.equal(citation.usage, 'reference-only');
    assert.equal(citation.pages?.pdf, '58');
    assert.match(reply.choices[0].message.content, new RegExp('数量为 ' + number + '。'));
    assert.match(reply.choices[0].message.content, /不合计相邻列/);
    assert.notEqual(citation.models, expected.models);
  }
  assert.equal(publicationTurn([first, prompt.choices[0].message, { role: 'user', content: 'BL16039 刹车失灵' }], selected), undefined);
});

test('按件号交集加载分片，再校验本行、印次、机型、来源和印刷页', () => {
  const q = 'ＢＬ１６０３９ 套件的 14m7274 有几个？';
  const request = publicationRequest(q, selected)!;
  assert.deepEqual(publicationPositions(request, key => key.endsWith('14M7274') ? [1, 4, 9] : [4, 5]), [4]);
  assert.deepEqual(publicationMatches(request, [b], selected), []);
  const coverOnly = { ...a, models: undefined, model: '6110M, 6120M (S.N. 200001—)' };
  assert.deepEqual(publicationMatches(request, [coverOnly], selected), []);
  assert.deepEqual(publicationMatches(request, [coverOnly], { brand: selected.brand }), [coverOnly]);
  for (const change of [{ brand: '久保田' }, { model: '6110' }, { machineType: '插秧机' }, { faultCodes: ['A'] }]) {
    assert.deepEqual(publicationMatches(request, [a], { ...selected, ...change }), []);
  }
  for (const prefix of ['PDF第56页', '第58页', '29AUG21 ', '另一台自制的拖拉机']) {
    const query = publicationRequest(prefix + q, selected)!;
    assert.deepEqual(publicationMatches(query, [a], selected), []);
  }
  for (const prefix of ['PDF第58页', '第56页', '29AUG22 ']) {
    assert.deepEqual(publicationMatches(publicationRequest(prefix + q, selected)!, [a], selected), [a]);
  }
  for (const change of [{ indexedReference: undefined }, { pages: { pdf: '57' } }, { status: '待核验' },
    { status: a.status + '核验失败' }, { text: a.text.replace('- 整理边界：', '-') },
    { text: a.text.replace(a.sourceId!, 'SRC-OTHER') }]) {
    assert.equal(verifiedPoint({ ...a, ...change }), false);
  }
  assert.equal(manualReferenceQuestion({ ...a, entryId: a.entryId!, sourceId: a.sourceId!,
    content: a.text, status: '待核验' }, 'zh', ''), undefined);
});

test('自由描述的故障、安全或改装请求不走条目直读', () => {
  const part = 'BL16039 套件 14M7274 ';
  for (const message of ['突然着火了', '受伤了', '能不能短接？', '能装吗？', '漏油', '卡死，怎么拆', '不工作', '报码 ECU 000110.15']) {
    assert.equal(publicationRequest(part + message, selected), undefined, message);
  }
  assert.equal(publicationRequest('查阅 ' + a.entryId + '，发动机冒烟'), undefined);
  assert.equal(publicationRequest('图 LX1368449 标号 A 和 B 是什么？'), undefined);
  assert.equal(publicationRequest(part + '数量？', { faultCodes: ['1.02'] }), undefined);
});

test('手册同页不同档位分别保留，跨印次和跨页先澄清，排名不改写条件或参数', () => {
  function light(n: number, original: string): KnowledgeChunk {
    const entryId = 'KB-JD-EF50-' + String(n).padStart(24, '0');
    return { ...a, entryId, entryType: '操作/维护知识', heading: entryId + '｜指示灯', version: 'OMAL112048 D7 English',
      requiredManualNumber: 'OMAL112048', indexedReference: { entryId, sourceId: a.sourceId! },
      text: a.text.replace(/手册要点：.+/, '手册要点：' + original) };
  }
  const on = light(1, 'Indicator lights 1 and 2 should flash and 5, 8, 9 and 11 should glow as soon as the main switch is turned on.');
  const end = light(2, 'With main switch in end position, lights 7, 8, 9, 12 and 13 should glow.');
  const unrelated = light(3, 'The cab has an adjustable seat.');
  const rows = [unrelated, end, on];
  assert.deepEqual(rankPassages('打开主开关哪些灯要亮', rows), [on, end]);
  assert.deepEqual(rankPassages('主开关在末端位置灯亮起', rows).at(0), end);
  assert.deepEqual(rankPassages('主开关 267 号灯', rows), []);
  const query = publicationRequest('OMAL112048 D7 第56页打开开关哪些灯要亮？', selected)!;
  const result = publicationReply(query, publicationMatches(query, rows, selected));
  assert.equal(result.knowledgeChunks, 2);
  assert.match(result.choices[0].message.content, /1、2 号指示灯应闪烁，5、8、9、11 号灯应亮起/);
  assert.match(result.choices[0].message.content, /末端位置时，7、8、9、12、13 号/);
  assert.equal(publicationReply(query, [on, { ...end, version: 'OMAL112048 D8' }]).knowledgeChunks, 0);
  assert.deepEqual(publicationMatches({ ...query, issue: 'D8' }, rows, selected), []);
});

test('印刷页与物理页分开，保留空格、分节数字和原印字母', () => {
  for (const [original, printed, typed] of [['3 - 23', '3 - 23', '3-23'], ['C 13', 'C 13', 'C13'],
    ['68（Operating (Hydrostatic Models)）', '68', '68'], ['300-14-1', '300-14-1', '300-14-1']]) {
    const locator = 'PDF物理第95页，印刷第' + original + '页';
    const pages = parsePages(locator);
    assert.deepEqual(pages, { pdf: '95', printed });
    const row = { ...a, locator, pages, text: a.text.replace(a.locator!, locator) };
    const query = publicationRequest('BL16039 套件第' + typed + '页 14M7274 有几个？', selected)!;
    assert.deepEqual(publicationMatches(query, [row], selected), [row]);
  }
});

test('数字机型只从书名前移除，部件标号必须指向制动阀，图示不能代替现场处置', () => {
  const machine = { brand: 'Belarus', model: '821', machineType: '拖拉机' };
  const text = '821 的说明书里，压缩空气通过什么到达制动阀（12）？';
  const request = publicationRequest(text, machine)!;
  assert.ok(request && !request.subject!.includes('821') && request.subject!.includes('12'));
  const make = (fact: string): KnowledgeChunk => {
    const entryId = 'KB-OG50-' + 'E'.repeat(22);
    return { ...a, entryId, ...machine, models: ['821'], heading: entryId + '｜气制动系统',
      entryType: '操作/维护知识', indexedReference: { entryId, sourceId: a.sourceId! },
      text: a.text.replace(/手册要点：.+/, '手册要点：' + fact) };
  };
  const line = make('Compressed air passes from the tank to the brake valve (12) via the piping.');
  const other = make('From the brake valve the air passes via control line (12) to the coupling head (10).');
  assert.deepEqual(rankPassages(request.subject!, [other, line]), [line]);
  const diagram = pneumaticDiagram(request, [line]);
  assert.equal(diagram?.entry.diagnosticEvidence, false);
  assert.match(diagram!.text, /储气筒经管路到达制动阀（12）/);
  assert.match(diagram!.source, /PDF物理第58页/);
  assert.equal(pneumaticDiagram(request, [line, other]), undefined);
  for (const bad of [other, { ...line, riskLevel: 'high' as const }, { ...line, status: '待核实' },
    make('Compressed air passes from the tank to the brake valve (12) via the piping. Adjust the pressure.')]) {
    assert.equal(pneumaticDiagram(request, [bad]), undefined);
  }
  for (const changed of [text.replace('821', '921'), text.replace('12', '11'), text + '刹不住', text + '能拆吗',
    text + '压力怎么调', text + '现在没有刹车']) {
    const next = publicationRequest(changed, machine);
    assert.equal(next && pneumaticDiagram(next, [line]), undefined, changed);
  }
});
