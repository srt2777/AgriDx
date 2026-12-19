import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { assertCatalogGeneration, checkedPoints, isGraphRevision, isNewerView, isViewManifest, libraryPosition,
  type KnowledgeViewManifest, type PublishedCatalog } from '../shared/knowledge-view';
import { fetchPreviewRevision, publishedCatalog, readPreviewPoints } from '../src/features/knowledge/view-assets';
import { parseKnowledgeCatalog } from '../src/features/knowledge/catalog-api';

const revision = { kbVersion: '2026.12.1', snapshotSha256: '1'.repeat(64), archivedEntries: 2, learningEntries: 1 };
const points = { kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256, groups: [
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

function fixture() {
  const files = new Map<string, Uint8Array>();
  const save = (input: unknown) => {
    const data = gzipSync(JSON.stringify(input));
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
  }, directory, shards, pageSize: 20, rowsPerShard: 500 };
  const view: KnowledgeViewManifest = { ...revision, schema: 1, chunks: 5, builtAt: '2026-12-18T00:00:00Z',
    catalog: save(published), points: save(points) };
  return { files, published, view, save };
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

test('压缩点云及目录同版校验，定位单条按需加载，损坏后可恢复', async t => {
  const { files, view, save, published } = fixture();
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
  assert.deepEqual(await fetchPreviewRevision(signal), view);
  assert.deepEqual(await readPreviewPoints(view, signal), points);
  assert.deepEqual(reads.sort(), [view.points, view.catalog].sort());
  reads.length = 0;
  assert.equal((await publishedCatalog('', signal, view))?.totals.entries, 3);
  assert.equal(await publishedCatalog('brand=test&model=M', signal, view), undefined);
  assert.equal(await publishedCatalog('page=0', signal, view), undefined);
  assert.equal(await publishedCatalog('entry=A&entry=B', signal, view), undefined);
  assert.deepEqual(reads, []);
  const one = parseKnowledgeCatalog(await publishedCatalog('entry=B', signal, view));
  assert.equal(one.library?.entries[0].title, '后桥');
  assert.deepEqual(reads, [published.directory, published.shards[0]]);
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
  const invalid = save({ ...published, catalog: { ...published.catalog, brands: [null] } });
  await assert.rejects(readPreviewPoints({ ...view, catalog: invalid }, signal), /Invalid knowledge catalog/);
  const broken = save({ ...published, directory: save(['B', 'C', 'A']) });
  await assert.rejects(publishedCatalog('entry=B', signal, { ...view, catalog: broken }), /differ/);
  await assert.rejects(publishedCatalog('entry=A', AbortSignal.abort(), view), /abort/i);
});
