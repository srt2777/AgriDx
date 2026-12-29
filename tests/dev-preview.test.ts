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
import { assertCatalogBody, catalogComparator, previewRuntime } from './helpers/preview-fetch.mjs';
import { knowledgeSnapshotPlugin, createKnowledgeSnapshot, partitionKnowledgeSnapshot } from '../scripts/lib/dev-preview.mjs';
import { getKnowledgeCatalog, loadKnowledgeCatalog } from '../server/knowledge/catalog';
import { createReadOnlyFileSystem } from '../src/dev-preview/filesystem.mjs';
import browserPath from '../src/dev-preview/path.mjs';
import { offlineAnswers } from './helpers/preview-oracle';
import type { ChatResponse } from '../shared/chat';
import type { CatalogFilters, KnowledgeCatalog } from '../shared/knowledge-catalog';
import { createCatalogRoutes } from '../server/routes/catalog';
const transported = (value: unknown) => JSON.parse(JSON.stringify(value));

type ExpectedField = { field: string; bytes: Buffer };

// The immutable brand tree is about 15 MB. Use the same oracle bytes
// across workers for repeated selections, without cloning them per model.
// Small or varying fields still cross the boundary as independent bytes.
function expectedBytes(value: unknown) {
  return sharedText(JSON.stringify(value));
}

