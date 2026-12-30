import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ENTRY_RANGE_SIZE, indexLibraryEntries, locateLibraryEntry } from '../shared/library-entry-index';
import { recentDetailParts } from '../src/features/knowledge/detail-cache';
import { filteredCatalog } from '../src/features/knowledge/published-filters';
import { decodeSearchIndex, indexSearchBlock, mayContain, searchProbes } from '../shared/library-search-index';
import { libraryTerms, librarySearchText } from '../shared/catalog-selection';
import { KNOWLEDGE_STAGES } from '../shared/common-knowledge';
import type { CatalogFilters } from '../shared/knowledge-catalog';
import { test } from 'node:test';
import { assertCatalogGeneration, checkedPoints, isGraphRevision, isNewerView, isViewManifest, libraryPosition,
  type KnowledgeViewManifest, type PublishedCatalog } from '../shared/knowledge-view';
import { encodeKnowledgePoints, type KnowledgePoints } from '../shared/knowledge-points';
import { graphReadDeadline, readGraphBytes, type GraphTransfer } from '../src/features/knowledge/graph-transfer';
import { decodeView } from '../src/features/knowledge/decode-view';
import { indexPoints } from '../src/features/knowledge/point-index';
import { loadAsset, fetchPreviewRevision, publishedCatalog, readDisplayPoints, readPreviewPointIndex, readPreviewPoints } from '../src/features/knowledge/view-assets';
import { parseKnowledgeCatalog } from '../src/features/knowledge/catalog-api';

const revision = { kbVersion: '2026.12.1', snapshotSha256: '1'.repeat(64), archivedEntries: 2, learningEntries: 1 };
const points: KnowledgePoints = { kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256, groups: [
  { collection: 'archive', label: '手册', entries: [['A', '前桥'], ['B', '后桥']] },
  { collection: 'learning', label: '通识', entries: [['C', '术语']] },
] };

test('图谱按独立条目数验收，拒绝重复、缺失、错误归属和跨快照结果', () => {
  assert.equal(checkedPoints(points, revision), points);
  assert.throws(() => checkedPoints({ ...points, snapshotSha256: '2'.repeat(64) }, revision));
  assert.throws(() => checkedPoints({ ...points, groups: points.groups.slice(0, 1) }, revision));
  assert.throws(() => checkedPoints({ ...points, groups: [...points.groups.slice(0, 1),
    { ...points.groups[1], entries: [['A', '术语']] }] }, revision));
  assert.throws(() => checkedPoints(points, { ...revision, archivedEntries: 1, learningEntries: 2 }));
  assert.throws(() => checkedPoints({ ...points, groups: [{ ...points.groups[0], entries: [['A', ' ']] }] }, revision));
  assert.equal(isGraphRevision({ ...revision, archivedEntries: -1 }), false);
  assert.equal(isGraphRevision({ ...revision, snapshotSha256: 'missing' }), false);
});

test('归档和学习分页均可还原到交错目录，覆盖空库和数量不均的分片边界', () => {
  for (const [archivedEntries, learningEntries] of [[0, 0], [25, 0], [0, 25], [21, 21], [2, 1015], [2001, 51]]) {
    const mix = { ...revision, archivedEntries, learningEntries };
    let position = 0;
    for (let index = 0; index < Math.max(archivedEntries, learningEntries); index++) {
      if (index < archivedEntries) assert.equal(libraryPosition(index, 'archive', mix), position++);
      if (index < learningEntries) assert.equal(libraryPosition(index, 'learning', mix), position++);
    }
    assert.equal(position, archivedEntries + learningEntries);
    assert.equal(libraryPosition(position, 'all', mix), position);
  }
});

const roleCoverage = { symptom: 0, cause: 0, check: 0, action: 0, retest: 0, tagged: 0, untagged: 0 };
const model = (name: string) => ({ roleCoverage, name, id: name, scope: 'exact' as const, machineType: '拖拉机' as const,
  entryCount: 1, sourceCount: 1, faultCount: 0, components: [{ roleCoverage, id: 'front', name: '前桥', entryCount: 1, faultCount: 0,
    sourceCount: 1, unresolvedPartCount: 0, parts: [] }] });

