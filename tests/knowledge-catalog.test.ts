import { readArchiveHierarchy } from '../server/knowledge/archive-index.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import type { CatalogCounts, CatalogEntry, KnowledgeCatalog } from '../shared/knowledge-catalog';
import { KNOWLEDGE_ROLES } from '../shared/knowledge-catalog';
import { loadArchive } from '../server/knowledge/archive';
import { packArchive } from './helpers/read-only-archive';
import type { HierarchyRecord } from '../server/knowledge/common';
import { evidenceEditions } from '../server/knowledge/types';
import { getKnowledgeCatalog, loadKnowledgeCatalog } from '../server/knowledge/catalog';

process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY = '';
process.env.DEEPSEEK_API_KEY = '';
process.env.LLM_PROVIDER = 'auto';

// Compute the independent counts before the live catalog is initialized.
// Iterate the original records a block at a time when comparing evidence.
function catalogFixture() {
  const { chunks, sources } = loadArchive();
  const sourceCount = new Set(chunks.flatMap(evidenceEditions).map(chunk => chunk.sourceId)).size;
  const faults = chunks.filter(chunk => chunk.entryType === '维护/故障知识').length;
  const shortestBody = chunks.reduce((minimum, chunk) => Math.min(minimum, chunk.text.length), Infinity);
  return { archive: packArchive(chunks), sources, sourceCount, faults, shortestBody };
}
const { archive, sources, sourceCount, faults, shortestBody } = catalogFixture();
const catalog = loadKnowledgeCatalog();
const { default: app } = await import('../server/index');
let server: http.Server;
let port: number;

before(async () => {
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  port = address.port;
});
after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

// Exercise the local server directly, including when the app configures a global outbound fetch proxy.
function requestCatalog(query: string | URLSearchParams) {
  return new Promise<{ status: number; json: () => Promise<unknown> }>((resolve, reject) => {
    const request = http.get({ hostname: '127.0.0.1', port, path: `/api/knowledge/catalog?${query}`, agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode ?? 0, json: async () => JSON.parse(body) as unknown }));
    });
    request.on('error', reject);
  });
}

test('model query keeps the original scope for deferred navigation and still rejects a missing model', () => {
  const brand = catalog.brands.find(row => row.models.length)!;
  const model = brand.models[0].name;
  const filters = { brand: brand.name, model, q: '判定范围' };
  const page = getKnowledgeCatalog(filters);
  filters.model = 'absent-model';
  assert.throws(() => getKnowledgeCatalog(filters), RangeError);
  const full = getKnowledgeCatalog({ brand: brand.name, model });
  assert.deepEqual(page.selected, full.selected);
  assert.deepEqual(page.common, full.common);
  assert.equal(page.library!.query, '判定范围');
  assert.equal(Object.keys(page).includes('selected'), true);
  for (const section of [page, page.library, page.library!.entries, page.common, page.selected, page.selected!.entries]) {
    assert.ok(section && Object.isFrozen(section));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(page)), JSON.parse(JSON.stringify({ ...full, library: page.library })));
});

test('catalogue adds learning and archive counts while preserving archive-only hierarchy and evidence counts', () => {
  assert.equal(catalog.totals.entries, archive.length + 7019);
  assert.equal(catalog.totals.archivedEntries, archive.length);
  assert.equal(catalog.totals.learningEntries, 7019);
  assert.equal(catalog.totals.mappedEntries, archive.length);
  assert.equal(catalog.totals.sources, sourceCount);
  assert.equal(catalog.totals.faultEntries, faults);
  assert.ok(catalog.brands.every(brand => brand.entryTypes?.length));
  assert.equal(catalog.expansion.status, 'reached');
  assert.equal(catalog.expansion.targetLabel, '1w+');
  assert.equal(catalog.expansion.countingUnit, 'indexed-entry');
  assert.equal(catalog.selected, undefined);
  assert.ok(catalog.limitations.some((line) => line.includes('尚未实现')));
  assert.ok(catalog.limitations.some((line) => line.includes('分层计数不可相加')));
  const candidateStrings = new Set<string>();
  JSON.stringify(catalog, (key, value: unknown) => {
    if (key.length >= shortestBody) candidateStrings.add(key);
    if (typeof value === 'string' && value.length >= shortestBody) candidateStrings.add(value);
    return value;
  });
  // An archived Markdown body can only occur inside a JSON string. Search
  // those strings instead of rescanning the serialized catalog for each fact.
  const candidates = [...candidateStrings];
  for (const { text } of archive) assert.ok(candidates.every(value => !value.includes(text)),
    'directory does not duplicate the fact bodies as the archive grows');
});

