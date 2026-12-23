import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { get, request } from 'node:http';
import express from 'express';
import { build } from 'vite';
import { knowledgeSnapshotPlugin, createKnowledgeSnapshot, partitionKnowledgeSnapshot } from '../scripts/lib/dev-preview.mjs';
import { getKnowledgeCatalog, loadKnowledgeCatalog } from '../server/knowledge/catalog';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createReadOnlyFileSystem } from '../src/dev-preview/filesystem.mjs';
import browserPath from '../src/dev-preview/path.mjs';
import type { ChatResponse } from '../shared/chat';
import type { CatalogFilters, KnowledgeCatalog } from '../shared/knowledge-catalog';
import { createCatalogRoutes } from '../server/routes/catalog';
const transported = (value: unknown) => JSON.parse(JSON.stringify(value));

type ExpectedField = { field: string; bytes: Buffer };

/** Compare the complete HTTP entity as it arrives. A mismatch reports its field
 * and byte offset without asking assert to render a multi-megabyte object diff. */
function catalogComparator(expected: ExpectedField[], label: string) {
  let index = 0, fieldOffset = 0, offset = 0;
  function write(value: Uint8Array) {
    const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    let start = 0;
    while (start < bytes.length) {
      const field = expected[index];
      if (!field) assert.fail(`${label} has trailing bytes at ${offset}`);
      const count = Math.min(bytes.length - start, field.bytes.length - fieldOffset);
      const actual = bytes.subarray(start, start + count);
      const wanted = field.bytes.subarray(fieldOffset, fieldOffset + count);
      if (!actual.equals(wanted)) {
        const mismatch = actual.findIndex((byte, i) => byte !== wanted[i]);
        assert.fail(`${label} differs in ${field.field} at byte ${offset + mismatch}`);
      }
      start += count; fieldOffset += count; offset += count;
      if (fieldOffset === field.bytes.length) { index++; fieldOffset = 0; }
    }
  }
  function finish() {
    assert.equal(index, expected.length, `${label} ended at byte ${offset} in ${expected[index]?.field}`);
  }
  return { write, finish };
}

async function assertCatalogBody(response: Response, expected: ExpectedField[], label: string) {
  assert.equal(response.status, 200, label);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/, label);
  assert.ok(response.body, label);
  const compare = catalogComparator(expected, label);
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      compare.write(value);
    }
    compare.finish();
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

/** Read the loopback HTTP entity directly without converting every network
 * buffer into a Fetch stream chunk. Every byte still crosses the socket.
 * Give each GET and HEAD its own connection. Serializing a large selection
 * can otherwise leave a pooled loopback socket at its idle expiry while
 * the test and the Express server share the same event loop. */
async function assertCatalogHttp(url: string, expected: ExpectedField[]) {
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) =>
    get(url, { agent: false, highWaterMark: 1024 * 1024 }, resolve).once('error', reject));
  assert.equal(response.statusCode, 200, url);
  assert.match(response.headers['content-type'] ?? '', /^application\/json\b/, url);
  const compare = catalogComparator(expected, url);
  for await (const chunk of response) compare.write(chunk);
  compare.finish();
}

/** Express HEAD uses the GET handler and reports the length and digest of the
 * complete entity. Verify that representation without replicating the shared
 * brand tree over loopback for every model, component, and part. */
async function assertCatalogHttpRepresentation(url: string, expected: ExpectedField[]) {
  const hash = createHash('sha1');
  let size = 0;
  for (const field of expected) {
    hash.update(field.bytes);
    size += field.bytes.length;
  }
  const etag = `"${size.toString(16)}-${hash.digest('base64').slice(0, 27)}"`;
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) =>
    request(url, { agent: false, method: 'HEAD' }, resolve).once('error', reject).end());
  assert.equal(response.statusCode, 200, url);
  assert.match(response.headers['content-type'] ?? '', /^application\/json\b/, url);
  assert.equal(response.headers['content-length'], String(size), url);
  assert.equal(response.headers.etag, etag, url);
  for await (const chunk of response) assert.equal(chunk.length, 0, url);
}