function fixture() {
  const files = new Map<string, Uint8Array>();
  const save = (input: unknown) => {
    const data = gzipSync(typeof input === 'string' ? input : JSON.stringify(input));
    const sha = createHash('sha256').update(data).digest('hex');
    files.set(sha, data);
    return sha;
  };
  const entry = (entryId: string, title: string) => ({ entryId, title, content: '测试条目', status: '测试', knowledgePath: 'local' });
  const archive = (entryId: string, title: string) => ({ ...entry(entryId, title), collection: 'archive', entryType: '机型资料',
    brand: '测试', models: ['M'], sourceId: 'source', sourceUrl: '', locator: '第 3 页', version: 'V1', scopeBoundary: '限 M' });
  const directory = save(['A', 'C', 'B']);
  const shards = [save([archive('A', '前桥'), { ...entry('C', '术语'), collection: 'learning', topic: '通识',
    entryType: '通识学习', diagnosticEvidence: false }, archive('B', '后桥')])];
  const published: PublishedCatalog = { catalog: {
    kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256,
    totals: { entries: 3, archivedEntries: 2, learningEntries: 1, sources: 1, brands: 0, models: 0, faultEntries: 0, mappedEntries: 0 },
    expansion: { targetLabel: '1w+', countingUnit: 'indexed-entry', status: 'planned' }, brands: [], limitations: [],
  }, directory, shards, pageSize: 20, rowsPerShard: 500,
    filters: save({}), search: [save([])], rowsPerSearchBlock: 5000 };
  const view: KnowledgeViewManifest = { ...revision, schema: 1, chunks: 5, builtAt: '2026-12-18T00:00:00Z',
    catalog: save(published), points: save(points) };
  return { files, published, view, save, archive };
}

test('跳过重复版本和滞后缓存，条目数不变时仍能切换修改后的知识版本', () => {
  const { view, published } = fixture();
  const next = { ...view, builtAt: '2026-12-19T00:00:00Z' };
  assert.ok(isViewManifest(view));
  assert.ok(!isViewManifest({ ...view, points: '../other.bin' }));
  assert.ok(!isViewManifest({ ...view, chunks: 1 }));
  assert.ok(!isNewerView(view, next));
  assert.ok(!isNewerView(next, { ...view, points: '3'.repeat(64) }));
  assert.ok(isNewerView(view, { ...next, catalog: '4'.repeat(64) }));
  assert.ok(isNewerView(view, { ...next, snapshotSha256: '5'.repeat(64) }));
  assert.throws(() => assertCatalogGeneration({ ...published, shards: [] }, view));
  assert.throws(() => assertCatalogGeneration(published, { ...view, learningEntries: 2 }));
});

test('单条直达只查命中范围，按原交错位置还原，兼容边界并拒绝破损目录', async () => {
  const ids = Array.from({ length: ENTRY_RANGE_SIZE * 2 + 1 }, (_, i) => 'KB-' + String(i).padStart(5, '0')).reverse();
  const blocks: [string, number][][] = [];
  const ranges = indexLibraryEntries(ids, rows => String(blocks.push(rows) - 1));
  assert.deepEqual(ranges.map(r => r.first), ['KB-00000', 'KB-08192', 'KB-16384']);
  for (const [index, id, expected] of [[0, 'KB-08191', 8193], [1, 'KB-08192', 8192],
    [2, 'KB-16384', 0], [1, 'KB-08192-x', -1], [2, 'KB-99999', -1]] as const) {
    const reads: string[] = [];
    const pos = await locateLibraryEntry(ranges, ids.length, id, async key => {
      reads.push(key); return blocks[Number(key)];
    });
    assert.equal(pos, expected);
    assert.deepEqual(reads, [String(index)]);
  }
  assert.equal(await locateLibraryEntry(ranges, ids.length, 'A', async () => assert.fail()), -1);
  assert.throws(() => indexLibraryEntries(['甲', '乙', '甲'], () => ''), /Duplicate/);
  const tiny = [{ first: 'A', digest: '0' }];
  for (const bad of [null, [], [['Z', 1], ['A', 0]], [['A', 1], ['A', 0]], [['A', 0], ['B', 0]], [['A', 1], ['B', 2]]]) {
    await assert.rejects(locateLibraryEntry(tiny, 2, 'A', async () => bad), /library ID range/);
  }
});

