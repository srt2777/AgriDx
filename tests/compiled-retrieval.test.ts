import { packServiceEntries, readServiceEntries } from '../shared/retrieval-service';
import { indexLibraryEntries } from '../shared/library-entry-index';
import { manualDirectory, readManualEntry } from '../shared/retrieval-manual';
import assert from 'node:assert/strict';
import { packFaultTables, readFaultTables, seriesFaultTable } from '../shared/retrieval-symptoms';
import { canIdentifyTurn, packIntake, packPositionComponents, readIntake, readSearchIndex } from '../shared/retrieval-intake';
import { exportRetrievalManifest, readRetrievalDirectory, readRetrievalIndex, readRetrievalManifest } from '../shared/retrieval-manifest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { exportCompiledRetrieval } from '../scripts/lib/export-compiled-retrieval';
import test from 'node:test';
import { buildVectorIndex, compileVectorStatistics, rankVectorCandidates } from '../server/knowledge/vectorRecall';
import { collectIndexedModels } from '../server/knowledge/scope';
import { prepareChunk } from '../server/knowledge/retriever';
import { isControllerCell } from '../server/knowledge/fault-codes';
import { compiledReader, directEntryParts, controllerParts, controllerRowKey, figureBucket, figureParts, packView, relevantParts, tableParts, tableRowKey, unpackView, vectorDictionary, type CompiledRetrieval, type PackedFact, type RetrievalProfile } from '../shared/compiled-retrieval';
import type { KnowledgeViewManifest } from '../shared/knowledge-view';
import type { KnowledgeChunk } from '../server/knowledge/types';

const revision = { kbVersion: '2026.12.1', snapshotSha256: '1'.repeat(64), archivedEntries: 1, learningEntries: 1 };
const view: KnowledgeViewManifest = { ...revision, schema: 1, builtAt: '2026-12-19T00:00:00.000Z', chunks: 3,
  points: '2'.repeat(64), catalog: '3'.repeat(64) };
const fact: KnowledgeChunk = { heading: 'KB-A｜故障现象', source: 'a.md', text: '- 检索主题：前轮、前胎＋气压、胎压\n- 检索对象：胎压＋轮胎、前轮\n- 故障现象：转向过重。\n- 可能原因：胎压过低。',
  entryId: 'KB-A', sourceId: 'SRC-A', locator: '第 7 页', pages: { pdf: '7' }, models: ['A'], brand: '甲',
  requiredMarket: 'EXPORT', minimumMachineSerial: '080001', entryType: '维护/故障知识', roles: ['symptom', 'cause'] };
const alternate: KnowledgeChunk = { ...fact, sourceId: 'SRC-B', text: '另一印次', locator: '第 9 页', pages: { pdf: '9' },
  models: ['B'], requiredMarket: 'EU' };
const learning: KnowledgeChunk = { source: 'learn.md', heading: '术语', text: '通识解释', entryId: 'TK-1234',
  diagnosticEvidence: false, entryType: '通识学习', learningKind: 'terminology' };
const hint: KnowledgeChunk = { source: 'collect.md', heading: '采集提示', text: '询问品牌。' };
const roundTrip = <T>(data: T): T => JSON.parse(JSON.stringify(data));

function fixture() {
  const profiles: RetrievalProfile[] = [], ids = new Map<string, number>();
  const pack = (chunk: KnowledgeChunk) => packView(prepareChunk(chunk), profiles, ids);
  const first = [pack(fact), pack(alternate)], second = [pack(learning)], third = [pack(hint)];
  const files = new Map<string, PackedFact[]>([['first', [first, second]], ['last', [third]]]);
  const data: CompiledRetrieval = { ...revision, schema: 1, count: 3, perPart: 2, ordinals: [0, 1, 2], profiles, parts: [...files.keys()], sources: [],
    vocabulary: collectIndexedModels([fact, alternate]), locationsById: [0, -1, -1],
    ranges: [{ profiles: [0, 1, 2], global: true, archived: 1, learning: 1, brands: ['甲'], models: ['a', 'b'] },
      { profiles: [3], global: true, archived: 0, learning: 0, brands: [], models: [] }],
    vectors: compileVectorStatistics([first[0][2].heading, second[0][2].haystack, third[0][2].haystack]),
    retrievalOrganization: { entryComponents: { 'KB-A': ['front'] }, symptoms: [] }, manualSourceIds: ['SRC-A', 'SRC-B'], fileCount: 4,
    causal: { kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256, edges: [], degraded: [], limitations: [] } };
  return { data: roundTrip(data), files, read: async (key: string) => roundTrip(files.get(key)!) };
}

test('编译后的检索行保留正文、术语界限、机型、分册、定位和全套评分字段', async () => {
  const { data, read } = fixture();
  const loaded = await compiledReader(data, view)(read);
  assert.deepEqual(roundTrip(loaded.prepared), roundTrip([[prepareChunk(fact), prepareChunk(alternate)], prepareChunk(learning), prepareChunk(hint)]));
  assert.deepEqual(loaded.chunks.map(row => row.entryId), ['KB-A', 'TK-1234', undefined]);
  const input = prepareChunk(fact);
  assert.equal(input.manualTopic, '前轮、前胎＋气压、胎压');
  const profiles: RetrievalProfile[] = [];
  const packed = packView(input, profiles, new Map());
  assert.equal(unpackView(roundTrip(packed), profiles).manualTopic, input.manualTopic);
  assert.equal(loaded.chunks[1].diagnosticEvidence, false);
  assert.equal(loaded.chunks[1].learningKind, 'terminology');
  assert.deepEqual(loaded.retrievalOrganization, data.retrievalOrganization);
});