/** Durations differ by runtime; every other response field must match the server contract. */
function responseWithoutTimings(response: ChatResponse) {
  assert.ok(response.diagnosisTrace, 'preview must retain the diagnosis trace');
  const { timings, ...trace } = response.diagnosisTrace;
  assert.deepEqual(Object.keys(timings).sort(), ['decisionMs', 'externalAiMs', 'retrievalMs', 'totalMs']);
  for (const [name, duration] of Object.entries(timings)) {
    assert.equal(typeof duration, 'number', `${name} must be numeric`);
    assert.ok(Number.isFinite(duration) && duration >= 0, `${name} must be finite and non-negative`);
  }
  assert.equal(timings.externalAiMs, 0, 'the browser preview must never spend time in an external AI call');
  assert.equal(trace.aiAttempts, 0);
  assert.equal(trace.aiSuccesses, 0);
  return transported({ ...response, diagnosisTrace: trace });
}

test('开发快照只包含已索引资料，路径不会暴露本机文件或原始说明书', () => {
  const snapshot = createKnowledgeSnapshot();
  assert.ok(Object.keys(snapshot).length > 3);
  const collectionsFile = '/知识库/整理后的知识库/农用拖拉机知识库/采集记录/拖拉机手册清点.json';
  assert.ok(Object.keys(snapshot).every((file) => file === collectionsFile || file.endsWith('.md') || /\/(entries\.jsonl|entries\.d\/part-\d{6}\.jsonl|entry-roles\.jsonl|index\.jsonl|sources\.json|hierarchy\.json|kb-version\.json|通用框架\.json)$/.test(file)));
  assert.ok(JSON.parse(snapshot[collectionsFile]).wholeManuals > 0);
  assert.match(JSON.parse(snapshot['/知识库/整理后的知识库/农用拖拉机知识库/kb-version.json']).kb_version, /^20\d{2}\.\d{2}\.\d+$/);
  assert.ok(snapshot['/docs/tractor-knowledge/01.md']);
  assert.ok(snapshot['/docs/tractor-knowledge/expansion-5000/60.md']);
  assert.ok(Object.keys(snapshot).every((file) => !/\.env|原始农机说明书|00_说明/.test(file)));
  const fs = createReadOnlyFileSystem(snapshot);
  assert.throws(() => fs.readFileSync('/etc/agridx.env'));
  assert.throws(() => fs.realpathSync('/server/.env'));
  assert.equal(fs.realpathSync('/知识库/整理后的知识库'), '/知识库/整理后的知识库');
  for (const file of Object.keys(snapshot)) {
    assert.equal(browserPath.relative('/知识库/整理后的知识库', file), path.posix.relative('/知识库/整理后的知识库', file));
  }
  assert.equal(browserPath.relative('/知识库/整理后的知识库', '/etc/agridx.env'), '../../etc/agridx.env');
  fs.releaseSources();
  assert.throws(() => fs.readFileSync('/docs/tractor-knowledge/01.md'));
  assert.throws(() => fs.readFileSync('/知识库/整理后的知识库/农用拖拉机知识库/hierarchy.json'));
  assert.equal(fs.readFileSync(collectionsFile), snapshot[collectionsFile]);
});

// Keep the build inputs out of the two live runtimes. The plugin closes
// over the raw files even after Vite emits the compressed assets. This
// snapshot is private to this build and no assertion uses its text later.
async function buildPreviewApi(directory: string): Promise<number> {
  const knowledge = createKnowledgeSnapshot();
  const parts = partitionKnowledgeSnapshot(knowledge);
  const count = parts.length;
  assert.deepEqual(parts.flatMap(part => Object.keys(part)), Object.keys(knowledge));
  parts.length = 0;
  await build({
    configFile: false, logLevel: 'silent', plugins: [knowledgeSnapshotPlugin(knowledge)],
    define: { __AGRIDX_PREVIEW_RELEASE__: JSON.stringify({ version: 'test', commit: 'test' }) },
    build: { outDir: directory, lib: { entry: path.resolve('src/dev-preview/api.ts'), formats: ['es'], fileName: () => 'api.mjs' } },
  });
  for (const key of Object.keys(knowledge)) Reflect.deleteProperty(knowledge, key);
  return count;
}