test('图谱只复用近期读完的小块，按解压字节和分片数淘汰，取消或损坏后可重读', async () => {
  const attempts: string[] = [];
  const stopped = new AbortController();
  const reader = recentDetailParts(async key => {
    attempts.push(key);
    if (key === 'stop' && !stopped.signal.aborted) stopped.abort();
    if (key === 'bad' && attempts.filter(k => k === key).length === 1) return new Response('[');
    return Response.json([key]);
  }, 12, 2);
  const signal = new AbortController().signal;
  for (const id of ['a', 'b', 'a', 'c', 'b']) assert.deepEqual(await reader(id, signal), [id]);
  assert.deepEqual(attempts, ['a', 'b', 'c', 'b']);
  // 10 UTF-8 bytes. Cannot keep it together with a five-byte array.
  await reader('前桥', signal);
  await reader('b', signal);
  assert.deepEqual(attempts.slice(-2), ['前桥', 'b']);
  for (let i = 0; i < 2; i++) await reader('超出容量', signal);
  await reader('b', signal);
  assert.deepEqual(attempts.slice(-2), ['超出容量', '超出容量']);
  await assert.rejects(reader('stop', stopped.signal), { name: 'AbortError' });
  await assert.rejects(reader('b', stopped.signal), { name: 'AbortError' });
  assert.deepEqual(await reader('stop', signal), ['stop']);
  assert.deepEqual(attempts.slice(-2), ['stop', 'stop']);
  await assert.rejects(reader('bad', signal), SyntaxError);
  assert.deepEqual(await reader('bad', signal), ['bad']);
});