test('相同范围可复用检索元数据，独立编号、原文、页码和来源限制仍各自保留', () => {
  const profiles: RetrievalProfile[] = [], ids = new Map<string, number>();
  const other = { ...fact, entryId: 'KB-C', locator: '第 8 页', pages: { pdf: '8' }, text: fact.text + '另行核对。' };
  for (const chunk of [fact, other, alternate]) {
    const indexed = prepareChunk(chunk);
    const packed = packView(indexed, profiles, ids);
    assert.deepEqual(roundTrip(unpackView(roundTrip(packed), roundTrip(profiles))), roundTrip(indexed));
  }
  assert.equal(profiles.length, 2);
});

test('选中分片才载入逐条适用条件，旧格式和英文出口版故障码预筛选保持一致', () => {
  const profiles: RetrievalProfile[] = [], ids = new Map<string, number>();
  for (const scopeBoundary of ['仅适用于前轴', '仅适用于后轴', '', undefined]) {
    const indexed = prepareChunk({ ...fact, scopeBoundary });
    const packed = packView(indexed, profiles, ids);
    assert.equal(packed[1].scopeBoundary, scopeBoundary);
    assert.deepEqual(roundTrip(unpackView(roundTrip(packed), profiles)), roundTrip(indexed));
  }
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0][0].scopeBoundary, undefined);
  const old = packView(prepareChunk(fact), profiles, ids);
  const legacy: RetrievalProfile[] = [[{ ...profiles[0][0], scopeBoundary: '旧版适用条件' }, profiles[0][1]]];
  assert.equal(unpackView(old, legacy).chunk.scopeBoundary, '旧版适用条件');
  assert.throws(() => unpackView([0, { ...old[1], scopeBoundary: '冲突' }, old[2]], legacy), /boundary/);

  const code = prepareChunk({ ...fact, scopeBoundary: '英文出口版', spnFmiTable: true });
  const packed = packView(code, profiles, ids);
  assert.equal(profiles[packed[0]][0].scopeBoundary, '英文出口版');
  assert.equal(packed[1].scopeBoundary, undefined);
  assert.deepEqual(roundTrip(unpackView(roundTrip(packed), profiles)), roundTrip(code));
  assert.throws(() => unpackView([packed[0], { ...packed[1], scopeBoundary: '' }, packed[2]], profiles), /boundary/);
});

test('同数异版、分片缺损、混入其他编号、错误的诊断标记均不能作为完整检索索引', async () => {
  const { data, files, read } = fixture();
  for (const bad of [{ ...data, vectors: { hashes: [], frequencies: [], norms: [] } }, { ...data, snapshotSha256: '4'.repeat(64) }, { ...data, parts: ['first'] },
    { ...data, causal: { ...data.causal, kbVersion: '2026.12.8' } }, { ...data, count: 2 }, { ...data, profiles: [] }]) {
    await assert.rejects(async () => compiledReader(bad, view)(read));
  }
  await assert.rejects(compiledReader(data, view)(async key => key === 'last' ? [] : read(key)));
  const first = files.get('first')!;
  first[0][1][1].entryId = 'KB-MIX';
  await assert.rejects(compiledReader(data, view)(read), /Unrelated/);
  first[0][1][1].entryId = 'KB-A';
  delete data.profiles[first[1][0][0]][0].diagnosticEvidence;
  await assert.rejects(compiledReader(data, view)(read), /counts/);
});

test('按候选正文扫描的余弦分与完整倒排表逐位一致，保留标题、原始顺序和分数精度', async () => {
  const { data, read } = fixture();
  const loaded = await compiledReader(data, view)(read);
  assert.equal(loaded.vectorScan!.textAt(0), prepareChunk(fact).heading);
  assert.equal(loaded.vectorScan!.textAt(2), prepareChunk(hint).haystack);
  const texts = ['胎压 胎压 380/85R34', '胎压 7210R 380/85R34', '低胎压 7210R 的转向问题',
    '转向问题 转向问题', '轴荷胎压', '', '转向问题', '55 kPa '.repeat(66000)];
  const reference = buildVectorIndex(texts);
  const statistics = roundTrip(compileVectorStatistics(texts));
  const scan = { documentFrequency: vectorDictionary(statistics), norms: statistics.norms, documents: texts.length, textAt: (index: number) => texts[index] };
  for (const query of ['转向问题 胎压 7210r', '380/85R34', '轴荷', '', '转向转向', '55 kPa']) {
    for (const eligible of [[], [-1, 1, 0, 7, 10], [3, 6, 5, 2, 3], [...texts.keys()]]) {
      for (const threshold of [0, 0.12, 0.9]) {
        assert.deepEqual(rankVectorCandidates(scan, query, eligible, 8, threshold),
          rankVectorCandidates(reference, query, eligible, 8, threshold));
      }
    }
  }
});