test('part browsing returns original evidence paragraphs and their applicability limits', () => {
  const selected = getKnowledgeCatalog({ brand: '东方红', model: 'LF804S', component: 'electrical', part: 'starter' }).selected!;
  const entryIds = selected.entries.map((entry) => entry.entryId);
  assert.ok(['KB-YTO-LF-MANUAL-007', 'KB-YTO-LF-MANUAL-008', 'KB-YTO-LF-1701-T2-6-100'].every((id) => entryIds.includes(id)),
    'existing starter evidence remains available as the archive grows');
  for (const entry of selected.entries) {
    const fact = archive.find(item => item.entryId === entry.entryId)!;
    const chunk = evidenceEditions(fact).find(view => view.sourceId === entry.sourceId)!;
    assert.equal(entry.content, chunk.text);
    assert.equal(entry.sourceId, chunk.sourceId);
    assert.equal(entry.sourceUrl, chunk.sourceUrl);
    assert.equal(entry.locator, chunk.locator);
    assert.equal(entry.version, chunk.version);
    assert.equal(entry.scopeBoundary, chunk.scopeBoundary);
    if (entry.entryId === 'KB-YTO-LF-1701-T2-6-100') {
      assert.equal(entry.locator, 'PDF物理第14页，印刷第8页（表 2-6）');
      assert.match(entry.content, /起动电机电压和功率/);
    } else {
      assert.match(entry.locator, /PDF.*66/);
    }
    assert.match(entry.scopeBoundary, /LF804S/);
  }
});

test('catalogue preserves exact CAB subsets and never exposes their entries to SU configurations', () => {
  const cab = getKnowledgeCatalog({ brand: '久保田', model: 'LX2620HSDC', component: 'cab' }).selected!;
  assert.ok(cab.entries.some((entry) => entry.entryId === 'KB-LX2620-014' && entry.configuration === 'CAB'));
  const su = getKnowledgeCatalog({ brand: '久保田', model: 'LX2620SUHSD', component: 'cab' }).selected!;
  assert.ok(su.entries.length > 0, 'SU has its own archived ROPS evidence');
  assert.ok(su.entries.some((entry) => entry.configuration === 'ROPS'), 'SU retains its ROPS-specific evidence');
  assert.ok(su.entries.every((entry) => entry.configuration !== 'CAB'), 'shared seat and seat-belt safety may cover both configurations; CAB-specific facts remain excluded');
  assert.ok(su.entries.every((entry) => !['KB-LX2620-014', 'KB-LX2620-015'].includes(entry.entryId)));
  assert.throws(() => getKnowledgeCatalog({ brand: '久保田', model: 'LX2620HSDCX' }), RangeError);
  assert.throws(() => getKnowledgeCatalog({ brand: '东方红', model: 'LF1504(G4)' }), RangeError);
});

test('series ranges, missing manuals and navigation systems remain distinct from whole-machine coverage', () => {
  const series = catalog.brands.find((brand) => brand.name === '雷沃')!.models.find((model) => model.name === '欧豹TG系列')!;
  assert.equal(series.scope, 'series');
  const unknown = catalog.brands.find((brand) => brand.name === '东风')!.models[0];
  assert.equal(unknown.scope, 'pending');
  const t70 = getKnowledgeCatalog({ brand: '鸿鹄', model: 'T70' }).selected!;
  assert.equal(t70.entries.filter((entry) => entry.entryType === '维护/故障知识').length, 0);
  assert.ok(t70.gaps.some((line) => line.includes('不提供对应维修事实')));
  const navigation = catalog.brands.find((brand) => brand.name === '华测')!.models.find((model) => model.name === 'NX510')!;
  const tractor = catalog.brands.find((brand) => brand.name === '约翰迪尔')!.models.find((model) => model.name === '7630')!;
  assert.equal(tractor.machineType, '拖拉机');
  assert.ok(tractor.components.some((component) => component.id === 'navigation' && component.entryCount > 0));
  assert.equal(navigation.machineType, '配套导航系统');
  assert.ok(navigation.components.every((component) => ['navigation', 'documents'].includes(component.id)));
  assert.throws(() => getKnowledgeCatalog({ brand: '鸿鹄', model: 'NX510' }), RangeError);
});

