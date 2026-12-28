import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadArchive, scanArchive } from '../server/knowledge/archive';
import { readArchiveEntryParts, readArchiveEntries } from '../server/knowledge/archive-index.mjs';
import { hashArchiveParts, hashKnowledgeSnapshotInput } from '../server/knowledge/snapshot-sha';
import { hasIndexedReference, referenceVerification } from '../server/knowledge/evidence';

function fixture(t: { after: (fn: () => void) => void }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agridx-archive-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const index = path.join(root, '农用拖拉机知识库');
  fs.mkdirSync(index);
  const document = path.join(root, 'fixture.md');
  fs.writeFileSync(document, '## TEST-001｜测试章节\n测试数据，不用于维修。\n');
  const source = { source_id: 'SRC-TEST-001', path: 'fixture.pdf', url: 'https://example.invalid/fixture', version: '测试版', scope_boundary: '仅测试' };
  const entry = { entry_id: 'TEST-001', source_id: source.source_id, brand: '测试品牌', model: 'TESTMODEL', title: '测试章节', knowledge_path: document, locator: '测试页1', status: '已核验', entry_type: '维护/故障知识' };
  const write = (sources = [source], entries = [entry]) => {
    fs.writeFileSync(path.join(index, 'sources.json'), JSON.stringify(sources));
    fs.writeFileSync(path.join(index, 'entries.jsonl'), entries.map(x => JSON.stringify(x)).join('\n'));
  };
  write();
  return { root, source, entry, document, write };
}

test('逐条导出和独立加载保持相同顺序及证据，尾部错误不能发布为有效快照', t => {
  const f = fixture(t);
  const dir = path.join(f.root, '农用拖拉机知识库', 'entries.d');
  fs.mkdirSync(dir);
  const second = { ...f.entry, entry_id: 'TEST-002', title: '第二章', locator: '测试页2' };
  fs.appendFileSync(f.document, '## TEST-002｜第二章\r\n已校验正文。\r\n');
  fs.writeFileSync(path.join(dir, 'part-000001.jsonl'), JSON.stringify(second) + '\r\n');
  const archive = loadArchive(f.root, { configureModels: false });
  const rows: typeof archive.chunks = [];
  const { fileCount, sources } = scanArchive(chunk => rows.push(chunk), f.root);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows, archive.chunks);
  assert.deepEqual(sources, archive.sources);
  assert.equal(fileCount, archive.fileCount);
  fs.appendFileSync(path.join(dir, 'part-000001.jsonl'), JSON.stringify(f.entry));
  assert.throws(() => scanArchive(() => {}, f.root), /知识条目编号重复/);
  assert.throws(() => loadArchive(f.root), /知识条目编号重复/);
});

test('archive binds provenance only after a source and exact entry section exist', t => {
  const f = fixture(t);
  const { chunks } = loadArchive(f.root);
  assert.equal(chunks.length, 1);
  assert.equal(hasIndexedReference(chunks[0]), true);
  assert.deepEqual(chunks[0].indexedReference, { entryId: f.entry.entry_id, sourceId: f.source.source_id });
  assert.equal(hasIndexedReference({ ...chunks[0], sourceId: 'SRC-TEST-999' }), false);
});

test('archive rejects duplicate, malformed and unknown source identifiers', t => {
  const f = fixture(t);
  f.write([f.source, f.source]);
  assert.throws(() => loadArchive(f.root), /来源编号重复/);
  for (const source_id of ['SRC-TEST-001 ', 'SRC/TEST', 'src-test', 'SRC_001']) {
    f.write([{ ...f.source, source_id }]);
    assert.throws(() => loadArchive(f.root), /来源编号无效/);
  }
  f.write([f.source], [{ ...f.entry, source_id: 'SRC-MISSING' }]);
  assert.throws(() => loadArchive(f.root), /来源不存在/);
});

test('archive rejects duplicate or malformed entry IDs and missing sections', t => {
  const f = fixture(t);
  f.write([f.source], [f.entry, f.entry]);
  assert.throws(() => loadArchive(f.root), /条目编号重复/);
  f.write([f.source], [{ ...f.entry, entry_id: 'TEST-001 ' }]);
  assert.throws(() => loadArchive(f.root), /条目编号无效/);
  f.write();
  fs.writeFileSync(f.document, '## TEST-0010｜其他章节\n不是匹配条目。\n');
  assert.throws(() => loadArchive(f.root), /知识章节缺失/);
});