test('压缩点云及目录同版校验，定位单条按需加载，损坏后可恢复', async t => {
  const { files, view, save, published, archive } = fixture();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: 'https://site.invalid/app/' } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  let corrupt = '';
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    if (url.startsWith('https://site.invalid/app/assets/knowledge-view.json?t=')) {
      assert.equal(options.cache, 'no-store');
      return Response.json(view);
    }
    const key = /^https:\/\/site\.invalid\/app\/assets\/knowledge-view-([a-f0-9]{64})\.bin$/.exec(url)?.[1];
    assert.ok(key);
    reads.push(key);
    const bytes = files.get(key);
    assert.ok(bytes);
    return new Response(corrupt === key ? 'truncated' : new Uint8Array(bytes));
  });
  const signal = new AbortController().signal;
  const fetched = await fetchPreviewRevision(signal);
  assert.deepEqual(fetched, view);
  assert.ok(Object.isFrozen(fetched));
  assert.deepEqual(await readPreviewPoints(view, signal), points);
  assert.deepEqual(reads.sort(), [view.points, view.catalog].sort());
  reads.length = 0;
  assert.equal((await publishedCatalog('', signal, view))?.totals.entries, 3);
  for (const query of ['invalid=test&model=M', 'component=P', 'brand=A&part=B', 'page=0', 'entry=A&entry=B', 'q=%20']) {
    await assert.rejects(publishedCatalog(query, signal, view), RangeError);
  }
  assert.equal((await publishedCatalog('unknown=test&__agridx_check=1', signal, view))?.totals.entries, 3);
  assert.deepEqual(reads, []);
  const one = parseKnowledgeCatalog(await publishedCatalog('entry=B', signal, view));
  assert.equal(one.library?.entries[0].title, '后桥');
  assert.deepEqual(reads, [published.directory, published.shards[0]]);
  const entryRanges = indexLibraryEntries(['A', 'C', 'B'], save);
  const fast = { ...view, catalog: save({ ...published, entryRanges }) };
  assert.throws(() => assertCatalogGeneration({ ...published, entryRanges: [] }, view));
  assert.throws(() => assertCatalogGeneration({ ...published, entryRanges: [{ first: 'A', digest: '../invalid' }] }, view));
  reads.length = 0;
  const hit = await publishedCatalog('collection=archive&entry=B', signal, fast);
  assert.deepEqual(hit?.library?.entries, one.library?.entries);
  assert.deepEqual(reads, [fast.catalog, entryRanges[0].digest, published.shards[0]]);
  assert.equal((await publishedCatalog('collection=archive&entry=C', signal, fast))?.library?.total, 0);
  assert.equal((await publishedCatalog('collection=learning&entry=C', signal, fast))?.library?.entries[0].entryId, 'C');
  assert.equal((await publishedCatalog('entry=missing', signal, fast))?.library?.total, 0);
  const entry = 'KB-JD-TEST-01';
  const editions = [{ ...archive(entry, '九月'), sourceId: 'SRC-TEST-10' }, { ...archive(entry, '八月'), sourceId: 'SRC-TEST-1' }];
  const ranges = indexLibraryEntries(['A', 'C', entry], save);
  const withEditions = (rows: unknown[]) => {
    const shard = save([archive('A', '前桥'), {}, rows]);
    return { ...view, catalog: save({ ...published, entryRanges: ranges, shards: [shard] }) };
  };
  const exact = withEditions(editions);
  const cite = (source = 'SRC-TEST-1', version = exact) => publishedCatalog(
    new URLSearchParams({ collection: 'archive', entry, q: entry + ' ' + source }).toString(), signal, version);
  reads.length = 0;
  assert.deepEqual(parseKnowledgeCatalog(await cite()).library?.entries, [editions[1]]);
  assert.deepEqual(reads, [exact.catalog, ranges[0].digest, save([archive('A', '前桥'), {}, editions])]);
  assert.deepEqual((await cite('SRC-TEST-10'))?.library?.entries, [editions[0]]);
  assert.equal((await cite('SRC-TEST-2'))?.library?.total, 0);
  await assert.rejects(cite(undefined, withEditions([editions[1], editions[1]])), /Ambiguous source/);
  await assert.rejects(cite(undefined, withEditions([editions[1], editions[0], archive('other', '错位')])), /point and evidence/);
  await assert.rejects(cite(undefined, withEditions([])), /point and evidence/);
  corrupt = ranges[0].digest;
  await assert.rejects(cite(), /digest mismatch/);
  corrupt = '';
  const wrong = { ...view, catalog: save({ ...published, entryRanges: indexLibraryEntries(['B', 'C', 'A'], save) }) };
  await assert.rejects(publishedCatalog('entry=A', signal, wrong), /point and evidence differ/);
  corrupt = entryRanges[0].digest;
  await assert.rejects(publishedCatalog('entry=B', signal, fast), /digest mismatch/);
  corrupt = '';
  const graph = indexPoints(points);
  reads.length = 0;
  const graphItem = (await publishedCatalog('entry=B', signal, fast, graph))!.library!.entries[0];
  assert.equal(graphItem.title, '后桥');
  graphItem.title = '本次展示的局部修改';
  assert.equal((await publishedCatalog('entry=A', signal, fast, graph))?.library?.entries[0].title, '前桥');
  assert.equal((await publishedCatalog('entry=B', signal, fast, graph))?.library?.entries[0].title, '后桥');
  assert.equal((await publishedCatalog('entry=C', signal, fast, graph))?.library?.entries[0].collection, 'learning');
  assert.deepEqual(reads, [entryRanges[0].digest, published.shards[0]]);
  // A replacement graph cannot keep using a former window, even if counts agree.
  const nextGraph = indexPoints(points);
  corrupt = published.shards[0];
  await assert.rejects(publishedCatalog('entry=A', signal, fast, nextGraph), /digest mismatch/);
  corrupt = '';
  assert.equal((await publishedCatalog('entry=A', signal, fast, nextGraph))?.library?.entries[0].entryId, 'A');
  await assert.rejects(publishedCatalog('entry=A', signal, wrong, graph), /point and evidence differ/);
  const all = parseKnowledgeCatalog(await publishedCatalog('collection=all', signal, view));
  assert.deepEqual(all.library?.entries.map(x => x.entryId), ['A', 'C', 'B']);
  const subset = parseKnowledgeCatalog(await publishedCatalog('collection=archive&page=4', signal, view));
  assert.deepEqual(subset.library?.entries.map(x => x.entryId), ['A', 'B']);
  assert.equal((await publishedCatalog('collection=learning&entry=A', signal, view))?.library?.total, 0);
  assert.equal((await publishedCatalog('entry=missing', signal, view))?.library?.total, 0);
  corrupt = view.points;
  await assert.rejects(readPreviewPoints(view, signal), /digest mismatch/);
  const retry = { ...view };
  corrupt = view.catalog;
  await assert.rejects(readPreviewPoints(retry, signal), /digest mismatch/);
  corrupt = '';
  assert.deepEqual(await readPreviewPoints(retry, signal), points);
  const streamed = { ...view, points: save(encodeKnowledgePoints(points)) };
  const transfers: GraphTransfer[] = [];
  const before = await readPreviewPointIndex(streamed, signal, undefined, undefined, t => transfers.push(t));
  assert.equal(transfers.at(-1)?.received, files.get(streamed.points)!.byteLength);
  assert.deepEqual(before, indexPoints(points));
  assert.deepEqual(await readPreviewPoints(streamed, signal), points);
  assert.deepEqual(await readPreviewPointIndex(view, signal, before), before);
  const edited = structuredClone(points);
  edited.groups[0].entries = [['A', '前桥润滑 🔧'], ['D', '后桥维护']];
  edited.groups[1].entries[0][1] = '液压术语';
  const revised = { ...streamed, points: save(encodeKnowledgePoints(edited)) };
  assert.deepEqual(await readPreviewPointIndex(revised, signal, before), indexPoints(edited));
  assert.deepEqual(before, indexPoints(points));
  await assert.rejects(readPreviewPointIndex(streamed, AbortSignal.abort(), before), { name: 'AbortError' });
  corrupt = revised.points;
  await assert.rejects(readPreviewPointIndex(revised, signal, before, () => assert.fail('unverified data'), x => {
    assert.equal(x.received, 'truncated'.length);
  }), /digest mismatch/);
  await assert.rejects(readPreviewPointIndex(revised, signal, before), /digest mismatch/);
  corrupt = revised.catalog;
  await assert.rejects(readPreviewPointIndex({ ...revised }, signal, before), /digest mismatch/);
  corrupt = '';
  // A quick page return reuses the exact manifest only. A new manifest
  // or a refresh goes through both checks; an interrupted read is not cached.
  const held = await readDisplayPoints(streamed, signal);
  const calls = reads.length;
  assert.equal(await readDisplayPoints(streamed, signal), held);
  assert.equal(reads.length, calls);
  await assert.rejects(readDisplayPoints(streamed, AbortSignal.abort()), { name: 'AbortError' });
  const updated = await readDisplayPoints(revised, signal, held);
  assert.deepEqual(updated, indexPoints(edited));
  assert.deepEqual(held, indexPoints(points));
  assert.equal(await readDisplayPoints(revised, signal), updated);
  const nextView = { ...revised };
  corrupt = revised.points;
  await assert.rejects(readDisplayPoints(revised, signal, held), /digest mismatch/);
  await assert.rejects(readDisplayPoints(nextView, signal), /digest mismatch/);
  corrupt = '';
  assert.deepEqual(await readDisplayPoints(nextView, signal), updated);
  const invalid = save({ ...published, catalog: { ...published.catalog, brands: [null] } });
  await assert.rejects(readPreviewPoints({ ...view, catalog: invalid }, signal), /Invalid knowledge catalog/);
  await assert.rejects(readPreviewPointIndex({ ...streamed, catalog: invalid }, signal), /Invalid knowledge catalog/);
  const receipt = await decodeView({ kind: 'verify-catalog', view,
    bytes: new Uint8Array(files.get(view.catalog)!).buffer }, signal);
  assert.equal(receipt, true, 'a cold graph receives validation only, not another catalog');
  assert.equal((await publishedCatalog('entry=B', signal, revised))?.library?.entries[0].title, '后桥');
  const broken = save({ ...published, directory: save(['B', 'C', 'A']) });
  await assert.rejects(publishedCatalog('entry=B', signal, { ...view, catalog: broken }), /differ/);
  await assert.rejects(publishedCatalog('entry=A', AbortSignal.abort(), view), /abort/i);
});