test('every advertised part has matching evidence and counts are independently deduplicated', () => {
  const hierarchy: { entries: HierarchyRecord[] } = JSON.parse(readArchiveHierarchy('知识库/整理后的知识库/农用拖拉机知识库'));
  const byId = new Map(hierarchy.entries.map(record => [record.entry_id, record]));
  const sourceModels = new Map(sources.map(source => [source.source_id, source.model]));
  const expected = new Map<string, Set<string>>();
  const visited = new Set<string>();
  function index(path: string[], pair: string) {
    const key = JSON.stringify(path);
    const set = expected.get(key) ?? new Set<string>();
    set.add(pair);
    expected.set(key, set);
  }
  for (const fact of archive) for (const view of evidenceEditions(fact)) {
    const pair = JSON.stringify([view.entryId, view.sourceId]);
    const row = byId.get(view.entryId!)!;
    for (const model of view.models ?? [sourceModels.get(view.sourceId!)!]) {
      const path = [view.brand!, model];
      index(path, pair);
      for (const link of row.edition_components?.[view.sourceId!] ?? row.components) {
        index([...path, link.component_id], pair);
        for (const part of link.part_ids) index([...path, link.component_id, part], pair);
      }
    }
  }
  function check(node: CatalogCounts, entries: CatalogEntry[], path: string[]) {
    const pairs = new Set(entries.map(entry => JSON.stringify([entry.entryId, entry.sourceId])));
    const key = JSON.stringify(path);
    visited.add(key);
    assert.deepEqual(pairs, expected.get(key) ?? new Set(), key);
    assert.equal(entries.length, pairs.size);
    assert.equal(node.entryCount, new Set(entries.map(entry => entry.entryId)).size);
    assert.equal(node.faultCount, new Set(entries.filter(entry => entry.entryType === '维护/故障知识').map(entry => entry.entryId)).size);
    assert.equal(node.sourceCount, new Set(entries.map(entry => entry.sourceId)).size);
    const tagged = new Set(entries.filter(entry => entry.roles?.length).map(entry => entry.entryId));
    assert.equal(node.roleCoverage.tagged, tagged.size);
    for (const role of KNOWLEDGE_ROLES) {
      assert.equal(node.roleCoverage[role], new Set(entries.filter(entry => entry.roles?.includes(role)).map(entry => entry.entryId)).size);
    }
  }
  for (const brand of catalog.brands) {
    for (const model of brand.models) {
      const filters = { brand: brand.name, model: model.name };
      const path = [brand.name, model.name];
      check(model, getKnowledgeCatalog(filters).selected!.entries, path);
      for (const component of model.components) {
        const componentPath = [...path, component.id];
        check(component, getKnowledgeCatalog({ ...filters, component: component.id }).selected!.entries, componentPath);
        for (const part of component.parts) {
          const partEntries = getKnowledgeCatalog({ ...filters, component: component.id, part: part.id }).selected!.entries;
          check(part, partEntries, [...componentPath, part.id]);
          assert.ok(partEntries.length > 0);
        }
      }
    }
  }
  for (const key of expected.keys()) assert.ok(visited.has(key), `evidence has no directory node: ${key}`);
});