test('reference review statuses preserve uncertainty and do not imply vehicle validation', () => {
  assert.equal(referenceVerification('已核验；未厂家复核/实车验证'), 'verified');
  assert.equal(referenceVerification('未核验；已核验'), 'unverified');
  assert.equal(referenceVerification('已核验；待核实'), 'pending');
  assert.equal(referenceVerification('沿用既有原文核对条目'), 'unspecified');
  assert.equal(referenceVerification(), 'unspecified');
});

test('a paginated manual can corroborate one same-model web article with both original hashes and each reviewed page', t => {
  const f = fixture(t);
  const url = 'https://example.invalid/tractor.pdf';
  const models = ['TESTMODEL'];
  const html = { ...f.source, brand: f.entry.brand, models, html_sha256: 'a'.repeat(64) };
  const pdf = { ...f.source, source_id: 'SRC-TEST-PDF', brand: f.entry.brand, models,
    url, manual_sha256: 'b'.repeat(64), manual_pdf_pages: 3, verified_pdf_pages: { 2: '摘要一', 3: '摘要二' } };
  const locator = 'PDF物理第2、3页，印刷第1、2页';
  const view = { source_id: pdf.source_id, models, locator, scope_boundary: '仅测试', summary: '纸本选页。', corroborates_web_source: true };
  const entry = { ...f.entry, models, edition_evidence: [view] };
  const document = fs.readFileSync(f.document, 'utf8') + `- 分册依据：${pdf.source_id}｜${locator}｜[一](${url}#page=2) [二](${url}#page=3)\n`;
  fs.writeFileSync(f.document, document);
  f.write([html, pdf], [entry]);
  const archive = () => loadArchive(f.root, { configureModels: false });
  const { chunks } = archive();
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].sourceId, html.source_id);
  assert.equal(chunks[0].editionEvidence?.[0].sourceId, pdf.source_id);
  assert.equal(chunks[0].editionEvidence?.[0].corroboratesWebSource, true);
  const missingHash = { ...html, html_sha256: '' };
  const broaderWebSource = { ...html, models: [...models, 'OTHERMODEL'] };
  const anotherManual = { ...html, url: 'https://example.invalid/another.pdf' };
  for (const unsupported of [missingHash, broaderWebSource, anotherManual]) {
    f.write([unsupported, pdf], [entry]);
    assert.throws(archive, /厂家网页补充纸本证据/);
  }
  f.write([html, pdf], [entry]);
  fs.writeFileSync(f.document, document.replace(` [二](${url}#page=3)`, ''));
  assert.throws(archive, /分册章节链接/);
});

test('a shared electronic-manual fact requires a registered chapter and exact source link for each edition', t => {
  const f = fixture(t);
  const locator = '电子手册60E节 提升速率';
  const firstUrl = 'https://example.invalid/om/first';
  const secondUrl = 'https://example.invalid/om/second';
  const firstChapter = firstUrl + '/hitch';
  const secondChapter = secondUrl + '/raise';
  const first = { ...f.source, brand: f.entry.brand, url: firstUrl, models: ['MODEL1'],
    verified_html_chapters: { [locator]: { url: firstChapter, sha256: 'a'.repeat(64) } } };
  const second = { ...first, source_id: 'SRC-TEST-002', url: secondUrl, models: ['MODEL2'],
    verified_html_chapters: { [locator]: { url: secondChapter, sha256: 'b'.repeat(64) } } };
  const view = { source_id: second.source_id, models: second.models, locator, scope_boundary: '仅测试', summary: '电子原册。' };
  const entry = { ...f.entry, model: 'MODEL1', models: first.models, locator, edition_evidence: [view] };
  const document = fs.readFileSync(f.document, 'utf8') + `- 原厂章节：[一](${firstChapter})\n- 分册依据：${second.source_id}｜${locator}｜[二](${secondChapter})\n`;
  const load = () => loadArchive(f.root, { configureModels: false }).chunks;
  f.write([first, second], [entry]);
  fs.writeFileSync(f.document, document);
  const [chunk] = load();
  assert.equal(chunk.editionEvidence?.[0].sourceId, second.source_id);
  assert.equal(referenceVerification(chunk.editionEvidence?.[0].status), 'verified');

  fs.writeFileSync(f.document, document.replace(secondChapter, secondUrl + '/another-chapter'));
  assert.throws(load, /电子手册章节或原文链接未登记/);
  fs.writeFileSync(f.document, document.replace(firstChapter, firstUrl + '/another-chapter'));
  assert.throws(load, /电子手册章节或原文链接未登记/);

  fs.writeFileSync(f.document, document);
  f.write([first, { ...second, verified_html_chapters: { [locator]: { url: firstChapter, sha256: 'b'.repeat(64) } } }], [entry]);
  assert.throws(load, /电子手册章节登记无效/);
});