function sharedText(json: string) {
  if (json.length < 65536) return Buffer.from(json);
  const bytes = Buffer.from(new SharedArrayBuffer(Buffer.byteLength(json)));
  assert.equal(bytes.write(json), bytes.length);
  return bytes;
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

// The immutable brand tree and the JSON prefix leading to it are shared
// by many models. Clone the prefix state only when all bytes are identical.
// Every variable field and the complete HTTP result remain independent.
const digests = new WeakMap<Buffer, { prefix: ExpectedField[]; state: ReturnType<typeof createHash>; size: number }>();

/** Express HEAD uses the GET handler and reports the length and digest of the
 * complete entity. Verify that representation without replicating the shared
 * brand tree over loopback for every model, component, and part. */
async function assertCatalogHttpRepresentation(url: string, expected: ExpectedField[]) {
  const treeIndex = expected.findIndex(field => field.field === 'brands' && field.bytes.length > 1024);
  const tree = expected[treeIndex]?.bytes;
  const prefix = tree ? digests.get(tree) : undefined;
  const reusable = prefix && prefix.prefix.length === treeIndex + 1 && prefix.prefix.every(
    ({ bytes }, index) => bytes === expected[index].bytes || bytes.equals(expected[index].bytes));
  const hash = reusable ? prefix.state.copy() : createHash('sha1');
  let size = reusable ? prefix.size : 0;
  for (let i = reusable ? treeIndex + 1 : 0; i < expected.length; i++) {
    hash.update(expected[i].bytes);
    size += expected[i].bytes.length;
    if (i === treeIndex) digests.set(tree, { prefix: expected.slice(0, i + 1), state: hash.copy(), size });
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

// Inspect the same files we build. The filesystem fixture has its own map,
// so releaseSources cannot mutate the build inputs.
let inspected: ReturnType<typeof createKnowledgeSnapshot> | undefined;
test('开发快照只包含已索引资料，路径不会暴露本机文件或原始说明书', () => {
  const snapshot = inspected = createKnowledgeSnapshot();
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
  const knowledge = inspected ?? createKnowledgeSnapshot();
  inspected = undefined;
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
    // Build the browser's lexical index only after the last catalog read.
    // The server and the browser still use separate processes or V8 isolates.
    const requests = ['5E-1004', '不存在的型号'].map(model => ({
      messages: [{ role: 'user', content: '发动机无法启动' }], machineType: '拖拉机', brand: '约翰迪尔', model,
    }));
    const cells = [
      ["约翰迪尔","6110R","约翰迪尔 6110R，随车手册 OMAL225902 L1，两段式前桥 730，固定式挡泥板，前胎 10.5/80-18-R4，SRI 425，前轮距 176 厘米，挡泥板位置表列多少？","KB-JD-6R-OMAL225902-L1-RIM-FND-P428-001-POS"],
      ["约翰迪尔","6155R","约翰迪尔 6155R OMAL218255 三段式前桥版本2 755 固定式挡泥板 前胎 16.9R30 -R2 SRI 725 前轮距 1569 mm 的转向限位螺钉长度是多少？","KB-JD-OMAL218255-OMV-FS-OULXA64-0003DFA-S20161018-T1-R4-C6"],
      ["约翰迪尔","7210R","约翰迪尔 7210R，随车手册 OMRE340554，整机序列号 080001，仪表报码 ECU 000110.15 是什么意思？","KB-JD-OMRE340554-OMV-DC-TO84419-0000248-S20131009-T1-R34"],
      ["约翰迪尔","7210R","约翰迪尔 7210R，随车手册 OMRE340554，整机序列号 080001，仪表报码 AIC 000158.04 是什么意思？","KB-JD-OMRE340554-OMV-DC-TO84419-0000240-S20131009-T1-R2"],
      ["约翰迪尔","6215R","约翰迪尔 6215R OMAL218255 前驱动桥 后胎 18.4R46 -R2 配前胎 16.9R30 -R2 的 SRI 和载荷标记是多少？","KB-JD-OMAL218255-OMV-TC-OULXA64-0003539-S20150723-T4-R7-C1"],
      ["约翰迪尔","5038D","约翰迪尔 5038D 随车手册 OMSJ13644 故障表里，发动机没劲跟燃油滤清器堵塞有关系吗？","KB-JD-OMRE340554-OMV-TS-TO84419-0000234-S20161114-T6-R4-C2"],
      ["约翰迪尔","5055E","约翰迪尔 5055E OMSJ10070 电子手册 2WD 14.9x28 后胎 2400 rpm 前进 A1 挡理论车速是多少？","KB-JD-OMSJ10070-OMV-GS-RP90046-0000862-S20120102-T1-R3-C2"],
      ["约翰迪尔","5083E","约翰迪尔 5083E OMSJ15763 电子手册 PowrReverser 18.4R30 1442 R1 后胎 1600 rpm 前进 A1 挡理论车速是多少？","KB-JD-OMSU41692-OMV-GS-JZ81662-0000BC4-S20120504-T1-R3-C2-N1600"],
      ["约翰迪尔","5075GV","约翰迪尔 5075GV OMER441477 电子手册 F5C 24/12 SRI 525 mm 2300 rpm 最大倒车理论车速是多少？","KB-JD-OMER441477-OMV-GS-OULXBER-00024F8-S20141104-T7-R31-C12"],
      ["约翰迪尔","6215R","约翰迪尔 6215R OMAL218255 电子手册 二段式前桥 8 位标准轮辋 16.9R30 交付时 前轮距是多少？","KB-JD-OMAL218255-OMV-WD-OULXA64-0003753-S20160317-T1-R10-C3"],
      ["约翰迪尔","6110M","约翰迪尔 6110M OMAL219592 电子手册 法兰后桥 16 位普通轮辋 13.6-46 -R2 位置 9 后轮距是多少？","KB-JD-OMAL219420-OMV-WD-OULXA64-000393D-S20150812-T1-R85-C3"],
      ["约翰迪尔","6110M","约翰迪尔 6110M OMAL219592 电子手册 前轮第42组单胎 290/90R38 指数138 整桥轴荷 1814 kg 表列胎压是多少？","KB-JD-OMAL218255-OMV-AX-OULXA64-0002890-S20141203-T1-R6-C2"],
      ["约翰迪尔","6110R","约翰迪尔 6110R OMAL219420 电子手册 前轮第42组单胎 290/90R38 指数138 整桥轴荷 1814 kg 表列胎压是多少？","KB-JD-OMAL218255-OMV-AX-OULXA64-0002890-S20141203-T1-R6-C2"],
      ["约翰迪尔","7130","约翰迪尔 7130 OMAL171429 电子手册 后轮第46组双胎 480/80R42 151A8 整桥轴荷 10900 kg 表列胎压是多少？","KB-JD-OMAL171429-OMV-AX-BB92646-0000261-S20061219-T1-R24-C6"],
      ["约翰迪尔","7130","约翰迪尔 7130 OMAL171429 电子手册 Premium PowrQuad Plus 16/16 30 km/h 版 18.4R38 轮胎 差速比 51/9 2300 rpm 普通A1 挡理论车速是多少？","KB-JD-OMAL171429-OMV-GS-OU12401-00014BA-S20060910-T1-R4-C3"],
      ["约翰迪尔","6230","约翰迪尔 6230 OMAL179798 电子手册 PowrQuad 24/24 40 km/h 版 18.4R38 轮胎 差速比 51/9 2300 rpm 普通FR4 挡理论车速是多少？","KB-JD-OMAL179798-OMV-GS-OULXE59-001097D-S20081129-T1-R51-C3"],
      ["约翰迪尔","7220","约翰迪尔 7220，随车手册 OMAR224650，仪表报码 BCU 302003.31 是什么意思？","KB-JD-OMAR224650-OMV-DC-OURX986-000007F-S1-T4-R8"],
      ["约翰迪尔","9330","约翰迪尔 9330，随车手册 OMAR283044，实车配备 后部悬挂，仪表报码 HCU 521001.06 是什么意思？","KB-JD-OMAR283044-OMV-DC-RW29387-0000489-S1-T2-R17"],
      ["约翰迪尔","5E-1000","约翰迪尔 5E-1000 OMSJ34997 D0 的燃油箱容量是多少？","KB-JD-5E-OMSJ34997-D0-SPEC-P146-022"],
      ["约翰迪尔","JD1404-A","约翰迪尔 JD1404-A 整机号 512911 发动机 6068 OMSU54855 L1 的燃油箱容量是多少？","KB-JD-6B-OMSU54855-L1-SPEC-P173-034"],
      ["约翰迪尔","5325N","约翰迪尔 5325N OMRE224589 电子手册 PowrReverser Hi/Lo 2400 rpm 12.4-24 R1 轮胎 C4H 挡倒车车速是多少？","KB-JD-OMRE224589-OMV-GT-OUMX005-0001AB4-S1-T2-R26-C4-N2400"],
      ["约翰迪尔","7610","约翰迪尔 7610 整机号 30001 OMAR172268 电子手册 后轮子午线单胎 18.4R42 148A8 2星 整桥轴荷 3180 kg 表列胎压是多少？","KB-JD-OMAR172268-OMV-AX-RF30435-2436-S1-T2-R5-C3"],
      ["约翰迪尔","6520","约翰迪尔 6520，随车手册 OMAL152775，仪表报码 ECU 000028.03 是什么意思？","KB-JD-OMAL152775-OMV-DC-OU12401-0000B32-S1-T2-R2"],
      ["约翰迪尔","6020","约翰迪尔 6020，随车手册 OMAL161979，整机号 398791，仪表报码 ECU 000028.03 是什么意思？","KB-JD-OMAL152760-OMV-DC-OU12401-00103FB-S1-T2-R2"],
      ["约翰迪尔","9100","约翰迪尔 9100 整机号 40001 OMAR177989 电子手册 PowrSync 24挡 2100 rpm 18.4-46 轮胎 A1LO 挡前进车速是多少？","KB-JD-OMAR177989-OMV-GT-RX15494-387-S1-T2-R8-C6"],
      ["约翰迪尔","5065E","约翰迪尔 5065E OMRE274654 电子手册 原厂车速表 2400 rpm 16.9×28 轮胎 CR 挡倒车车速是多少？","KB-JD-OMRE274654-OMV-GT-SA61034-000025F-S1-T8-R15-C2"],
      ["约翰迪尔","6405","约翰迪尔 6405 整机号 265203 OMAL153481 电子手册 SyncroPlus 12/4 18.4-34 轮胎 2300 rpm 普通A1 挡理论车速是多少？","KB-JD-OMAL153481-OMV-GS-OU12401-88-S1-T2-R4-C3"],
      ["约翰迪尔","5210","约翰迪尔 5210 OMRE71736 电子手册 PowrReverser 19.5L-24 R4 轮胎 2400 rpm 普通CR4 挡理论车速是多少？","KB-JD-OMRE71736-OMV-GS-OUO1032-1418-S1-T110-R7-C3"],
      ["约翰迪尔","9100","约翰迪尔 9100 整机号 40001 OMAR177989 电子手册 单胎 710/70R38 166A8 整桥轴荷 4535 kg 表列胎压是多少？","KB-JD-OMAR177989-OMV-AX-RF30435-2146-S1-T2-R5-C2"],
      ["约翰迪尔","9330","约翰迪尔 9330 OMAR283044 电子手册 第48组双胎 710/70R42 173A8 整桥轴荷 15875 kg 表列胎压是多少？","KB-JD-OMAR283044-OMV-AX-RW29387-00005BC-S1-T2-R49-C7"],
      ["约翰迪尔","6E-1004 (G4)","约翰迪尔 6E-1004 (G4) OMTR115296 D6 选项 I SRI 750 前进常规挡 A1 表速多少？","KB-JD-6E-OMTR115296-D6-SRI-P194-0001"],
      ["约翰迪尔","JD954","约翰迪尔 JD954 整机号 512125 OMSU54855 L1 选项 2 30K 后胎 16.9-34 前进常规挡 A1 挡车速多少？","KB-JD-6B-OMSU54855-L1-SPD-P175-001"],
      ["约翰迪尔","5E-1000","约翰迪尔 5E-1000 OMSJ34997 D0 12F/4R 后胎 16.9-34 A1 挡行驶速度是多少？","KB-JD-5E-OMSJ34997-D0-SPD-P149-001"],
      ["东方红","LF804S","东方红 LF804S 2017 年 1 月版 LL1 挡理论车速多少？","KB-YTO-LF-1701-SPEED-LL1-LF804S"],
    ] as const;
    const start = requests.length;
    for (const [brand, model, content] of cells) {
      requests.push({ messages: [{ role: 'user', content }], machineType: '拖拉机', brand, model });
    }
    const { previewFetch, inputsRead, verifyCatalog, verifyChat, close } =
      previewRuntime(pathToFileURL(path.join(directory, 'api.mjs')).href, partCount);
    let stopped = false;
    t.after(async () => { if (!stopped) await close(); });
    assert.ok(statSync(path.join(directory, 'api.mjs')).size < 2_000_000, 'the API module carries code and loads its data separately');
    let snapshotRequests = 0;
    const snapshotFetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
      assert.match(url, /\/knowledge-snapshot(?:-[^/]+)?\.bin$/);
      const file = fileURLToPath(url);
      assert.equal(path.dirname(file), directory);
      assert.match(path.basename(file), /^knowledge-snapshot(?:-[^/]+)?\.bin$/);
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
      // Overlap independent readers, never share the snapshot or the oracle.
      // Race with the requests so a bad input or wrong part count still fails.
      const pending = Promise.all([previewFetch(catalogRequest), previewFetch(catalogRequest)]);
      await Promise.race([pending, inputsRead]);
      loadKnowledgeCatalog();
      const responses = await pending;
      assert.deepEqual(responses.map(response => response.status), [404, 404]);
      assert.equal(snapshotRequests, partCount + 1, 'concurrent retries share one snapshot load');
    } finally {
      snapshotFetch.mock.restore();
      snapshotFetch.mock.resetCalls();
    }
    // A mismatch at the worker boundary must reject the request.
    await assert.rejects(verifyCatalog('/api/knowledge/catalog', [
      { field: 'wrong-prefix', bytes: Buffer.from('!') },
    ]), /wrong-prefix at byte 0/);
    const catalog = getKnowledgeCatalog();
    assert.match(catalog.kbVersion!, /^20\d{2}\.\d{2}\.\d+$/);
    const baseFields = new Map(Object.entries(catalog).filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, { value, bytes: expectedBytes(value) }]));
    // Use the canonical service result as an independent oracle for BOTH wire
    // encoders. Reuse expected bytes only for unchanged snapshot fields.
    function expectedFields(selection: KnowledgeCatalog): ExpectedField[] {
      const parts: ExpectedField[] = [];
      for (const [field, value] of Object.entries(selection)) {
        if (value === undefined) continue;
        const base = baseFields.get(field);
        parts.push({ field, bytes: Buffer.from((parts.length ? ',' : '{') + JSON.stringify(field) + ':') });
        if (field === 'selected' && selection.selected && selection.selected.entries.length > 512) {
          // Independent oracle: split the enclosing JSON on the unique empty
          // entries array, then compare every row. Page boundaries deliberately
          // differ from the two wire encoders. Shared bytes avoid a 200+ MB
          // postMessage copy on large multi-edition models.
          const shell = JSON.stringify({ ...selection.selected, entries: [] }).split('"entries":[]');
          assert.equal(shell.length, 2);
          parts.push({ field, bytes: Buffer.from(shell[0] + '"entries":[') });
          const entries = selection.selected.entries;
          for (let i = 0; i < entries.length; i += 257) {
            const text = entries.slice(i, i + 257).map(row => JSON.stringify(row)).join(',');
            parts.push({ field, bytes: sharedText((i ? ',' : '') + text) });
          }
          parts.push({ field, bytes: Buffer.from(']' + shell[1]) });
        } else {
          parts.push({ field, bytes: base && base.value === value ? base.bytes : expectedBytes(value) });
        }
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
          method === 'GET'
            ? previewFetch(url).then((response: Response) => assertCatalogBody(response, expected, 'preview ' + url))
            : verifyCatalog(url, expected),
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
          if (++coverage.models % 500 === 0) {
            console.log('[catalog] verified %d models, %d MiB peak', coverage.models, Math.round(process.resourceUsage().maxRSS / 1024));
          }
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
        { brand: '约翰迪尔', model: '6130M', evidencePage: '1' },
        { brand: '约翰迪尔', model: '6130M', evidencePage: '999999' },
        { brand: '东方红', model: 'LF804S', evidencePage: '1', evidenceQuery: 'KB-YTO-LF-MANUAL-007' },
        { collection: 'all' as const }, { collection: 'learning' as const, q: 'TK-6000' },
        { collection: 'archive' as const, q: 'KB-YTO-LF-MANUAL-007' }, { collection: 'learning' as const, page: '300' },
        { collection: 'learning' as const, kind: 'general' as const, topic: '冷却与热管理' },
        { collection: 'learning' as const, kind: 'terminology' as const, topic: '农业机械与设备' },
        { collection: 'archive' as const, kind: 'archive' as const, entryType: '维护/故障知识' },
      ]) await assertCatalogSelection(filters);
      for (const query of ['evidencePage=0', 'evidencePage=1', 'evidenceQuery=text',
        'model=5E', 'brand=a&brand=b', 'configuration=unknown', 'collection=unknown', 'kind=unknown',
        'kind=general&kind=archive', 'topic=', 'page=0', 'page=1.5', 'page=1&page=2']) await assertCatalogError(query, 400);
      await assertCatalogError('brand=unknown&model=unknown', 404);
      await assertCatalogError('symptom=unknown', 404);
      t.diagnostic(JSON.stringify({ snapshot: catalog.snapshotSha256, totals: catalog.totals, coverage,
        componentKinds: testedComponents.size, partKinds: testedParts.size, previewBytes, httpGetBytes, httpHeadChecks }));
    } finally {
      baseFields.clear();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    // The user can move from the catalog to chat without loading the data a
    // second time. Keep this browser in an independent worker. During chat no
    // additional local asset read may bypass the verified initial fetch.
    const reload = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected snapshot reload during chat'); });
    const { answers, health } = await verifyChat(requests);
    assert.equal(reload.mock.callCount(), 0);
    reload.mock.restore();
    assert.equal(answers.length, requests.length);
    for (const [index, [, , question, entryId]] of cells.entries()) {
      assert.equal(answers[start + index].knowledgeSources[0]?.entryId, entryId, question);
    }
    // Compare against the real service on its own isolated server snapshot.
    // Reuse only the server's validated, immutable generation. The browser
    // worker is gone before the server creates its ranking index.
    await close();
    stopped = true;
    const baseline: ChatResponse[] = transported(await offlineAnswers(requests));
    assert.equal(baseline.length, requests.length);
    for (const [index, expected] of baseline.entries()) {
      const actual = answers[index];
      assert.ok(expected.diagnosticReply);
      assert.doesNotMatch(actual.diagnosticReply.understanding, /本次没有调用外部 AI/);
      assert.equal(actual.coordination.effectiveMode, 'knowledge_only');
      assert.deepEqual(responseWithoutTimings(actual), responseWithoutTimings(expected));
      assert.equal(actual.provider, 'knowledge-base');
    }
    assert.equal(health.knowledge.archivedEntries, catalog.totals.archivedEntries);
    assert.equal(health.knowledge.totalEntries, catalog.totals.entries);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
