import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { manualPageTotals, matchingPageTotals, type Ledger } from '../shared/manual-page-ledger';
import { servePreview } from '../scripts/dev-preview-gateway/worker.js';
import { liveManualIndexUrl, readManualProgress } from '../src/hooks/useLiveManualProgress';

test('手册逐页进度只允许固定的公开文件，查询串、身份与重定向都不透传', async () => {
  const url = 'https://preview.example/knowledge-progress.json';
  const result = await servePreview(new Request(url + '?secret=private', {
    headers: { Cookie: 'private', Authorization: 'Bearer private' },
  }), async (input: string, init: RequestInit) => {
    assert.match(input, /^https:\/\/raw\.githubusercontent\.com\/srt2777\/AgriDx\/dev-preview-built\/knowledge-progress\.json\?t=\d+$/);
    assert.deepEqual(init, { redirect: 'manual' });
    return Response.json({ schema: 1 });
  });
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-type')!, /^application\/json/);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result.json(), { schema: 1 });
  for (const suffix of ['.bak', '/secrets.json', '.js']) {
    assert.equal((await servePreview(new Request(url + suffix), async () => assert.fail())).status, 404);
  }
});

test('开发入口仅使用固定预览产物，不把访客凭据或生产查询转发到GitHub', async () => {
  let seen: { url: string; options: unknown } | undefined;
  const upstream = async (url: string, options: unknown) => {
    seen = { url, options };
    return new Response('<html>preview</html>');
  };
  const response = await servePreview(new Request('https://preview.example/?token=visitor-secret', {
    headers: { Cookie: 'sensitive', Authorization: 'Bearer sensitive' },
  }), upstream);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type')!, /text\/html/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(seen!.url, /^https:\/\/raw.githubusercontent.com\/srt2777\/AgriDx\/dev-preview-built\/index.html\?t=\d+$/);
  assert.deepEqual(seen!.options, { redirect: 'manual' });
  assert.equal(await response.text(), '<html>preview</html>');
});

test('未知路径、密钥路径、编码路径绕过与POST不会产生外部请求', async () => {
  const reject = async () => { throw new Error('Must not request an external URL'); };
  for (const path of ['.env', 'server/.env', 'api/chat', 'assets/%2e%2e%2f.env', 'assets/%5c.env', '%00', 'theme-init.js.map', 'theme-init.js/.env', 'other-init.js']) {
    assert.equal((await servePreview(new Request(`https://preview.example/${path}`), reject)).status, 404);
  }
  assert.equal((await servePreview(new Request('https://preview.example/', { method: 'POST' }), reject)).status, 405);
});

test('首屏依赖的公共初始化脚本可通过开发网关读取，并保持正确MIME与刷新策略', async () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="(\/[^"?]+)"/g)]
    .map(match => match[1]).filter(src => !src.startsWith('/src/'));
  assert.ok(scripts.length > 0, 'The page must have its shared theme initializer.');
  for (const src of scripts) {
    const source = readFileSync(new URL(`../public${src}`, import.meta.url), 'utf8');
    const response = await servePreview(new Request(`https://preview.example${src}`), async (url, options) => {
      assert.match(url, new RegExp(`^https://raw\\.githubusercontent\\.com/srt2777/AgriDx/dev-preview-built/${src.slice(1).replaceAll('.', '\\.')}\\?t=\\d+$`));
      assert.deepEqual(options, { redirect: 'manual' });
      return new Response(source);
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/javascript; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), source);
  }
});

test('JavaScript与GLB使用正确MIME，HEAD和上游失败保留边界', async () => {
  const upstream = async () => new Response('asset');
  assert.match((await servePreview(new Request('https://preview.example/assets/a.js'), upstream)).headers.get('content-type')!, /application\/javascript/);
  assert.equal((await servePreview(new Request('https://preview.example/models/a.glb'), upstream)).headers.get('content-type'), 'model/gltf-binary');
  const head = await servePreview(new Request('https://preview.example/', { method: 'HEAD' }), upstream);
  assert.equal(await head.text(), '');
  assert.equal((await servePreview(new Request('https://preview.example/'), async () => new Response('', { status: 404 }))).status, 404);
  assert.equal((await servePreview(new Request('https://preview.example/'), async () => new Response('', { status: 302 }))).status, 502);
  assert.equal((await servePreview(new Request('https://preview.example/'), async () => { throw new Error('network'); })).status, 502);
});