test('search for a shared fact and manual returns the cited body and locator on each applicable model', () => {
  for (const fact of archive) {
    if (!fact.editionEvidence?.length) continue;
    for (const view of evidenceEditions(fact)) {
      const q = `${view.entryId} ${view.sourceId}`;
      for (const model of view.models!) {
        const result = getKnowledgeCatalog({ brand: view.brand, model, collection: 'archive', q }).library!;
        assert.equal(result.total, 1, q);
        const entry = result.entries[0];
        assert.ok(entry.collection === 'archive');
        assert.equal(entry.sourceId, view.sourceId, q);
        assert.equal(entry.locator, view.locator, q);
        assert.equal(entry.content, view.text, q);
      }
    }
  }
});

test('read-only catalogue HTTP API rejects malformed hierarchy filters and unknown parts', async () => {
  for (const query of ['model=LF804S', 'component=electrical', 'part=starter', 'brand=a&brand=b', 'brand=',
    'symptom=starter-slow&symptom=starter-stopped', 'configuration=unknown', 'driveConfiguration=AWD', 'emissionStage=Tier4',
    'collection=unknown', 'kind=unknown', 'kind=general&kind=archive', 'topic=', 'page=0', 'page=-1', 'page=1.5', 'page=1000000', 'page=1&page=2', 'q=']) {
    const response = await requestCatalog(query);
    assert.equal(response.status, 400, query);
    assert.equal((await response.json() as { code: string }).code, 'bad_request');
  }
  const query = new URLSearchParams({ brand: '东方红', model: 'LF804S', component: 'electrical', part: 'unknown-part' });
  const response = await requestCatalog(query);
  assert.equal(response.status, 404);
  assert.equal((await response.json() as { code: string }).code, 'knowledge_not_found');
});

test('organization HTTP filters return the selected source category and exact topic', async () => {
  const topic = catalog.organization!.topics.find(item => item.kind === 'general')!;
  const query = new URLSearchParams({ collection: 'learning', kind: topic.kind, topic: topic.name });
  const response = await requestCatalog(query);
  assert.equal(response.status, 200);
  const result = await response.json() as KnowledgeCatalog;
  assert.equal(result.library!.total, topic.count);
  assert.ok(result.library!.entries.every(entry => entry.collection === 'learning' && entry.topic === topic.name && !entry.learningKind));
});

test('unified library HTTP serves both original learning batches and archive evidence', async () => {
  for (const [q, collection] of [['TK-0001', 'learning'], ['TK-6000', 'learning'], ['KB-YTO-LF-MANUAL-007', 'archive']]) {
    const response = await requestCatalog(new URLSearchParams({ collection: 'all', q }));
    assert.equal(response.status, 200);
    const result = await response.json() as KnowledgeCatalog;
    assert.equal(result.totals.entries, archive.length + 7019);
    assert.equal(result.library!.total, 1);
    assert.equal(result.library!.entries[0].entryId, q);
    assert.equal(result.library!.entries[0].collection, collection);
    assert.ok(result.library!.entries[0].content.length > 10);
  }
});

test('按机型复用未关联的通用框架时不复用条目、症状或整库状态', () => {
  const filters = { brand: '东方红', model: 'LF804S', emissionStage: '国四' as const };
  const one = getKnowledgeCatalog(filters);
  const two = getKnowledgeCatalog(filters);
  assert.equal(one.common?.linkedEntries, 0);
  assert.ok(Object.isFrozen(one.common) && Object.isFrozen(one.common!.cells));
  assert.equal(one.common, two.common);
  assert.notEqual(one.selected, two.selected);
  const scoped = getKnowledgeCatalog({ ...filters, symptom: 'starter-stopped' });
  assert.equal(scoped.common?.selectedSymptom, 'starter-stopped');
  assert.notEqual(scoped.common, one.common);
  const full = getKnowledgeCatalog({ brand: filters.brand, model: filters.model });
  assert.ok(full.common!.linkedEntries > 0);
  assert.notEqual(full.common, one.common);
  assert.equal(getKnowledgeCatalog().common!.scope, 'archive');
});