test('单条手册查询不取向量和全库编号，保留同条各版的全部字段，拒绝错位的分片和过期目录', async () => {
  const { data, files } = fixture();
  const assets = new Map<string, string>();
  const emit = (value: unknown) => {
    const raw = JSON.stringify(value), sha = createHash('sha256').update(raw).digest('hex');
    assets.set(sha, raw);
    return sha;
  };
  const seen: string[] = [];
  const read = async (key: string) => {
    seen.push(key);
    return JSON.parse(assets.get(key)!);
  };
  data.parts = data.parts.map(name => emit(files.get(name)));
  let profiles = '';
  const retrieval = exportRetrievalManifest(data, emit, hash => { profiles = hash; });
  const ids = ['TK-1234', 'KB-A'];
  const library = { catalog: view.catalog, ids, entryRanges: indexLibraryEntries(ids, emit) };
  const filesById = new Map(ids.map(id => [id, 0]));
  const output = manualDirectory({ ...data, retrieval }, library, filesById, { ...data, profiles });
  const directory = emit(output);
  const load = (id: string, key = directory) => readManualEntry(id, view, retrieval, key, read, read);
  assert.deepEqual(roundTrip(await load('KB-A')), roundTrip([prepareChunk(fact).chunk, prepareChunk(alternate).chunk]));
  assert.deepEqual(seen, [directory, library.entryRanges[0].digest, data.parts[0], profiles]);
  seen.length = 0;
  assert.deepEqual(await load('KB-UNKNOWN'), []);
  assert.ok(!seen.includes(profiles) && !seen.some(key => data.parts.includes(key)));
  assert.throws(() => manualDirectory({ ...data, retrieval }, library, new Map(), { ...data, profiles }));
  for (const changed of [{ retrieval: '0'.repeat(64) }, { catalog: '0'.repeat(64) }, { snapshotSha256: '0'.repeat(64) },
    { count: data.count - 1 }, { entryRanges: [] }, { byPosition: [0, 1] }, { byPosition: [0, -1] }]) {
    await assert.rejects(load('KB-A', emit({ ...output, ...changed })));
  }
  const first = files.get('first')!;
  for (const changed of [[first[0]], [first[0], first[0]], [[first[0][0], first[1][0]], first[1]]]) {
    const key = emit({ ...output, parts: [emit(changed), data.parts[1]] });
    await assert.rejects(load('KB-A', key));
  }
});

test('目录按编号直读只加载唯一分片，不附带可匹配本机的其他分片或全局分片', () => {
  const { data } = fixture();
  assert.deepEqual(directEntryParts(data, 'KB-A'), [0]);
  assert.deepEqual(directEntryParts(data, 'SRC-A'), []);
  assert.deepEqual(directEntryParts(data, 'KB-UNKNOWN'), []);
  data.locationsById[0] = data.parts.length;
  assert.deepEqual(directEntryParts(data, 'KB-A'), []);
});

test('按原文机型、其他分册或精确编号加载分片，缺少机型时保留完整检索范围', () => {
  const { data } = fixture();
  data.ranges[0].global = false;
  assert.deepEqual(relevantParts(data, { models: ['a'] }, new Set()), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: ['b'] }, new Set()), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: [], brand: '甲' }, new Set()), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: ['c'] }, new Set()), [1]);
  assert.deepEqual(relevantParts(data, { models: ['c'] }, new Set(['KB-A'])), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: [] }, new Set()), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: [] }, new Set(), c => c.requiredMarket === 'EU'), [0, 1]);
  assert.deepEqual(relevantParts(data, { models: [] }, new Set(), () => false), [1]);
  assert.deepEqual(relevantParts(data, { models: [] }, new Set(['KB-A']), () => false), [0, 1]);
});

test('切换查询保留全库词频、文档归一化长度和原件次序，按需重用，失败不覆盖上一轮', async () => {
  const { data, read } = fixture();
  const called: string[] = [];
  const trace = (key: string) => { called.push(key); return read(key); };
  const activate = compiledReader(data, view);
  const one = await activate(trace, [1]);
  assert.equal(one.vectorScan?.documents, 3);
  assert.deepEqual(one.vectorScan?.norms, data.vectors.norms.slice(2));
  assert.equal(one.chunks[0].text, hint.text);
  await assert.rejects(activate(async () => { throw new Error('Missing part'); }, [0, 1]));
  assert.equal(await activate(trace, [1]), one);
  const all = await activate(trace, [0, 1]);
  assert.equal(all.chunks[2], one.chunks[0]);
  assert.deepEqual(called, ['last', 'first']);
  await assert.rejects(activate(trace, [1, 0]));
  await assert.rejects(activate(trace, [0, 0]));
  await assert.rejects(activate(trace, [0, 4]));
});

test('单独查两个小分片时按原件位置恢复分册、组件和向量，末片可以不满', async () => {
  const { data, files } = fixture();
  const count = 201;
  const first = files.get('first')!, last = files.get('last')!;
  // Fill unused partitions with non-archival hints. The fetched rows
  // occupy physical slots 0, 1 and 200, in a different original order.
  data.count = count;
  data.ordinals = Array.from({ length: count }, (_, i) => count - i - 1);
  data.vectors.norms = Array.from({ length: count }, (_, i) => i + 1);
  data.ranges = Array.from({ length: 101 }, (_, i) => data.ranges[i ? 1 : 0]);
  data.parts = data.ranges.map((_, i) => 'part' + i);
  const byPosition = new Array<number>(count).fill(-1);
  byPosition[200] = 0;
  const load = compiledReader(data, { ...view, chunks: count }, { components: [['front']], byPosition });
  const calls: string[] = [];
  const selected = await load(async key => {
    calls.push(key);
    if (key === 'part0') return first;
    if (key === 'part100') return last;
    assert.fail(key);
  }, [0, 100]);
  assert.deepEqual(calls.sort(), ['part0', 'part100']);
  assert.deepEqual(selected.chunks.map(c => c.entryId), [undefined, 'TK-1234', 'KB-A']);
  assert.deepEqual(selected.vectorScan?.norms, [1, 200, 201]);
  assert.equal(selected.vectorScan?.textAt(2), first[0][0][2].heading);
  assert.deepEqual(selected.retrievalOrganization.entryComponents, { 'KB-A': ['front'] });
  const next = await load(async () => assert.fail('retained part requested twice'), [100]);
  assert.deepEqual(next.vectorScan?.norms, [1]);
  assert.deepEqual(next.retrievalOrganization.entryComponents, {});
});