test('实际浏览器构建保持完整知识目录、诊断来源与型号隔离，且无需生产接口', async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'agridx-preview-'));
  try {
    const partCount = await buildPreviewApi(directory);
    const { previewFetch } = await import(pathToFileURL(path.join(directory, 'api.mjs')).href);
    assert.ok(statSync(path.join(directory, 'api.mjs')).size < 2_000_000, 'the API module carries code and loads its data separately');
    let snapshotRequests = 0;
    const snapshotFetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
      assert.match(url, /\/knowledge-snapshot(?:-[^/]+)?\.bin$/);
      if (++snapshotRequests === 1) return new Response(null, { status: 503 });
      return new Response(readFileSync(fileURLToPath(url)));
    });
    const catalogRequest = '/api/knowledge/catalog?brand=unknown-brand&model=missing';
    try {
      for (const query of ['page=0', 'model=M', 'component=F', 'entry=A&entry=B', 'part=P', 'brand=a&brand=b']) {
        assert.equal((await previewFetch('/api/knowledge/catalog?' + query)).status, 400);
      }
      assert.equal((await previewFetch('/api/chat', { method: 'POST', body: '{' })).status, 400);
      assert.equal(snapshotRequests, 0, 'invalid requests do not fetch diagnostic data');
      await assert.rejects(previewFetch(catalogRequest), /Cannot load the knowledge snapshot/);
      const responses = await Promise.all([previewFetch(catalogRequest), previewFetch(catalogRequest)]);
      assert.deepEqual(responses.map(response => response.status), [404, 404]);
      assert.equal(snapshotRequests, partCount + 1, 'concurrent retries share one snapshot load');
    } finally {
      snapshotFetch.mock.restore();
      snapshotFetch.mock.resetCalls();
    }
    loadKnowledgeBase();
    loadKnowledgeCatalog();
    const catalog = getKnowledgeCatalog();
    assert.match(catalog.kbVersion!, /^20\d{2}\.\d{2}\.\d+$/);
    const baseFields = new Map(Object.entries(catalog).filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, { value, bytes: Buffer.from(JSON.stringify(value)) }]));
    // Use the canonical service result as an independent oracle for BOTH wire
    // encoders. Reuse expected bytes only for unchanged snapshot fields.
    function expectedFields(selection: KnowledgeCatalog): ExpectedField[] {
      const parts: ExpectedField[] = [];
      for (const [field, value] of Object.entries(selection)) {
        if (value === undefined) continue;
        const base = baseFields.get(field);
        parts.push({ field, bytes: Buffer.from((parts.length ? ',' : '{') + JSON.stringify(field) + ':') });
        parts.push({ field, bytes: base && base.value === value ? base.bytes : Buffer.from(JSON.stringify(value)) });
      }
      parts.push({ field: '}', bytes: Buffer.from('}') });
      return parts;
    }
    const app = express();
    app.set('etag', 'strong');
    app.use('/api', createCatalogRoutes(getKnowledgeCatalog));
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
      const address = server.address(); assert.ok(address && typeof address !== 'string');
      const origin = `http://127.0.0.1:${address.port}`;
      let previewBytes = 0, httpGetBytes = 0, httpHeadChecks = 0;
      async function assertCatalogSelection(filters: CatalogFilters, method: 'GET' | 'HEAD' = 'GET') {
        const query = new URLSearchParams(Object.entries(filters));
        const url = '/api/knowledge/catalog?' + query;
        const expected = expectedFields(getKnowledgeCatalog(filters));
        await Promise.all([
          previewFetch(url).then((response: Response) => assertCatalogBody(response, expected, 'preview ' + url)),
          method === 'GET' ? assertCatalogHttp(origin + url, expected) : assertCatalogHttpRepresentation(origin + url, expected),
        ]);
        const size = expected.reduce((sum, field) => sum + field.bytes.length, 0);
        previewBytes += size;
        if (method === 'GET') httpGetBytes += size;
        else httpHeadChecks++;
      }
      async function assertCatalogError(query: string, status: number) {
        const url = '/api/knowledge/catalog?' + query;
        const [preview, node] = await Promise.all([previewFetch(url), fetch(origin + url)]);
        assert.equal(preview.status, status, query);
        assert.equal(node.status, status, query);
        assert.deepEqual(await preview.json(), await node.json(), query);
      }
      await assertCatalogSelection({});
      assert.ok(isDeepStrictEqual(await (await previewFetch('/api/knowledge/catalog')).json(), catalog),
        'the decoded unfiltered preview must also match the original server object');
      async function assertRelationPage(offset: number, limit: number) {
        const url = `/api/knowledge/relations?offset=${offset}&limit=${limit}`;
        const [nodeResponse, previewResponse] = await Promise.all([fetch(origin + url), previewFetch(url)]);
        assert.equal(nodeResponse.status, 200, url);
        assert.equal(previewResponse.status, 200, url);
        const entities = await Promise.all([nodeResponse.text(), previewResponse.text()]);
        assert.equal(createHash('sha256').update(entities[1]).digest('hex'),
          createHash('sha256').update(entities[0]).digest('hex'), url);
        return JSON.parse(entities[0]);
      }
      // Live relation data has millions of derived cross-model edges. Exercise
      // both transports at the start, across an encoder batch, in the interior,
      // and at the final boundaries. The synthetic graph test still compares
      // the complete unpaged encoder and each window to the canonical array.
      const page = await assertRelationPage(0, 300);
      assert.ok(page.page.total > 600);
      for (const offset of [42, Math.floor(page.page.total / 2), page.page.total - 17, page.page.total]) {
        const window = await assertRelationPage(offset, 300);
        assert.equal(window.page.total, page.page.total);
        assert.equal(window.page.offset, offset);
        assert.equal(window.edges.length, Math.min(300, page.page.total - offset));
        assert.deepEqual(window.nodes, page.nodes);
      }
      t.diagnostic(JSON.stringify({ relationNodes: page.nodes.length, relationEdges: page.page.total, relationWindows: 5 }));
      assert.equal((await previewFetch('/api/knowledge/relations?limit=10001')).status, 400);
      const coverage = { brands: 0, models: 0, components: 0, parts: 0 };
      const testedComponents = new Set<string>();
      const testedParts = new Set<string>();
      for (const brand of catalog.brands) {
        await assertCatalogSelection({ brand: brand.name });
        coverage.brands++;
        for (const model of brand.models) {
          const filters = { brand: brand.name, model: model.name };
          await assertCatalogSelection(filters, coverage.models === 0 ? 'GET' : 'HEAD');
          coverage.models++;
          for (const component of model.components) {
            const componentFilters = { ...filters, component: component.id };
            // The complete tree was compared above. Check each component and
            // part kind through the filtered endpoint without retransmitting
            // the same immutable tree for every occurrence on another model.
            if (!testedComponents.has(component.id)) {
              await assertCatalogSelection(componentFilters, testedComponents.size === 0 ? 'GET' : 'HEAD');
              testedComponents.add(component.id);
            }
            coverage.components++;
            for (const part of component.parts) {
              const partKind = `${component.id}/${part.id}`;
              if (!testedParts.has(partKind)) {
                await assertCatalogSelection({ ...componentFilters, part: part.id }, testedParts.size === 0 ? 'GET' : 'HEAD');
                testedParts.add(partKind);
              }
              coverage.parts++;
            }
          }
        }
      }
      assert.equal(coverage.brands, catalog.totals.brands);
      assert.equal(coverage.models, catalog.totals.models);
      assert.ok(coverage.models + coverage.parts > 500);
      for (const filters of [
        { symptom: 'starter-stopped' },
        { brand: '东方红', model: 'LF804S', symptom: 'starter-stopped' },
        { brand: '约翰迪尔', model: '5E-1004', symptom: 'engine-power', emissionStage: '国四' as const },
        { collection: 'all' as const }, { collection: 'learning' as const, q: 'TK-6000' },
        { collection: 'archive' as const, q: 'KB-YTO-LF-MANUAL-007' }, { collection: 'learning' as const, page: '300' },
        { collection: 'learning' as const, kind: 'general' as const, topic: '冷却与热管理' },
        { collection: 'learning' as const, kind: 'terminology' as const, topic: '农业机械与设备' },
        { collection: 'archive' as const, kind: 'archive' as const, entryType: '维护/故障知识' },
      ]) await assertCatalogSelection(filters);
      for (const query of ['model=5E', 'brand=a&brand=b', 'configuration=unknown', 'collection=unknown', 'kind=unknown',
        'kind=general&kind=archive', 'topic=', 'page=0', 'page=1.5', 'page=1&page=2']) await assertCatalogError(query, 400);
      await assertCatalogError('brand=unknown&model=unknown', 404);
      await assertCatalogError('symptom=unknown', 404);
      t.diagnostic(JSON.stringify({ snapshot: catalog.snapshotSha256, totals: catalog.totals, coverage,
        componentKinds: testedComponents.size, partKinds: testedParts.size, previewBytes, httpGetBytes, httpHeadChecks }));
    } finally {
      baseFields.clear();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    const provider = { hasAnyConfigured: () => false, chat: async () => { throw new Error('Must not call an external model'); } };
    const diagnose = createDiagnosticService(provider);
    for (const model of ['5E-1004', '不存在的型号']) {
      const body = { messages: [{ role: 'user', content: '发动机无法启动' }], machineType: '拖拉机', brand: '约翰迪尔', model };
      const actual = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(body) })).json();
      const expected = await diagnose({ ...parseDiagnosticRequest(body), diagnosisMode: 'knowledge_only' });
      assert.ok(expected.diagnosticReply);
      assert.doesNotMatch(actual.diagnosticReply.understanding, /本次没有调用外部 AI/);
      assert.equal(actual.coordination.effectiveMode, 'knowledge_only');
      assert.deepEqual(responseWithoutTimings(actual), responseWithoutTimings(expected));
      assert.equal(actual.provider, 'knowledge-base');
    }
    assert.equal((await previewFetch('/api/chat', { method: 'POST', body: '{' })).status, 400);
    // PR2: preview chat degrades like the server route — a transient
    // storage failure returns the answer with memorySaveFailed instead of
    // throwing it away, while a deterministic conflict still returns 409.
    {
      const values = new Map<string, string>();
      let failing = false;
      const fakeStorage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { if (failing) throw new Error('QuotaExceeded'); values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
      };
      (globalThis as unknown as Record<string, unknown>).localStorage = fakeStorage;
      try {
        const device = await (await previewFetch('/api/memory/devices', { method: 'POST', body: JSON.stringify({ name: '预览恢复车', machineType: '拖拉机', brand: '东方红', model: 'LF1504', hours: null, notes: '' }) })).json();
        const session = await (await previewFetch('/api/memory/sessions', { method: 'POST', body: JSON.stringify({ deviceId: device.id }) })).json();
        assert.equal(session.revision, 0);
        const chatBody = (revision: number, content: string) => JSON.stringify({ sessionId: session.id, revision, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }] });
        const saved = await (await previewFetch('/api/chat', { method: 'POST', body: chatBody(0, '东方红 LF1504 水温过高怎么办') })).json();
        assert.equal(saved.memorySaveFailed, undefined);
        assert.equal(saved.memory.revision, 1);
        failing = true;
        const failed = await (await previewFetch('/api/chat', { method: 'POST', body: chatBody(1, '冷却液泄漏检查正常') })).json();
        assert.equal(failed.memorySaveFailed, true);
        assert.equal(failed.memory, undefined);
        assert.ok(String(failed.choices[0].message.content).trim().length > 0, 'the generated preview answer must survive the storage failure');
        const restored = await (await previewFetch(`/api/memory/sessions/${session.id}`)).json();
        assert.equal(restored.revision, 1, 'no turn was persisted, so the revision is unchanged');
        assert.equal(restored.messages.length, 2);
        failing = false;
        const conflict = await previewFetch('/api/chat', { method: 'POST', body: chatBody(0, '用旧版本再问一次') });
        assert.equal(conflict.status, 409);
        const conflictBody = await conflict.json();
        assert.equal(conflictBody.code, 'memory_conflict');
        assert.equal(conflictBody.memorySaveFailed, undefined);
      } finally {
        delete (globalThis as unknown as Record<string, unknown>).localStorage;
      }
    }
    assert.equal((await previewFetch('/api/chat', { method: 'POST', body: '{}' })).status, 400);
    assert.equal((await previewFetch('/api/chat', { method: 'GET' })).status, 404);
    assert.equal((await previewFetch('/api/unknown')).status, 404);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(previewFetch('/api/health', { signal: controller.signal }), { name: 'AbortError' });
    const health = await (await previewFetch('/api/health')).json();
    assert.equal(health.knowledge.archivedEntries, catalog.totals.archivedEntries);
    assert.equal(health.knowledge.learningEntries, 6875);
    assert.equal(health.knowledge.totalEntries, catalog.totals.entries);
    assert.equal(health.llm.configured, false);
    // Simulate the browser and a deployed same-origin gateway, without a real key.
    const originalFetch = globalThis.fetch;
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    let aiCalls = 0, unavailable = false;
    Object.defineProperty(globalThis, 'window', { value: {}, configurable: true });
    globalThis.fetch = async (input: any) => {
      if (String(input) === '/api/dev-ai/status') return Response.json({ enabled: true, provider: 'deepseek', model: 'synthetic-model' });
      assert.equal(String(input), '/api/dev-ai/chat'); aiCalls++;
      return unavailable ? Response.json({ error: 'quota' }, { status: 429 }) : Response.json({ provider: 'deepseek', model: 'synthetic-model', content: '拖拉机冷却系统通过冷却液循环和散热器向空气散热。需要结合具体型号资料核对结构。' });
    };
    try {
      const enabledHealth = await (await previewFetch('/api/health')).json();
      assert.equal(enabledHealth.llm.configured, true); assert.equal(enabledHealth.coordination.allowExternalAi, true); assert.equal(enabledHealth.coordination.defaultMode, 'auto');
      const request = { messages: [{ role: 'user', content: '拖拉机冷却系统的基本原理是什么？' }], diagnosisMode: 'ai_assisted' };
      const remote = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(request) })).json();
      assert.equal(aiCalls, 1); assert.equal(remote.provider, 'deepseek'); assert.ok(remote.diagnosticReply.aiSupplement); assert.equal(remote.diagnosisTrace.aiAttempts, 1);
      const local = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify({ ...request, diagnosisMode: 'knowledge_only' }) })).json();
      assert.equal(local.provider, 'knowledge-base'); assert.equal(aiCalls, 1); assert.equal(local.diagnosisTrace.aiAttempts, 0);
      unavailable = true;
      const fallback = await (await previewFetch('/api/chat', { method: 'POST', body: JSON.stringify(request) })).json();
      assert.equal(aiCalls, 2); assert.equal(fallback.provider, 'knowledge-base'); assert.equal(fallback.fallbackReason, 'provider_unavailable');
    } finally {
      globalThis.fetch = originalFetch;
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }

  } finally { rmSync(directory, { recursive: true, force: true }); }
});