test('紧凑筛选按分册选择型号和出处，搜索正文仍按编号去重', async () => {
  const { files, published, save } = fixture();
  const read = async (key: string) => JSON.parse(gunzipSync(files.get(key)!).toString());
  const [primary, learning, other] = await read(published.shards[0]);
  const second = { ...primary, sourceId: 'second', models: ['X'], locator: '第 71 页', content: '分册专用证据，另见 KB-TEST-001', configuration: 'CAB' };
  published.catalog.brands = [{ roleCoverage, name: '测试', id: 'test', entryCount: 2, sourceCount: 2, faultCount: 0,
    models: [model('M'), model('X')] }];
  published.shards = [save([[primary, second], learning, other])];
  published.search = [save([[librarySearchText(primary), librarySearchText(second)], librarySearchText(learning), librarySearchText(other)])];
  const common = {
    schemaVersion: 1, purpose: '检索测试', questions: [], links: [],
    stages: KNOWLEDGE_STAGES.map(id => ({ id, name: id })),
    systems: [{ id: 'system', name: '系统', performanceTargets: [{ id: 'run', name: '运行' }],
      componentIds: ['front'], configurationNotes: '限手册列明的型号' }],
    symptoms: [{ id: 'noise', name: '异响', aliases: [], systemIds: ['system'], performanceIds: ['run'], questions: ['何时发生'] }],
  };
  const archive = { collection: 'archive', brand: '测试', models: ['M'], entryType: '机型资料', links: [] };
  published.filters = save({ primary: [0, 1, 0], alternatives: { 0: [2] }, mentions: [[0, 1, 'kb-test-001']], common, profiles: [
    archive, { collection: 'learning', topic: '通识' },
    { ...archive, models: ['X'], configuration: 'CAB', links: [{ component_id: 'front', part_ids: [] }] },
  ] });
  const queries: string[] = [];
  const lookup = async (conditions: CatalogFilters) => parseKnowledgeCatalog(await filteredCatalog(
    published, ['A', 'C', 'B'], conditions, key => { queries.push(key); return read(key); }, new AbortController().signal));
  const selected = await lookup({ brand: '测试', model: 'X', component: 'front', configuration: 'CAB' });
  assert.deepEqual(selected.selected?.entries.map(x => [x.entryId, x.sourceId, x.locator]), [['A', 'second', '第 71 页']]);
  const edition = await lookup({ brand: '测试', model: 'X', evidencePage: '2', evidenceQuery: 'second 71' });
  assert.deepEqual(edition.selected?.evidence, { page: 1, pageSize: 20, query: 'second 71', total: 1 });
  assert.deepEqual(edition.selected?.entries, selected.selected?.entries);
  assert.equal((await lookup({ brand: '测试', model: 'M', evidencePage: '1', evidenceQuery: 'second 71' })).selected!.entries.length, 0);
  assert.equal((await lookup({ brand: '测试', model: 'X', evidencePage: '1', evidenceQuery: 'second 71', configuration: 'ROPS' })).selected!.evidence?.total, 0);
  const malformed = structuredClone(edition);
  malformed.selected!.evidence!.total = 9;
  assert.throws(() => parseKnowledgeCatalog(malformed));

  // A model selection fetches only the shards containing the displayed rows.
  // Search matches beyond page one and can paginate without scanning again.
  const records = Array.from({ length: 105 }, (_, i) => ({
    ...primary, entryId: 'row-' + i, title: i % 2 ? '资料' : '轮距', version: 'REV ' + i,
  }));
  const big = { ...published, rowsPerShard: 15, catalog: { ...published.catalog,
    totals: { ...published.catalog.totals, entries: records.length } },
    filters: save({ primary: records.map(() => 0), alternatives: {}, mentions: [], common, profiles: [archive] }),
    shards: Array.from({ length: 7 }, (_, i) => save(records.slice(i * 15, (i + 1) * 15))) };
  const requested: string[] = [];
  const scroll = async (page: string, query?: string, signal = new AbortController().signal) =>
    (await filteredCatalog(big, records.map(row => row.entryId), {
      brand: '测试', model: 'M', evidencePage: page, evidenceQuery: query,
    }, key => { requested.push(key); return read(key); }, signal)).selected!;
  assert.equal((await scroll('2')).entries[0].entryId, 'row-20');
  assert.deepEqual(requested, [big.filters, big.shards[1], big.shards[2]]);
  assert.deepEqual((await scroll('7')).entries.map(e => e.entryId), records.slice(100).map(e => e.entryId));
  assert.equal((await scroll('1', '轮距')).evidence?.total, 53);
  requested.length = 0;
  assert.equal((await scroll('3', '轮距')).entries.at(-1)?.entryId, 'row-104');
  assert.deepEqual(requested, [big.shards[5], big.shards[6]]);
  assert.equal((await scroll('1', 'rev 104')).entries[0].entryId, 'row-104');
  await assert.rejects(scroll('2', '待核', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal((await lookup({ q: 'KB-TEST-00' })).library?.entries[0].content, second.content);
  assert.equal((await lookup({ q: 'KB-TEST-001', model: 'M', brand: '测试' })).library?.total, 0);
  assert.ok(!queries.includes(published.search[0]));
  assert.equal((await lookup({ brand: '测试', model: 'X', configuration: 'ROPS' })).selected?.entries.length, 0);
  assert.equal((await lookup({ brand: '测试', model: 'M', component: 'front' })).selected?.entries.length, 0);
  assert.equal((await lookup({ brand: '测试', model: 'M', q: '分册' })).library?.total, 0);
  assert.equal((await lookup({ q: '分册 SECOND' })).library?.entries[0].content, second.content);
  assert.equal((await lookup({ q: '前桥' })).library?.total, 1);
  assert.equal((await lookup({ q: '前桥', collection: 'learning' })).library?.total, 0);
  assert.equal((await lookup({ kind: 'general' })).library?.entries[0].entryId, 'C');
  // A full citation resolves one edition even when both numeric
  // labels and source IDs are prefixes of other rows.
  const id = 'KB-TEST-FIG-1';
  published.shards = [save([[{ ...primary, entryId: id, sourceId: 'SRC-TEST-10' },
    { ...second, entryId: id, sourceId: 'SRC-TEST-1' }], learning, { ...other, entryId: id + '0', sourceId: 'SRC-TEST-1' }])];
  const cite = async (q: string, conditions: CatalogFilters = {}) => (await filteredCatalog(
    published, [id, 'C', id + '0'], { ...conditions, q }, key => { queries.push(key); return read(key); },
    new AbortController().signal)).library!;
  queries.length = 0;
  const one = await cite('src-test-1 kb-test-fig-1');
  assert.equal(one.total, 1);
  assert.equal(one.entries[0].content, second.content);
  assert.equal((await cite(id + ' SRC-TEST-1', { brand: '测试', model: 'M' })).total, 0);
  assert.equal((await cite(id + ' SRC-TEST-1', { entry: id + '0' })).total, 0);
  assert.equal((await cite(id + ' SRC-TEST-2')).total, 0);
  assert.ok(!queries.includes(published.search[0]));
  await assert.rejects(lookup({ brand: '测试', model: 'M1' }), /没有归档/);
  await assert.rejects(lookup({ brand: '测试', model: 'X', component: 'front', part: 'wrong' }), /零部件/);
});

test('正文索引保留任一分册中出现的子串，兼容全角、标点和增补汉字', () => {
  const text = '７Ｒ-２１０ ACU 000158.04 前轮𠮷祥 报警 320/85R38';
  const parts = libraryTerms(text);
  const bits = indexSearchBlock(['初版', ['旧版', parts.join(' ')]]);
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      for (let j = i + 1; j <= part.length; j++) {
        assert.ok(mayContain(bits, searchProbes([part.slice(i, j)])));
      }
    }
  }
  assert.ok(mayContain(bits, searchProbes(libraryTerms('ACU　000158.04 前轮'))));
  assert.ok(!mayContain(bits, searchProbes(['绝不匹配的词组'])));
  const raw = { version: 1, blocks: ['first'], bytes: [Buffer.from(bits).toString('base64')] };
  assert.deepEqual(decodeSearchIndex(raw, ['first']), [bits]);
  assert.equal(decodeSearchIndex(raw, ['changed']), undefined);
  assert.equal(decodeSearchIndex({ ...raw, bytes: ['AA=='] }, ['first']), undefined);
  assert.equal(decodeSearchIndex({ ...raw, version: 2 }, ['first']), undefined);
});