test('传输分组还原原件顺序和向量归一化长度，拒绝重复、越界和遗漏位置', async () => {
  const { data, read } = fixture();
  data.ordinals = [2, 0, 1];
  data.vectors.norms = [2, 3, 4];
  const activate = compiledReader(data, view);
  const one = await activate(read, [0]);
  assert.deepEqual(one.chunks.map(chunk => chunk.entryId), ['TK-1234', 'KB-A']);
  assert.deepEqual(one.vectorScan?.norms, [2, 4]);
  const all = await activate(read);
  assert.deepEqual(all.chunks.map(chunk => chunk.entryId), ['TK-1234', undefined, 'KB-A']);
  assert.deepEqual(all.vectorScan?.norms, [2, 3, 4]);
  for (const ordinals of [[0, 0, 2], [1, 2, 3], [1, 2], [-1, 1, 2]]) {
    assert.throws(() => compiledReader({ ...data, ordinals }, view), /order/);
  }
});

test('从同一快照生成实际压缩分片，复核摘要、机型、分册、精确编号及原始顺序', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-compiled-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { data } = fixture();
  const other = Array.from({ length: 1200 }, (_, i) => ({ ...fact, entryId: 'KB-OTHER-' + i, models: ['Z1100'] }));
  Object.assign(other[3], { requiredManualNumber: 'OMRE579770', requiredManualIssue: 'J5',
    text: '- 图表查值：夹式双胎＋钢后轮＋外轮距｜见手册' });
  Object.assign(other[4], { requiredManualNumber: 'OMRE579770', requiredManualIssue: 'I0',
    text: '- 图表查值：胎压规格＋胎压轴荷｜其他印次' });
  Object.assign(other[5], { entryId: 'KB-YTO-LF-1701-TEST', sourceId: 'SRC-YTO-LF-MANUAL', entryType: '机型资料',
    brand: '东方红', model: 'LF804S', models: ['LF804S'], text: '- 图表查值：中版查表速lf804s挡ll1｜测试表值' });
  Object.assign(other[6], {"entryId":"KB-JD-OMAR177989-OMV-AX-RF30435-2146-S1-T2-R5-C2","sourceId":"SRC-JD-OMAR177989-19-OMVIEW","entryType":"机型资料","brand":"约翰迪尔","model":"9100","models":["9100"],"requiredManualNumber":"OMAR177989","text":"- 图表查值：电子轴压omar177989列单胎710/70r38166a8荷4535｜测试表值"});
  const chunks = [other[0], { ...fact, editionEvidence: [alternate] }, ...other.slice(1), hint, learning];
  const { fileCount, manualSourceIds, retrievalOrganization, causal } = data;
  const archive = { ...revision, chunks, archivedEntries: other.length + 1, fileCount, manualSourceIds, retrievalOrganization, causal };
  const root = exportCompiledRetrieval(archive, [], dir);
  const read = async (sha: string) => {
    const bytes = readFileSync(join(dir, 'knowledge-retrieval-' + sha + '.bin'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha);
    return JSON.parse(gunzipSync(bytes).toString());
  };
  const expected = { ...view, archivedEntries: other.length + 1, chunks: chunks.length };
  const published = await readRetrievalIndex(root, expected, read);
  const location = published.locationsById[published.vocabulary.referenceIds.indexOf(other[3].entryId)];
  assert.ok(location >= 0);
  assert.deepEqual(published.tableRows?.['OMRE579770｜轮胎表｜outerTread'], [location]);
  assert.equal(published.tableRows?.['OMRE579770｜轮胎表｜pressure'], undefined);
  const lf = published.locationsById[published.vocabulary.referenceIds.indexOf(other[5].entryId)];
  assert.ok(lf >= 0);
  assert.deepEqual(published.tableRows?.['中版查表速lf804s'], [lf]);
  const online = published.locationsById[published.vocabulary.referenceIds.indexOf(other[6].entryId)];
  assert.ok(online >= 0);
  assert.deepEqual(published.tableRows?.['电子轴压omar177989列单胎710/70r38166a8'], [online]);
  const load = compiledReader(published, expected);
  const selection = relevantParts(published, { models: ['b'] }, new Set());
  assert.ok(selection.length < published.parts.length);
  const limited = await load(read, selection);
  const evidence = limited.prepared![limited.chunks.findIndex(row => row.entryId === fact.entryId)];
  assert.deepEqual(roundTrip(evidence), roundTrip([prepareChunk(fact), prepareChunk(alternate)]));
  assert.ok(limited.chunks.some(row => row.entryId === learning.entryId));
  assert.ok(limited.chunks.some(row => row.source === hint.source));
  const exact = relevantParts(published, { models: ['b'] }, new Set(['KB-OTHER-1199']));
  assert.ok((await load(read, exact)).chunks.some(row => row.entryId === 'KB-OTHER-1199'));
  const all = await load(read);
  assert.deepEqual(all.chunks.map(row => row.entryId), chunks.map(row => row.entryId));
});

