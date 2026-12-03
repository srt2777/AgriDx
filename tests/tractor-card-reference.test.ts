import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import scopeTokens from '../shared/tractor-card-scope-tokens.json';
import assert from 'node:assert/strict';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { buildCardCatalog, cardDirectory } from '../scripts/lib/card-archive.mjs';
import { createDiagnosticService } from '../server/diagnosis/service';
import { tractorCards } from '../server/knowledge/card-archive';
import { cardLookupReply, createCardArchive } from '../shared/card-reference';

const id = 'KB-BRANSON-20R-180';
const query = '3120R 的空气滤清器如何保养？';
const chat = createDiagnosticService({hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected provider call'); }},
  {cardArchive: tractorCards, config: {logDecisions:false}});

test('all active candidate IDs have a unique Markdown heading; canonical and retired cards stay in their original paths', async () => {
  const catalog = await buildCardCatalog(process.cwd());
  const expectedTokens = new Set(catalog.flatMap(doc =>
    ((doc.title + ' ' + doc.filename.slice(0,-3)).normalize('NFKC').toLowerCase().match(/[a-z0-9]+(?:[.][0-9]+)?/g) ?? [])
      .filter(token => /\d/.test(token))));
  assert.deepEqual(scopeTokens, [...expectedTokens].sort());
  const ids = new Set(catalog.flatMap(doc => doc.cards.map(row => row[0])));
  const review = await readFile(path.join(cardDirectory, '..', '条目审阅.jsonl'), 'utf8');
  const expectedIds = new Set(review.trim().split(/\r?\n/).map(line => JSON.parse(line) as { 编号: string; 处置: string })
    .filter(row => ['待审新增候选', '已审资料归档'].includes(row.处置)).map(row => row.编号));
  assert.deepEqual(ids, expectedIds);
  assert.ok(!ids.has('KB-JD-6R-719'));
  assert.ok(ids.has('KB-JD-6R-529'));
  assert.ok(ids.has(id));
  assert.ok(!ids.has('KB-JD-3025D-3035D-3043D-002'));
  assert.ok(!ids.has('KB-JD-8RG4-OMTA30801-G3-CN-100'));
});

test('agent tools discover by topic, read by exact ID and validate source identity',async () => {
  const executor = new ToolExecutor(buildContextRegistry(undefined, undefined, tractorCards));
  const result = await executor.execute('search_reference_cards', {query});
  assert.ok(result.ok);
  assert.ok(JSON.parse(result.content).entries.some((s: {entryId:string}) => s.entryId === id));
  const full = await executor.execute('get_knowledge_entry',{entryId:id,sourceId:'SRC-BRANSON-20R-OM'});
  assert.ok(full.ok);
  const card=JSON.parse(full.content);
  assert.match(card.content,/空气滤清器/);
  assert.match(card.locator,/125/);
  assert.match(card.scopeBoundary,/3120R/);
  assert.equal(card.diagnosticEvidence,false);
  const wrong=await executor.execute('get_knowledge_entry',{entryId:id,sourceId:'SRC-OTHER'});
  assert.equal(JSON.parse(wrong.content).error,'NOT_FOUND');
});

test('exact and natural chat requests carry stable, reference-only citations and do not change the diagnostic evidence set',async () => {
  const exact=await chat({history:[{role:'user',content:'引用知识条目：'+id}]});
  assert.match(exact.choices[0].message.content,/空气滤清器清洁/);
  assert.match(exact.knowledgeSources[0].source,/branson-20r\.md#L\d+$/);
  const ordinary=await chat({model:'3120R',history:[{role:'user',content:query}]});
  const ref=ordinary.knowledgeSources.find(s=>s.entryId===id)!;
  assert.equal(ref.usage,'reference-only');
  assert.equal(ref.referenceVerification,'pending');
  assert.ok(!ordinary.coordination?.knowledgeIds.includes(id));
  assert.match(ordinary.choices[0].message.content,/KB-BRANSON-20R-180/);
  assert.deepEqual(await tractorCards.search(query,undefined,{model:'LX9999'}),[]);
});

test('missing data yields no fabricated references, a later request may retry, and caller cancellation propagates',async () => {
  let tries=0;
  const archive=createCardArchive(async()=>{ tries++; throw Error('offline'); },async()=>{ throw Error('unexpected read'); });
  assert.deepEqual(await archive.search('水温过高', undefined, {brand:'东方红', model:'LF1504'}), []);
  assert.equal(tries, 0);
  assert.equal((await cardLookupReply('查第二批知识卡：空气滤清器',archive))?.knowledgeSources.length,0);
  await cardLookupReply('查第二批知识卡：空气滤清器',archive);
  assert.equal(tries,2);
  await assert.rejects(cardLookupReply(id,archive,AbortSignal.abort()));
});

test('static chat loads the compressed catalog and only the referenced Markdown document',async t => {
  const { gzipSync } = await import('node:zlib');
  const { requestChatStream } = await import('../src/features/chat/api');
  const catalog = (await buildCardCatalog(process.cwd())).filter(doc => doc.filename === 'branson-20r.md');
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const name = String(url).split('/').pop()!;
    if (name === 'catalog.json.gz') {
      requested.push(name);
      return new Response(gzipSync(JSON.stringify(catalog)));
    }
    if (name === 'branson-20r.md') {
      requested.push(name);
      return new Response(await readFile(cardDirectory + '/' + name,'utf8'));
    }
    return new Response('{}',{status:503});
  });
  const host = globalThis as unknown as Record<string,unknown>;
  const previous = host.__AGRIDX_DEV_PREVIEW__;
  host.__AGRIDX_DEV_PREVIEW__ = true;
  try {
    const reply = await requestChatStream({messages:[{role:'user',content:id}]},new AbortController().signal,'unavailable',()=>{});
    assert.match(reply.content,/空气滤清器清洁/);
    assert.equal(reply.knowledgeSources?.[0].usage,'reference-only');
    assert.deepEqual(requested,['catalog.json.gz','branson-20r.md']);
  } finally {
    if (previous === undefined) delete host.__AGRIDX_DEV_PREVIEW__;
    else host.__AGRIDX_DEV_PREVIEW__ = previous;
  }
});