test('农机工作台的首屏配图可通过开发网关读取', async () => {
  const desk = readFileSync(new URL('../src/pages/ExhibitionPage/FieldDesk.tsx', import.meta.url), 'utf8');
  const src = desk.match(/publicAsset\(['"]([^'"]+\.webp)['"]\)/)?.[1];
  assert.ok(src);
  const image = readFileSync(new URL(`../public/${src}`, import.meta.url));
  const response = await servePreview(new Request(`https://preview.example/${src}`), async url => {
    assert.equal(new URL(url).pathname, `/srt2777/AgriDx/dev-preview-built/${src}`);
    return new Response(image);
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
});


test('站点只携带验收统计，按物理页去重，台账换版后不能沿用旧数字', () => {
  const dir = '../知识库/整理后的知识库/农用拖拉机知识库/采集记录/';
  const read = (file: string) => JSON.parse(readFileSync(new URL(dir + file, import.meta.url), 'utf8'));
  const stats = read('拖拉机手册清点.json');
  const totals = manualPageTotals(read('拖拉机手册逐页进度.json'));
  assert.equal(matchingPageTotals(stats, totals), totals);
  assert.ok(totals.fullySplitPages > 0 && totals.fullySplitPages <= totals.cited + totals.draft);
  assert.equal(matchingPageTotals(stats, { ...totals, observedAt: '2020-01-01' }), undefined);
  assert.equal(matchingPageTotals(stats, { ...totals, cited: totals.cited + 1 }), undefined);
  const fixture: Ledger = { schema: 1, asOf: totals.observedAt, manuals: [
    ['fixture', '品牌', '机型', '手册', '印次', [[2, 0, 7, 0, true], [5, 0, 2, 1], [6, 4, 0, 0]]],
  ] };
  assert.deepEqual(manualPageTotals(fixture), { observedAt: totals.observedAt, pages: 6, cited: 5, draft: 3,
    fullySplitPages: 2, confirmedBlankPages: 1, confirmedDuplicatePages: 0, confirmedSharedContentPages: 0,
    confirmedFooterOnlyPages: 0 });
  assert.throws(() => manualPageTotals({ ...fixture, manuals: [...fixture.manuals, ...fixture.manuals] }), /原件重复/);
  fixture.manuals[0][5].push([7, 0, 0, 0, true]);
  assert.throws(() => manualPageTotals(fixture), /验收/);
});

test('手册目录直连失败、过期、总量变化或返回无效文件时只尝试同源一次，保留校验和取消', async () => {
  const stats = JSON.parse(readFileSync(new URL(
    '../知识库/整理后的知识库/农用拖拉机知识库/采集记录/拖拉机手册清点.json', import.meta.url), 'utf8'));
  const total = stats.wholePhysicalPages + stats.splitPhysicalPages;
  const books = stats.wholeManuals + stats.completeSplitManuals;
  const feed = {
    schema: 1, observedAt: stats.processing.pageLedger.observedAt, stats,
    independent: { pages: 1, candidates: 1 }, granular: { pages: 1, sentences: 1, terms: 1 },
    confirmedBlankPages: 0, indexAsset: 'assets/manual-page-ledger-' + 'd'.repeat(64) + '.json',
  };
  const start = Date.parse(feed.observedAt);
  const get = (request: typeof fetch, signal = new AbortController().signal) =>
    readManualProgress(signal, books, total, start, request);
  const direct = await get(async () => Response.json(feed));
  assert.equal(liveManualIndexUrl(direct), 'https://raw.githubusercontent.com/srt2777/AgriDx/dev-preview-built/' + feed.indexAsset);
  for (const bad of [
    () => { throw new Error('unavailable'); },
    () => new Response(null, { status: 502 }),
    () => new Response('<html />'),
    () => Response.json({ ...feed, observedAt: new Date(start - 1000).toISOString() }),
    () => Response.json({ ...feed, indexAsset: 'https://example.invalid/index.json' }),
    () => Response.json({ ...feed, stats: { ...stats, wholeManuals: stats.wholeManuals + 1 } }),
  ]) {
    const calls: string[] = [];
    const result = await get(async (input, options) => {
      calls.push(String(input));
      assert.equal(options?.redirect, 'error');
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.referrerPolicy, 'no-referrer');
      if (calls.length === 1) return bad();
      return Response.json(feed);
    });
    assert.equal(calls.length, 2);
    assert.match(calls[1], /^\/knowledge-progress\.json\?t=\d+$/);
    assert.equal(liveManualIndexUrl(result), '/' + feed.indexAsset);
  }
  const controller = new AbortController();
  let calls = 0;
  assert.equal(await get(async (_input, init) => {
    calls++;
    controller.abort();
    assert.ok(init?.signal?.aborted);
    return Response.json(feed);
  }, controller.signal), undefined);
  assert.equal(calls, 1);
  assert.equal(await get(async () => Response.json({ ...feed, indexAsset: '/bad.json' })), undefined);
});