function packedManifest() {
  const { data } = fixture();
  const [source, key] = data.profiles[0];
  data.profiles.push([{ ...source, scopeBoundary: '只适用于驾驶室' }, key],
    [{ ...source, scopeBoundary: '只适用于防翻架' }, key],
    [{ ...source, scopeBoundary: '', status: '待核实' }, key],
    [{ ...source, scopeBoundary: '只适用于驾驶室' }, 'other-scope']);
  const serialized = new Map<string, string>();
  const id = exportRetrievalManifest(data, value => {
    const raw = JSON.stringify(value);
    const sha = createHash('sha256').update(raw).digest('hex');
    serialized.set(sha, raw);
    return sha;
  });
  const calls: string[] = [];
  const read = async (sha: string) => {
    calls.push(sha);
    return JSON.parse(serialized.get(sha)!);
  };
  return { data, id, calls, read };
}

test('查看因果关系只读取清单，问答再载入去重后的机型、组件、向量及不同适用范围', async () => {
  const { data, id, calls, read } = packedManifest();
  const root = await readRetrievalManifest(id, view, read);
  assert.deepEqual(calls, [id]);
  assert.deepEqual(root.causal, data.causal);
  const profiles = await read(root.profiles);
  assert.equal(profiles.templates.length, data.profiles.length - 3);
  assert.deepEqual(profiles.boundaries.slice(-3), ['只适用于驾驶室', '只适用于防翻架', '']);
  assert.notEqual(profiles.rows.at(-2)[1], profiles.rows.at(-1)[1]);
  calls.length = 0;
  const restored = await readRetrievalIndex(id, view, read);
  assert.deepEqual(calls, [id, root.directory, root.vectors, root.profiles]);
  assert.deepEqual(restored, data);
  compiledReader(restored, view);
});

test('拒绝同数异版、组件错位及机型模板损坏，任一字典缺失后可重新读取', async () => {
  const { data, id, read, calls } = packedManifest();
  await assert.rejects(readRetrievalIndex(id, { ...view, snapshotSha256: 'd'.repeat(64) }, read));
  assert.deepEqual(calls, [id]);
  const root = await read(id);
  for (const broken of [root.profiles, root.directory, root.vectors]) {
    await assert.rejects(readRetrievalIndex(id, view, sha => sha === broken ? Promise.reject(Error('missing')) : read(sha)), /missing/);
  }
  for (const invalid of ['template', 'boundary', 'metadata', 'overwrite', 'row', 'component', 'directory', 'digest']) {
    await assert.rejects(readRetrievalIndex(id, view, async sha => {
      const value = await read(sha);
      if (invalid === 'digest' && sha === id) value.directory = 'bad-path';
      if (invalid === 'template' && sha === root.profiles) value.rows[0][0] = value.templates.length;
      if (invalid === 'boundary' && sha === root.profiles) value.rows[0][2] = value.boundaries.length;
      if (invalid === 'metadata' && sha === root.profiles) value.rows[0][1] = -1;
      if (invalid === 'overwrite' && sha === root.profiles) value.metadata[0].source = '错误的出处';
      if (invalid === 'row' && sha === root.profiles) value.rows[0].pop();
      if (invalid === 'directory' && sha === root.directory) value.byReference.pop();
      if (invalid === 'component' && sha === root.directory) value.byReference[0] = -2;
      return value;
    }), /Invalid/);
  }
  assert.deepEqual(await readRetrievalIndex(id, view, read), data);
});

test('初次描述先识别机型，证据目录留给具体提问；保留试验更正与驱动识别', () => {
  const { data, id } = packedManifest();
  const source = { source_id: 'SRC-DEMO', path: '', url: '', scope_boundary: '只适用于驾驶室', version: 'E4',
    verified_pdf_pages: { '7': '无需读取的正文' }, models: ['A1'], brand: '甲', model_drive_types: { A1: '4WD' as const } };
  const trial = { ...source, source_id: 'SRC-TRIAL', superseded_trial_numbers: ['E2'],
    document_type: '可靠性报告', trial_samples: { '1': 'T123456' }, verified_pdf_pages: { '1': '更正 E2 为 E4' } };
  data.sources.push(source, trial);
  const compact = roundTrip(packIntake(data, id, 'a'.repeat(64)));
  const { vocabulary, sources } = readIntake(compact, view, id);
  assert.deepEqual(vocabulary, { ...data.vocabulary, referenceIds: [] });
  assert.ok(data.vocabulary.referenceIds.length);
  assert.equal(sources.at(-2)?.verified_pdf_pages, undefined);
  assert.deepEqual(sources.at(-2)?.model_drive_types, source.model_drive_types);
  assert.deepEqual(sources.at(-1)?.verified_pdf_pages, trial.verified_pdf_pages);
  assert.throws(() => readIntake(compact, view, 'b'.repeat(64)));
  assert.throws(() => readIntake(compact, { ...view, chunks: view.chunks + 1 }, id));
  assert.throws(() => readIntake(compact, { ...view, snapshotSha256: 'b'.repeat(64) }, id));
  assert.throws(() => readIntake({ ...compact, vocabulary: data.vocabulary }, view, id));
  assert.throws(() => readIntake({ ...compact, service: 'wrong' }, view, id));
  const initial = { role: 'user' as const, content: '车后面挂犁那块不对劲' };
  const history = [initial];
  assert.ok(canIdentifyTurn({ history }));
  for (const content of ['查阅 KB-A', '查阅 ＫＢ－Ａ', '查 SRC-a', '查看 kb–x']) {
    assert.equal(canIdentifyTurn({ history: [{ ...initial, content }] }), false);
  }
  assert.ok(canIdentifyTurn({ history: [initial, initial], model: 'A1', faultCodes: ['100.02'] }));
  assert.equal(canIdentifyTurn({ history: [{ ...initial, content: '查阅 KB-A' }, initial] }), false);
  const reply = { role: 'assistant' as const, content: '见 KB-A、SRC-b。' };
  assert.ok(canIdentifyTurn({ history: [initial, reply, { ...initial, content: '农具下方有人' }] }));
  assert.equal(canIdentifyTurn({ history: [initial, reply, { ...initial, content: '查 SRC-b' }] }), false);
  assert.equal(canIdentifyTurn({ history: [reply] }), false);
});