test('正文搜索跳过无关分片，翻页复用命中位置，跨分册不拼接条件，索引异常时回退', async () => {
  const { files, published, save } = fixture();
  const read = async (key: string) => JSON.parse(gunzipSync(files.get(key)!).toString());
  const [primary] = await read(published.shards[0]);
  const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
  const blocks = ids.map((entryId, i) => {
    const entry = { ...primary, entryId, content: ['前轮', '液压泵', '离合器', '变速箱', '前轮气压', '散热器'][i] };
    return i === 1 ? [entry, { ...entry, models: ['X'], content: '前轮 000158.04', locator: '第 71 页' }] : [entry];
  });
  const rows = blocks.map(entries => [entries.map(librarySearchText)]);
  const bytes = rows.map(row => Buffer.from(indexSearchBlock(row)).toString('base64'));
  const archive = { collection: 'archive', brand: '测试', models: ['M'], entryType: '机型资料', links: [] };
  published.filters = save({ primary: ids.map(() => 0), alternatives: { 1: [1] }, mentions: [],
    profiles: [archive, { ...archive, models: ['X'] }], common: {
      schemaVersion: 1, purpose: '检索测试', questions: [], links: [],
      stages: KNOWLEDGE_STAGES.map(id => ({ id, name: id })),
      systems: [{ id: 'system', name: '系统', performanceTargets: [{ id: 'run', name: '运行' }],
        componentIds: ['front'], configurationNotes: '限手册列明的型号' }],
      symptoms: [{ id: 'noise', name: '异响', aliases: [], systemIds: ['system'], performanceIds: ['run'], questions: ['何时发生'] }],
    } });
  published.catalog.brands = [{ roleCoverage, name: '测试', id: 'test', entryCount: 6, sourceCount: 2, faultCount: 0,
    models: [model('M'), model('X')] }];
  published.pageSize = 1;
  published.catalog.totals.entries = published.catalog.totals.archivedEntries = ids.length;
  published.catalog.totals.learningEntries = 0;
  published.directory = save(ids);
  published.shards = [save(blocks)];
  published.rowsPerSearchBlock = 1;
  published.search = rows.map(save);
  published.searchIndex = save({ version: 1, blocks: published.search, bytes });
  const reads: string[] = [];
  const texts = () => reads.filter(key => published.search.includes(key));
  const lookup = async (filters: CatalogFilters, current = published, signal = new AbortController().signal,
    load = read) => {
    reads.length = 0;
    return (await filteredCatalog(current, ids, filters, key => { reads.push(key); return load(key); }, signal)).library!;
  };
  const first = await lookup({ q: '前轮' });
  assert.equal(first.total, 3);
  assert.equal(first.entries[0].entryId, 'A');
  assert.equal(texts().length, 3);
  const next = await lookup({ q: '前轮', page: '2' });
  assert.ok(next.entries[0].collection === 'archive');
  assert.equal(next.entries[0].locator, '第 71 页');
  assert.equal(texts().length, 0);
  assert.equal((await lookup({ q: '前轮 液压泵' })).total, 0);
  const matched = (await lookup({ q: '前轮', model: 'X', brand: '测试' })).entries[0];
  assert.ok(matched.collection === 'archive');
  assert.equal(matched.locator, '第 71 页');
  assert.deepEqual(texts(), [published.search[1]]);
  assert.equal((await lookup({ q: '前轮', model: 'M', brand: '测试' })).total, 2);
  for (const searchIndex of [undefined, save({ version: 1, blocks: [...published.search].reverse(), bytes }), 'missing']) {
    assert.equal((await lookup({ q: '前轮' }, { ...published, searchIndex })).total, 3);
    assert.deepEqual(texts(), published.search);
  }
  const controller = new AbortController();
  await assert.rejects(lookup({ q: '前轮' }, { ...published }, controller.signal, key => {
    if (key === published.searchIndex) controller.abort();
    return read(key);
  }), /abort/i);
  assert.equal(texts().length, 0);
  await assert.rejects(lookup({ q: '散热器' }, { ...published }, new AbortController().signal, async key => {
    if (key === published.search[5]) throw new Error('text unavailable');
    return read(key);
  }), /text unavailable/);
});