test('多分片逐份解析和增量哈希保留原有换行、顺序及跨分片查重', t => {
  const f = fixture(t);
  const index = path.join(f.root, '农用拖拉机知识库');
  const dir = path.join(index, 'entries.d');
  fs.mkdirSync(dir);
  const extra = { ...f.entry, entry_id: 'TEST-002', title: '校对页码' };
  fs.appendFileSync(f.document, '## TEST-002｜校对页码\r\n测试用。\r\n');
  fs.writeFileSync(path.join(dir, 'part-000003.jsonl'), JSON.stringify(extra) + '\r\n');
  fs.writeFileSync(path.join(dir, 'part-000002.jsonl'), '');
  const parts = readArchiveEntryParts(index);
  assert.deepEqual(parts, [JSON.stringify(f.entry) + '\n', '', JSON.stringify(extra) + '\r\n']);
  assert.equal(hashArchiveParts(parts), hashKnowledgeSnapshotInput(readArchiveEntries(index)));
  const archive = loadArchive(f.root, { configureModels: false });
  assert.deepEqual(archive.chunks.map(e => e.entryId), ['TEST-001', 'TEST-002']);
  // Delayed text must refer to the bytes validated above, including an
  // empty shard, the inserted LF and the original CRLF. Never reopen it.
  const before = readArchiveEntries(index);
  const first = path.join(index, 'entries.jsonl');
  const original = fs.readFileSync(first);
  try {
    fs.writeFileSync(first, '{}\n');
    const inFlight = archive.iterateEntryParts();
    assert.equal(inFlight.next().value, parts[0]);
    assert.deepEqual(archive.entryParts, parts);
    assert.deepEqual(Array.from(inFlight), parts.slice(1));
    assert.deepEqual(Array.from(archive.iterateEntryParts()), parts);
    assert.equal(hashArchiveParts(Array.from(archive.iterateEntryParts(), part => part.replace(/\r\n/g, '\n'))),
      hashKnowledgeSnapshotInput(before.replace(/\r\n/g, '\n')));
    assert.strictEqual(archive.entryParts, archive.entryParts);
    assert.equal(archive.indexTexts['entries.jsonl'], before);
  } finally {
    fs.writeFileSync(first, original);
  }
  assert.equal(archive.indexTexts['entries.jsonl'], readArchiveEntries(index));
  fs.writeFileSync(path.join(dir, 'part-000004.jsonl'), JSON.stringify(f.entry));
  assert.throws(() => loadArchive(f.root, { configureModels: false }), /编号重复/);
});