test('故障表快速读保留原行、机型和部件，不能拼接其他版次、重复行或替代全库目录', () => {
  const { data } = fixture();
  const current = { ...fact, sourceId: seriesFaultTable.source };
  const indexed = prepareChunk(current);
  const digest = '5'.repeat(64);
  const compact = roundTrip(packFaultTables(data, digest, [indexed]));
  const rows = readFaultTables(compact, view, digest, 1);
  assert.deepEqual(rows.chunks, [roundTrip(indexed.chunk)]);
  assert.equal(rows.chunks[0].text, current.text);
  assert.equal(rows.chunks[0].diagnosticMetadata?.riskLevel, indexed.chunk.diagnosticMetadata?.riskLevel);
  assert.equal(rows.prepared?.length, 1);
  assert.deepEqual(rows.retrievalOrganization.entryComponents['KB-A'], ['front']);
  assert.equal(rows.vectorScan, undefined);
  assert.throws(() => readFaultTables(compact, view, digest, 2), /generation/);
  assert.throws(() => readFaultTables(compact, view, '6'.repeat(64), 1), /generation/);
  assert.throws(() => readFaultTables({ ...compact, snapshotSha256: '7'.repeat(64) }, view, digest, 1), /generation/);
  assert.throws(() => readFaultTables({ ...compact, rows: [indexed, indexed] }, view, digest, 2), /row/);
  assert.throws(() => readFaultTables({ ...compact, rows: [prepareChunk(fact)] }, view, digest, 1), /row/);
  const info = { ...packIntake(data, digest, '8'.repeat(64)), faultTables: { count: 1, digest: 'bad' } };
  assert.throws(() => readIntake(info, view, digest), /dictionary/);
});

test('按序位加载部件关系与完整 ID 索引一致，不携带上轮未选的条目，缺失或越界拒读', async () => {
  const { data, id, read } = packedManifest();
  const { read: part } = fixture();
  const positions = 'a'.repeat(64);
  const dictionary = packPositionComponents(data, [fact, learning, hint]);
  assert.throws(() => packPositionComponents(data, [learning, learning, hint]), /memberships/);
  const intake = readIntake(packIntake(data, id, positions), view, id);
  const { data: subset, map } = await readSearchIndex(intake, view, sha => sha === positions ? Promise.resolve(dictionary) : read(sha));
  const activate = compiledReader(subset, view, map);
  const regular = compiledReader(data, view);
  const complete = await activate(part);
  const baseline = await regular(part);
  assert.deepEqual(complete.retrievalOrganization, baseline.retrievalOrganization);
  assert.deepEqual(complete.chunks, baseline.chunks);
  assert.deepEqual((await activate(part, [1])).retrievalOrganization.entryComponents, {});
  assert.deepEqual((await activate(part, [0])).retrievalOrganization.entryComponents, { 'KB-A': ['front'] });
  for (const byPosition of [[], [5, -1, -1], [-1, -1, -2]]) {
    await assert.rejects(readSearchIndex(intake, view, sha => sha === positions
      ? Promise.resolve({ ...dictionary, byPosition }) : read(sha)), /component positions/);
  }
});

test('仅追问先读两份机型目录，需要证据才补足索引，失败可按同一快照重试', async () => {
  const { data, id, calls, read } = packedManifest();
  const root = await read(id);
  calls.length = 0;
  const directory = await readRetrievalDirectory(id, view, read);
  assert.deepEqual(calls, [id, root.directory]);
  assert.deepEqual(directory.vocabulary, data.vocabulary);
  assert.deepEqual(directory.sources, data.sources);
  await assert.rejects(directory.complete(async () => { throw Error('aborted'); }), /aborted/);
  calls.length = 0;
  const full = await directory.complete(read);
  assert.deepEqual(calls, [root.vectors, root.profiles]);
  assert.deepEqual(full, data);
  compiledReader(full, view);
  await assert.rejects(readRetrievalDirectory(id, view, async sha => {
    const asset = await read(sha);
    if (sha === root.directory) delete asset.vocabulary.models;
    return asset;
  }), /Invalid retrieval directory/);
});