test('a temporary retrieval shard failure retries just that GET once, within the caller deadline', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: 'https://site.invalid/app/' } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const payload = { model: '7210R', page: 489 };
  const bytes = gzipSync(JSON.stringify(payload));
  const key = createHash('sha256').update(bytes).digest('hex');
  const url = 'https://site.invalid/app/assets/knowledge-retrieval-' + key + '.bin';
  const controller = new AbortController();
  const load = () => loadAsset(key, controller.signal, 'knowledge-retrieval-');
  let requests = 0;
  let fault = 'network';
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    requests++;
    assert.equal(path, url);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal, controller.signal);
    if (requests > 1) {
      assert.equal(options.cache, 'reload');
      if (fault !== '503') return new Response(new Uint8Array(bytes));
    }
    if (fault === 'network') throw new TypeError('network failed');
    if (fault === 'truncated') return new Response('unverified');
    if (fault === 'abort') {
      controller.abort();
      throw new TypeError('aborted network');
    }
    return new Response(null, { status: Number(fault) });
  });
  for (fault of ['network', '408', '502', '504']) {
    requests = 0;
    assert.deepEqual(await load(), payload);
    assert.equal(requests, 2);
  }
  for (fault of ['503', '403', '404', '429', 'truncated', 'abort']) {
    requests = 0;
    await assert.rejects(load(), fault === 'truncated' ? /digest mismatch/ : fault === 'abort' ? /abort/i : /Missing knowledge asset/);
    assert.equal(requests, fault === '503' ? 2 : 1);
  }
});