test('same PDF reading reuses only the verified lookup, never its scope, page or issue', t => {
  const f = fixture(t);
  const first = { ...f.source, brand: f.entry.brand, models: ['TESTMODEL', 'SECOND'], manual_pdf_pages: 7,
    version: 'OMAL123456 10JUL2026 英文欧洲版', required_manual_issue: '10JUL2026', verified_pdf_pages: { 1: '核对主册' } };
  const second = { ...first, source_id: 'SRC-TEST-002', version: 'OMAL123457 08JUN2025 英文北美版',
    required_manual_issue: '08JUN2025', models: ['TESTMODEL', 'OTHER'], verified_pdf_pages: { 5: '核对分册' } };
  const locator = 'PDF物理第5页，印刷第50D-3页';
  const view = { source_id: second.source_id, required_manual_number: 'OMAL123457', models: ['TESTMODEL'],
    locator, scope_boundary: '仅分册配置', summary: '测试 A1 挡，SRI 725 mm，1.5 km/h。' };
  const entry = { ...f.entry, models: first.models, entry_type: '机型资料', required_manual_number: 'OMAL123456',
    scope_boundary: '仅主册配置', locator: 'PDF物理第1页，印刷第50D-1页', edition_evidence: [view] };
  const lookup = '- 图表查值：配置测试＋胎径725｜' + view.summary;
  const marker = '- 分册依据：' + view.source_id + '｜' + locator + '｜同表同值';
  const doc = fs.readFileSync(f.document, 'utf8') + lookup + '\n' + marker + '\n';
  const load = () => loadArchive(f.root, { configureModels: false }).chunks[0];
  f.write([first, second], [entry]);
  fs.writeFileSync(f.document, doc);
  const primary = load();
  const other = primary.editionEvidence?.[0];
  assert.ok(other);
  assert.ok(other.text.includes(lookup) && other.text.includes(locator) && !other.text.includes('仅主册配置'));
  assert.ok(primary.text.includes(lookup) && !primary.text.includes(locator));
  assert.equal(other.requiredManualIssue, second.required_manual_issue);
  assert.equal(other.requiredManualNumber, view.required_manual_number);
  assert.deepEqual(other.models, ['TESTMODEL']);
  // One chart can require a revision without changing the conditions
  // for older entries that cite a different part of the same manual.
  const editionBook = { ...second, required_manual_issue: undefined };
  const byIssue = (issue: string) => ({ ...entry, edition_evidence: [{ ...view, required_manual_issue: issue }] });
  f.write([first, editionBook], [byIssue('08JUN2025')]);
  assert.equal(load().editionEvidence?.[0].requiredManualIssue, '08JUN2025');
  assert.equal(load().requiredManualIssue, '10JUL2026');
  for (const issue of ['10JUL2026', '08JUN202', '31JUN2025', '']) {
    f.write([first, editionBook], [byIssue(issue)]);
    assert.throws(load, /条目指定版次与来源不符/);
  }
  f.write([first, { ...second, version: second.version + ' 09JUN2025' }], [byIssue('09JUN2025')]);
  assert.throws(load, /条目指定版次与来源不符/);
  f.write([first, second], [entry]);
  for (const broken of [doc.replace(lookup, ''), doc + lookup, doc.replace('1.5 km/h', '1.6 km/h'),
    doc.replace('同表同值', '同表同值｜附加条件'), doc + '- 分册图表查值：' + second.source_id + '｜额外主题｜' + view.summary]) {
    fs.writeFileSync(f.document, broken);
    assert.throws(load, /同表同值/);
  }
  fs.writeFileSync(f.document, doc);
  f.write([first, second], [{ ...entry, edition_evidence: [{ ...view, models: ['OTHER'] }] }]);
  assert.throws(load, /同表同值/);
  f.write([first, second], [{ ...entry, edition_evidence: [{ ...view, summary: view.summary + '多出限制' }] }]);
  assert.throws(load, /同表同值/);
});

test('轮辋表对主册和分册逐机型校验页码、覆盖、脚注及同表同值条件', t => {
  const f = fixture(t);
  const id = 'KB-JD-6M-OMAL213126-L5-RIM-P195-001';
  const models = ['6105M', '6115M'];
  const first = { ...f.source, brand: f.entry.brand, models, manual_pdf_pages: 3,
    version: 'OMAL213126 L5 英文欧洲版', required_manual_issue: 'L5', verified_pdf_pages: { 1: '印刷第 65-1 页。' } };
  const second = { ...first, source_id: 'SRC-TEST-002', version: 'OMAL213150 L4 英文欧洲版',
    required_manual_issue: 'L4', verified_pdf_pages: { 2: '印刷第 66-7 页。', 3: '印刷第 66-8 页。', 4: '印刷第 66-9 页。' } };
  const locator = 'PDF物理第1页，印刷第65-1页（6105M、6115M）';
  const a = 'PDF物理第2页，印刷第66-7页（6105M）';
  const b = 'PDF物理第3页，印刷第66-8页（6115M）';
  const note = a.replace('6105M', '6115M');
  const load = (extra: string, main = locator) => {
    const view = { source_id: second.source_id, required_manual_number: 'OMAL213150', models,
      locator: extra, scope_boundary: '分册轮辋配置', summary: '仅用于索引测试。' };
    const entry = { ...f.entry, entry_id: id, models, entry_type: '机型资料', required_manual_number: 'OMAL213126',
      scope_boundary: '主册轮辋配置', locator: main, edition_evidence: [view] };
    f.write([first, second], [entry]);
    fs.writeFileSync(f.document, '## ' + id + '｜' + entry.title + '\n- 图表查值：轮辋表型rrn8＋轮辋胎号300/95r46＋轮辋栏1｜' +
      view.summary + '\n- 分册依据：' + view.source_id + '｜' + extra + '｜同表同值\n');
    return loadArchive(f.root, { configureModels: false }).chunks[0];
  };
  const valid = [a, b, note].join('；');
  assert.equal(load(valid).editionEvidence?.[0].locator, valid);
  for (const altered of [a, b, a + '；' + a + '；' + b, valid.replace('6105M', '6125M'),
    valid.replace('66-7', '66-8'), valid.replace('第2页', '第1页'), valid.replace('第2页', '第4页').replace('66-7', '66-9'),
    valid.replace('6105M', '6105M、6105M'), valid.replace('（6105M）', ''), valid + '；']) {
    assert.throws(() => load(altered), /轮辋表须逐机型/, altered);
  }
  assert.throws(() => load(valid, locator.replace('65-1', '65-2')), /轮辋表须逐机型/);
});