test('分册只共享完全等价的适用条件，品牌、发动机和出口版条件不能串用', () => {
  const key = (fields: Partial<KnowledgeChunk>) => prepareChunk({ ...fact, ...fields }).applicabilityKey;
  assert.equal(key({}), key({ entryId: 'KB-OTHER', locator: '第 21 页', text: '同配置另一条' }));
  assert.notEqual(key({}), key({ requiresBrand: true }));
  const sri = { entryId: 'KB-JD-6M-OMAL243791-10JUL2026-SRI-P199-001' };
  assert.notEqual(key(sri), key({ ...sri, scopeBoundary: '封面列 多种发动机' }));
  assert.notEqual(key({ spnFmiTable: true }), key({ spnFmiTable: true, scopeBoundary: '英文出口版' }));
  assert.notEqual(key({ requiredManualIssue: '10JUL2026' }), key({ requiredManualIssue: '11JUL2026' }));
  assert.notEqual(key({ requiredManualNumber: 'OMAL243791' }), key({ requiredManualNumber: 'OMAL243722' }));
});

test('整桥胎压按原册规格、组别、载荷等级取齐跨片列，未命中的规格仍走常规检索', () => {
  const { data } = fixture();
  const scope = { models: ['6090mc'], manualNumbers: ['OMAL216252'] };
  const fields = new Set(['胎压规格前290/90r38单胎', '胎压组别42', '胎压等级138原表', '胎压轴荷1814']);
  const key = 'OMAL216252｜胎压规格前290/90r38单胎＋胎压组别42＋胎压等级138原表';
  assert.equal(tableParts(data, scope, new Set(), fields), undefined);
  data.tableRows = { [key]: [0, 1] };
  for (const range of data.ranges) range.models = ['6090mc'];
  assert.deepEqual(tableParts(data, scope, new Set(), fields), [0, 1]);
  for (const [from, to] of [['前', '后'], ['单', '双'], ['组别42', '组别*'], ['原表', 'a8']]) {
    const other = new Set([...fields].map(f => f.replace(from, to)));
    assert.equal(tableParts(data, scope, new Set(), other), undefined);
  }
  const wildcard = new Set([...fields].map(f => f.replace('组别42', '组别*')));
  data.tableRows[key.replace('组别42', '组别*')] = [0, 1];
  assert.deepEqual(tableParts(data, scope, new Set(), wildcard), [0, 1]);
  assert.equal(tableParts(data, scope, new Set(['KB-A']), fields), undefined);
});

test('完整表格问题按同册同行加载跨片位置，其他查询沿用机型范围', () => {
  const { data } = fixture();
  const fields = new Set(['轮辋表型rf335k8mral242194i8x1', '轮辋胎号800/70r38', '轮辋栏1']);
  const scope = { models: ['b'], manualNumbers: ['OMAL243842'] };
  const key = tableRowKey(scope.manualNumbers[0], [...fields].join('＋'));
  assert.equal(tableParts(data, scope, new Set(), fields), undefined);
  data.tableRows = { [key]: [0, 1] };
  for (const range of data.ranges) range.models = ['b'];
  assert.deepEqual(tableParts(data, scope, new Set(), fields), [0, 1]);
  data.ranges[1].models = ['a'];
  assert.deepEqual(tableParts(data, scope, new Set(), fields), [0]);
  assert.equal(tableParts(data, scope, new Set(['KB-A']), fields), undefined);
  assert.equal(tableParts(data, { ...scope, manualNumbers: ['OMAL243877'] }, new Set(), fields), undefined);
  assert.equal(tableParts(data, { ...scope, models: ['a', 'b'] }, new Set(), fields), undefined);
  assert.equal(tableParts(data, { ...scope, models: ['other'] }, new Set(), fields), undefined);
  assert.equal(tableParts(data, scope, new Set(), new Set([...fields].slice(0, 2))), undefined);
  const typo = new Set([...fields].map(term => term.replace('al242194', 'al999999')));
  assert.equal(tableParts(data, scope, new Set(), typo), undefined);
  data.tableRows['OMAL243842｜轮辋胎号800/70r38'] = [0, 1];
  data.ranges[1].models = ['b'];
  assert.deepEqual(tableParts(data, scope, new Set(), typo), [0, 1]);
  data.tableRows[key] = [1];
  assert.deepEqual(tableParts(data, scope, new Set(), fields), [1]);
  assert.equal(tableParts(data, { ...scope, manualNumbers: ['OMAL243877'] }, new Set(), typo), undefined);
  for (const part of [[1, 0], [0, 0], [-1], [0, 2], []]) {
    data.tableRows[key] = part;
    assert.equal(tableParts(data, scope, new Set(), fields), undefined);
  }
});

test('控制器码组须在同栏，控制器、数值去重与内容长度都受限', () => {
  assert.equal(isControllerCell(['ECU 000651.05', 'ECU 000656.13']), true);
  assert.equal(isControllerCell(Array.from({ length: 28 }, (_, i) => 'HCU ' + (201 + i) + '.04')), true);
  for (const invalid of [undefined, [], ['1550.5'], ['ECU 651.5', 'ECU 000651.05'],
    ['ECU 651.5', 'ICU 651.5'], ['ECU 651.5-656.13'], ['ECU 651.123'], ['ECU 651.5', 651.6],
    Array.from({ length: 29 }, (_, i) => 'ACU ' + i + '.04')]) {
    assert.equal(isControllerCell(invalid), false);
  }
});