test('通用表现HTTP入口不返回维修正文，完整型号查询与未知配置保留原范围', async () => {
  const generic = await requestCatalog('symptom=starter-stopped');
  assert.equal(generic.status, 200);
  const overview = await generic.json() as KnowledgeCatalog;
  assert.equal(overview.selected, undefined);
  assert.equal(overview.common?.selectedSymptom, 'starter-stopped');
  const model = await requestCatalog(new URLSearchParams({ brand: '东方红', model: 'LF804S', symptom: 'starter-stopped' }));
  const selected = await model.json() as KnowledgeCatalog;
  assert.deepEqual(selected.selected?.entries.map(x => x.entryId), ['KB-YTO-LF-MANUAL-007']);
  const unverified = await requestCatalog(new URLSearchParams({ brand: '东方红', model: 'LF804S', symptom: 'starter-stopped', emissionStage: '国四' }));
  assert.deepEqual((await unverified.json() as KnowledgeCatalog).selected?.entries, []);
  assert.equal((await requestCatalog('symptom=unknown')).status, 404);
});

test('catalogue HTTP selection serves source-backed content without asking an external model', async () => {
  const query = new URLSearchParams({ brand: '纽荷兰', model: 'WORKMASTER25', component: 'cooling', part: 'radiator' });
  const response = await requestCatalog(query);
  assert.equal(response.status, 200);
  const result = await response.json() as KnowledgeCatalog;
  assert.equal(result.selected!.entries[0].entryId, 'NH-WM25-006');
  assert.match(result.selected!.entries[0].content, /立即停止发动机/);
  assert.equal(result.selected!.entries[0].sourceId, 'SRC-NH-WM25-92157408');
});

test('catalog API reports the knowledge-base version from kb-version.json', async () => {
  const response = await requestCatalog('');
  assert.equal(response.status, 200);
  const body = await response.json() as KnowledgeCatalog;
  assert.match(String(body.kbVersion), /^20\d{2}\.\d{2}\.\d+$/);
});

test('pasted knowledge IDs preserve substring matches, ordering and mixed edition search', () => {
  const sample = archive.find(chunk => chunk.entryId?.startsWith('KB-JD-5075EN-K5-P267-'))!;
  const prefix = sample.entryId!.slice(0, -3);
  // The short token forces an ordinary scan, using the same brand and model.
  const broad = getKnowledgeCatalog({ brand: sample.brand, model: '5075EN', collection: 'archive', q: 'KB-JD' }).library!;
  const reference: string[] = [];
  for (let page = 1; page <= Math.ceil(broad.total / broad.pageSize); page++) {
    const library = getKnowledgeCatalog({ brand: sample.brand, model: '5075EN', collection: 'archive', q: 'KB-JD', page: String(page) }).library!;
    for (const entry of library.entries) {
      if ([entry.entryId, entry.title, entry.content].some(text => text.includes(prefix))) reference.push(entry.entryId);
    }
  }
  assert.ok(reference.length > 20);
  for (const page of [1, 2]) {
    const result = getKnowledgeCatalog({ brand: sample.brand, model: '5075EN', collection: 'archive',
      q: prefix.toLowerCase() + ' OMTR150096', page: String(page) }).library!;
    assert.equal(result.total, reference.length);
    assert.deepEqual(result.entries.map(entry => entry.entryId), reference.slice((page - 1) * 20, page * 20));
  }
});

test('跨机型只复用同一条冻结证据，所选型号、组件与零件仍分别筛选', () => {
  const details = (model: string) => getKnowledgeCatalog({ brand: '东方红', model,
    component: 'electrical', part: 'starter' }).selected!;
  const first = details('LF804S');
  const next = details('LF904S');
  const shared = next.entries.find(row => first.entries.some(prior => prior === row));
  assert.ok(shared && Object.isFrozen(shared));
  assert.equal(first.model, 'LF804S');
  assert.equal(next.model, 'LF904S');
  assert.notEqual(first.entries, next.entries);
  assert.equal(details('LF804S').entries.find(row => row === shared), shared);
  const radiator = getKnowledgeCatalog({ brand: '纽荷兰', model: 'WORKMASTER25',
    component: 'cooling', part: 'radiator' }).selected!;
  assert.ok(!radiator.entries.some(row => row.sourceId === shared.sourceId));
});