test('条目可收窄整机序列号，不得越过来源起止号、改变系列或影响同册其余条目', t => {
  const f = fixture(t);
  const source = { ...f.source, models: [f.entry.model], minimum_machine_serial: '100001', maximum_machine_serial: '108001' };
  const load = () => loadArchive(f.root, { configureModels: false }).chunks;
  fs.appendFileSync(f.document, '## TEST-002｜其他条目\n同一来源。\n');
  const limited = { ...f.entry, maximum_machine_serial: '108000' };
  f.write([source], [limited, { ...f.entry, entry_id: 'TEST-002' }]);
  assert.deepEqual(load().map(r => [r.minimumMachineSerial, r.maximumMachineSerial]),
    [['100001', '108000'], ['100001', '108001']]);
  f.write([{ ...source, maximum_machine_serial: undefined }], [limited]);
  assert.equal(load()[0].maximumMachineSerial, '108000');
  for (const bad of ['108002', '100000', 'A108000', '10800', 108000, null]) {
    f.write([source], [{ ...limited, maximum_machine_serial: bad }]);
    assert.throws(load, /条目终止整机序列号/);
  }
  f.write([f.source], [limited]);
  assert.throws(load, /条目终止整机序列号/);
});

test('同主表检索键只复用已核对的条件，分册单独提供查值、限载、市场和页码', t => {
  const f = fixture(t);
  const first = { ...f.source, brand: f.entry.brand, models: ['TESTMODEL', 'SMALLER'], manual_pdf_pages: 7,
    version: 'OMRE579770 J5', required_manual_issue: 'J5', verified_pdf_pages: { 1: '核对主册' } };
  const second = { ...first, source_id: 'SRC-TEST-002', version: 'OMRE579745 J5',
    models: ['TESTMODEL', 'OTHER'], verified_pdf_pages: { 5: '核对分册' } };
  const locator = 'PDF物理第5页，印刷第81-2页';
  const view = { source_id: second.source_id, required_manual_number: 'OMRE579745', models: ['TESTMODEL'],
    required_market: 'EU', locator, scope_boundary: '仅分册限载', summary: '试验读数 100 kPa。禁止配前装载机。' };
  const entry = { ...f.entry, models: first.models, entry_type: '操作/维护知识', required_manual_number: 'OMRE579770',
    required_market: 'EXPORT', scope_boundary: '仅主册配置', locator: 'PDF物理第1页，印刷第81-1页', edition_evidence: [view] };
  const terms = '胎压规格前测试单胎＋胎压轴荷2041,2268,2495';
  const lookup = '- 图表查值：' + terms + '｜主册试验读数 100 kPa。';
  const supplement = '- 分册图表查值：' + second.source_id + '｜同主表检索键#' + hashKnowledgeSnapshotInput(terms) + '｜' + view.summary;
  const doc = fs.readFileSync(f.document, 'utf8') + [lookup, supplement, '- 分册依据：' + second.source_id + '｜' + locator, ''].join('\n');
  const load = () => loadArchive(f.root, { configureModels: false }).chunks[0];
  f.write([first, second], [entry]);
  fs.writeFileSync(f.document, doc);
  const primary = load();
  const other = primary.editionEvidence?.[0];
  assert.ok(other);
  assert.deepEqual(other.models, ['TESTMODEL']);
  assert.equal(other.requiredMarket, 'EU');
  assert.equal(other.locator, locator);
  assert.ok(other.text.includes('- 图表查值：' + terms + '｜' + view.summary));
  assert.ok(!other.text.includes('主册') && !primary.text.includes('装载机'));
  for (const broken of [doc.replace('2268', '2269'), doc.replace(lookup, ''), doc + lookup,
    doc.replace('同主表检索键#', '同主表检索键#1'), doc.replace('分册图表查值', '分册图表边界')]) {
    fs.writeFileSync(f.document, broken);
    assert.throws(load, /分册检索键/);
  }
  fs.writeFileSync(f.document, doc.replace('禁止配前装载机', '允许配前装载机'));
  assert.throws(load, /分册图表答复/);
  fs.writeFileSync(f.document, doc);
  f.write([first, second], [{ ...entry, edition_evidence: [{ ...view, models: ['OTHER'] }] }]);
  assert.throws(load, /分册检索键/);
});