test('只在单册单机型且控制器、主码、后缀齐全时加载控制器分片', () => {
  const { data } = fixture();
  const scope = { models: ['b'], manualNumbers: ['OMRE594847'] };
  const code = { controller: 'ECU', number: '000656.13' };
  const key = controllerRowKey(scope.manualNumbers[0], code.controller);
  assert.equal(controllerParts(data, scope, [code]), undefined);
  data.tableRows = { [key]: [0, 1] };
  for (const range of data.ranges) range.models = ['b'];
  assert.deepEqual(controllerParts(data, scope, [code]), [0, 1]);
  data.ranges[1].models = ['a'];
  assert.deepEqual(controllerParts(data, scope, [code]), [0]);
  for (const request of [[], [code, code], [{ ...code, controller: 'ICU' }], [{ ...code, number: '000656' }],
    [{ number: code.number }], [{ ...code, incomplete: true }]]) assert.equal(controllerParts(data, scope, request), undefined);
  for (const ask of [{ models: ['a', 'b'] }, { models: ['c'] }, { manualNumbers: ['OMRE589196'] },
    { manualNumbers: [...scope.manualNumbers, 'OMRE589196'] }]) {
    assert.equal(controllerParts(data, { ...scope, ...ask }, [code]), undefined);
  }
  for (const parts of [[], [0, 0], [1, 0], [-1], [2], [0.1]]) {
    data.tableRows[key] = parts;
    assert.equal(controllerParts(data, scope, [code]), undefined);
  }
});

test('图注仅缩小传输范围，保留同名和碰撞分片，旧版及越界索引回退', () => {
  const { data } = fixture();
  const scope = { models: ['b'], manualNumbers: ['OMX'] };
  const key = '45-3:s:a';
  const value = figureBucket(key);
  assert.equal(figureParts(data, scope, key), undefined);
  data.figures = { OMX: [[0, value], [1, value]] };
  assert.deepEqual(figureParts(data, scope, key), [0, 1]);
  data.figures.OMX[0] = [0, (value + 1) % 65536];
  assert.deepEqual(figureParts(data, scope, key), [1]);
  assert.deepEqual(figureParts(data, scope, 'n:其它名称'), [0, 1]);
  assert.equal(figureParts(data, { ...scope, models: [] }, key), undefined);
  assert.equal(figureParts(data, { ...scope, manualNumbers: ['OMY'] }, key), undefined);
  data.figures.OMX.push([2, value]);
  assert.equal(figureParts(data, scope, key), undefined);
});

test('常用服务资料与同一检索快照绑定，保留同号异版，不接受无关或重复记录', () => {
  const retrieval = 'a'.repeat(64);
  const entryId = 'KB-JD-6M-20261013-094';
  const a = { ...fact, entryId }, b = { ...alternate, entryId };
  const bundle = roundTrip(packServiceEntries(view, retrieval, [[a, b]]));
  assert.deepEqual(readServiceEntries(bundle, view, retrieval).get(entryId), [a, b]);
  assert.throws(() => readServiceEntries(bundle, view, 'b'.repeat(64)));
  assert.throws(() => readServiceEntries(bundle, { ...view, archivedEntries: 2 }, retrieval));
  assert.throws(() => readServiceEntries(bundle, { ...view, snapshotSha256: '9'.repeat(64) }, retrieval));
  for (const records of [[], [[]], [[a], [a]], [[a, fact]], [[fact]], [[{ ...a, editionEvidence: [b] }]],
    [[{ ...b, applicability: 'matched' }]], [[{ ...a, text: undefined }]]]) {
    assert.throws(() => readServiceEntries({ ...bundle, records }, view, retrieval));
  }
});

test('导出的常用资料与完整分片逐版一致，快捷副本不改变检索摘要和正式归档数', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'service-entries-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { data } = fixture();
  const entryId = 'KB-JD-6M-20261013-094';
  const chunks = [{ ...fact, entryId, editionEvidence: [{ ...alternate, entryId }] }, hint, learning];
  const { fileCount, manualSourceIds, retrievalOrganization, causal } = data;
  const snapshot = { ...revision, chunks, fileCount, manualSourceIds, causal,
    retrievalOrganization: { ...retrievalOrganization, entryComponents: { [entryId]: ['front'] } } };
  const regular = exportCompiledRetrieval(snapshot, [], dir);
  let identity = '';
  const retrieval = exportCompiledRetrieval(snapshot, [], dir, sha => { identity = sha; });
  assert.equal(retrieval, regular);
  const read = async (sha: string) => {
    const bytes = readFileSync(join(dir, 'knowledge-retrieval-' + sha + '.bin'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha);
    return JSON.parse(gunzipSync(bytes).toString());
  };
  const intake = readIntake(await read(identity), view, retrieval);
  assert.equal(intake.archivedEntries, 1);
  assert.equal(intake.count, 3);
  assert.ok(intake.service);
  const records = readServiceEntries(await read(intake.service), intake, retrieval);
  const complete = await compiledReader(await readRetrievalIndex(retrieval, view, read), view)(read);
  const editions = complete.prepared[0];
  assert.ok(Array.isArray(editions));
  assert.equal(editions.length, 2);
  assert.equal(records.size, 1);
  assert.deepEqual(records.get(entryId), roundTrip(editions.map(view => view.chunk)));
  assert.throws(() => readIntake({ ...intake, service: '../unexpected' }, view, retrieval));
  assert.equal(readIntake({ ...intake, service: undefined }, view, retrieval).service, undefined);
});