test('图谱限时按实际进展续期，仍能拦截停滞、极慢连接和退出后残留任务', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const active = new AbortController();
  const idle = graphReadDeadline(active);
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(30_000);
    idle.advance();
    assert.equal(active.signal.aborted, false);
  }
  t.mock.timers.tick(44_999);
  assert.equal(active.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(active.signal.aborted, true);
  const done = new AbortController();
  graphReadDeadline(done).stop();
  const slow = new AbortController();
  const bound = graphReadDeadline(slow);
  for (let i = 0; i < 15; i++) {
    bound.advance();
    t.mock.timers.tick(20_000);
  }
  assert.equal(slow.signal.aborted, true);
  assert.equal(done.signal.aborted, false);
});

test('图谱下载收到真实字节才报告进度，兼容无长度或转码，离开即取消', async () => {
  for (const [encoding, size] of [['identity', '3'], ['gzip', '27'], ['', ''], ['', '1']] as const) {
    const signal = new AbortController().signal;
    const meter: GraphTransfer[] = [];
    const response = new Response(new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(out) {
        out.enqueue(new Uint8Array());
        out.enqueue(Uint8Array.of(9));
        out.enqueue(Uint8Array.of(8, 7));
        out.close();
      },
    }), { headers: { 'content-length': size, 'content-encoding': encoding } });
    const data = await readGraphBytes(response, signal, x => meter.push(x));
    assert.deepEqual([...new Uint8Array(data)], [9, 8, 7]);
    assert.deepEqual(meter.map(x => x.received), [1, 3]);
    assert.equal(meter.at(-1)?.total, encoding === 'identity' ? 3 : undefined);
  }
  const aborted = new AbortController();
  const pending = new Response(new ReadableStream({ start(out) { out.enqueue(Uint8Array.of(4)); } }));
  await assert.rejects(readGraphBytes(pending, aborted.signal, () => aborted.abort()), { name: 'AbortError' });
});
