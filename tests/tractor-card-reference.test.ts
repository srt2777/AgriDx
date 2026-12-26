import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { archiveEntryFiles } from '../server/knowledge/archive-index.mjs';
import path from 'node:path';
import release from '../shared/card-archive-release.json';
import scopeTokens from '../shared/tractor-card-scope-tokens.json';
import assert from 'node:assert/strict';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { buildCardCatalog, cardDirectory, supplementDirectory, emitCardIndex } from '../scripts/lib/card-archive.mjs';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase } from '../server/knowledge/retriever';
import { tractorCards } from '../server/knowledge/card-archive';
import { cardLookupReply, createCardArchive, cardModelTokens } from '../shared/card-reference';

const id = 'KB-BRANSON-20R-180';
const query = '3120R 的空气滤清器如何保养？';
const chat = createDiagnosticService({hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected provider call'); }},
  {cardArchive: tractorCards, config: {logDecisions:false}});

let testCatalog: ReturnType<typeof buildCardCatalog> | undefined;
function referenceDocuments() {
  return testCatalog ??= buildCardCatalog(process.cwd());
}

test('all active candidate IDs have a unique Markdown heading; canonical and retired cards stay in their original paths', async () => {
  const catalog = await referenceDocuments();
  const expectedTokens = new Set(catalog.flatMap(cardModelTokens));
  assert.deepEqual(scopeTokens, [...expectedTokens].sort());
  const ids = new Set(catalog.flatMap(doc => doc.cards.map(row => row[0])));
  const review = await readFile(path.join(cardDirectory, '..', '条目审阅.jsonl'), 'utf8');
  const expectedIds = new Set(review.trim().split(/\r?\n/).map(line => JSON.parse(line) as { 编号: string; 处置: string })
    .filter(row => ['待审新增候选', '已审资料归档'].includes(row.处置)).map(row => row.编号));
  const supplemental = path.join(supplementDirectory, '..', '附件元数据');
  const newIds = new Set<string>();
  const files = await readdir(supplemental);
  assert.equal(files.length,120);
  for (const f of files) {
    for (const line of (await readFile(path.join(supplemental,f),'utf8')).trim().split(/\r?\n/)) {
      const row = JSON.parse(line);
      assert.equal(row.usage,'reference-only');
      assert.ok(!expectedIds.has(row.entry_id));
      newIds.add(row.entry_id);
      expectedIds.add(row.entry_id);
    }
  }
  assert.equal(newIds.size,43470);
  const updateIds = new Set<string>();
  const retired: string[] = [];
  for (const update of release.updates) {
    const root = path.dirname(update.directory);
    const folder = path.join(root,'附件元数据');
    for (const name of await readdir(folder)) {
      for (const line of (await readFile(path.join(folder,name),'utf8')).trim().split(/\r?\n/)) {
        const row = JSON.parse(line);
        assert.equal(row.usage,'reference-only');
        assert.ok(!expectedIds.has(row.entry_id));
        updateIds.add(row.entry_id);
        expectedIds.add(row.entry_id);
      }
    }
    retired.push(...JSON.parse(await readFile(path.join(root,'正式同号.json'),'utf8')));
  }
  assert.equal(updateIds.size,18416);
  // Independent of the release's exclusion list. Fail CI on a future promotion left in the reference catalog.
  const base = path.resolve(supplementDirectory, '../../..');
  const removed: string[] = [];
  for (const file of archiveEntryFiles(base)) {
    const rows = createInterface({input:createReadStream(path.join(base,file), 'utf8'), crlfDelay:Infinity});
    for await (const raw of rows) {
      if (!raw.trim()) continue;
      const key = JSON.parse(raw).entry_id;
      if (expectedIds.delete(key)) removed.push(key);
    }
  }
  const promoted = JSON.parse(await readFile(path.join(supplementDirectory,'..','正式同号.json'),'utf8')) as string[];
  assert.deepEqual(removed.sort(), promoted.concat(retired).sort());
  assert.equal(removed.filter(key=>!newIds.has(key) && !updateIds.has(key)).length,23);
  assert.equal(ids.size,catalog.reduce((sum,d)=>sum+d.cards.length,0));
  assert.equal(ids.size,65895 + updateIds.size - removed.filter(key=>newIds.has(key) || updateIds.has(key)).length);
  assert.ok(!ids.has('KB-JD-3010-OMR28873R-060'));
  assert.deepEqual(ids, expectedIds);
  assert.ok(!ids.has('KB-JD-6R-719'));
  assert.ok(ids.has('KB-JD-6R-529'));
  assert.ok(ids.has(id));
  assert.ok(!ids.has('KB-JD-3025D-3035D-3043D-002'));
  assert.ok(!ids.has('KB-JD-8RG4-OMTA30801-G3-CN-100'));
});

test('agent tools discover by topic, read by exact ID and validate source identity',async () => {
  // As in createServerRuntime, initialize the formal snapshot before
  // starting the timer for an individual tool call. Keep the timeout intact.
  loadKnowledgeBase();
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
  const catalog = await referenceDocuments();
  const parts = new Map<string,string>();
  emitCardIndex(catalog, (name,text) => parts.set(name+'.gz',text));
  const directory = JSON.parse(parts.get('catalog.json.gz')!) as { count: number; cards: string[]; part: number; filename: string }[];
  assert.equal(directory.length, catalog.length);
  assert.ok(directory.every(doc => doc.cards.length === 0 && doc.count > 0 && parts.has('titles-' + doc.part + '.json.gz')));
  assert.ok(gzipSync(parts.get('catalog.json.gz')!).length * 10 < gzipSync(JSON.stringify(catalog)).length);
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const name = String(url).split('/').pop()!;
    if (parts.has(name)) {
      requested.push(name);
      return new Response(gzipSync(parts.get(name)!));
    }
    if (name === 'kubota-m7040su-m7040sud-operators-manual.md.gz') {
      requested.push(name);
      return new Response(gzipSync(await readFile(path.join(release.updates[0].directory,name.slice(0,-3)))));
    }
    if (name === 'branson-20r.md.gz') {
      requested.push(name);
      return new Response(gzipSync(await readFile(path.join(cardDirectory,name.slice(0,-3)))));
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
    assert.deepEqual(requested,['catalog.json.gz','titles-0.json.gz','branson-20r.md.gz']);
    const { previewTractorCards } = await import('../src/dev-preview/reference-cards');
    const start = requested.length;
    const question = 'M7040SU 要怎么换机油？';
    assert.deepEqual(await previewTractorCards.search(question), await tractorCards.search(question));
    assert.equal(requested.length-start, 2);
    assert.match(requested[start], /^titles-\d+\.json\.gz$/);
    assert.match(requested[start+1], /^kubota-m7040su-m7040sud-/);
    const [held] = await previewTractorCards.search('KB-KUBOTA-M7040SU-M7040SUD-OM-016');
    assert.match(held.title, /原卡待核对/);
    assert.equal(requested.length-start, 2);
  } finally {
    if (previous === undefined) delete host.__AGRIDX_DEV_PREVIEW__;
    else host.__AGRIDX_DEV_PREVIEW__ = previous;
  }
});

test('dated reference cards preserve the book and common conditions without lending authority to an OCR row', async () => {
  const [oil] = await tractorCards.search('M7040SU 要怎么换机油？');
  assert.equal(oil.entryId, 'KB-KUBOTA-M7040SU-M7040SUD-OM-080');
  assert.equal(oil.citation.sourceId, 'SRC-KB-M7040SU-3C34199711');
  assert.match(oil.citation.source, /\/fb4d715c669d0f8f464924437691147d7ebe09fa\/.+20261226_知识卡增补\/.+#L406$/);
  assert.match(oil.citation.locator, /PDF物理第80页/);
  assert.match(oil.citation.scopeBoundary ?? '', /M7040SU.*M7040SUD/);
  assert.doesNotMatch(oil.body, /本段沿用全册共同条件|^## /m);
  assert.equal(oil.citation.diagnosticEvidence, false);
  assert.equal(oil.citation.usage, 'reference-only');
  assert.equal(oil.citation.referenceVerification, 'pending');
  assert.equal((await tractorCards.search('M7040SUD 水温'))[0]?.entryId, 'KB-KUBOTA-M7040SU-M7040SUD-OM-041');
  assert.equal((await tractorCards.search('M7040SUD 冷却液温度'))[0]?.entryId, 'KB-KUBOTA-M7040SU-M7040SUD-OM-041');
  for (const q of ['M7040SUD-1 电瓶', '2026R 液压', '2025R E2 RS000003 液压', '2025R J4 NP000058 液压',
    '2025R NP000000 液压', '2025R OMTR139957 E2 液压', '2025R J7 液压']) {
    assert.deepEqual(await tractorCards.search(q), [], q);
  }
  for (const [q, source] of [
    ['2025R J4 液压', 'SRC-JD-2025R-OMTR139957-J4-EXPORT'],
    ['2025R RS123456 液压', 'SRC-JD-2025R-OMTR139957-J4-EXPORT'],
    ['2025R OMTR122882 液压', 'SRC-JD-2025R-OMTR122882-E2-EXPORT'],
    ['2025R NP000001 液压', 'SRC-JD-2025R-OMTR122882-E2-EXPORT'],
  ]) {
    const results = await tractorCards.search(q);
    assert.ok(results.length && results.every(row => row.citation.sourceId === source), q);
  }
  for (const key of ['KB-JD-2025R-OMTR139957-132', 'KB-JD-2025R-OM-131', 'KB-KUBOTA-M7040SU-M7040SUD-OM-016']) {
    const [row] = await tractorCards.search(key);
    assert.equal(row.entryId, key);
    assert.match(row.title, /原卡待核对/);
    assert.equal(row.citation.diagnosticEvidence, false);
    assert.doesNotMatch(row.body, /12\.8|13\.6|适用条件：|贴花/);
  }
});

test('supplemental lookups preserve model boundaries, use English headings and never supply repair evidence',async () => {
  const english = await tractorCards.search('MT225E 空气滤清器');
  assert.ok(english.some(row=>row.entryId==='KB-LS-MT225E-MT225HE-OM-157'));
  for (const row of english) {
    assert.equal(row.citation.usage,'reference-only');
    assert.equal(row.citation.diagnosticEvidence,false);
    assert.match(row.citation.source,/补充知识卡\/ls-mt225e-mt225he-operators-manual\.md#L\d+$/);
    assert.match(row.citation.locator,/157|165|173/);
    assert.doesNotMatch(row.body,/^##/m);
  }
  const exact = (await tractorCards.search('kb-ls-mt225e-mt225he-om-157'))[0];
  assert.match(exact.title,/air cleaner/i);
  assert.equal(exact.citation.sourceId,'SRC-LS-MT225E-MT225HE-OM');
  const digits = await tractorCards.search('12H293');
  assert.ok(digits.length > 0);
  assert.ok(digits.every(r=>/^件号 12H 293(?!\d)/.test(r.title)));
  assert.deepEqual(await tractorCards.search('12H 293'), digits);
  assert.deepEqual(await tractorCards.search('沃得 WF1404-2 液压'), []);
  assert.deepEqual(await tractorCards.search('空气滤清器',undefined,{brand:'LS',model:'MT225E-8'}), []);
  for (const card of await tractorCards.search('芬特 936 电气')) assert.doesNotMatch(card.entryId,/900VARIO-COM3-WS/);
  assert.deepEqual(await tractorCards.search('电气',undefined,{brand:'Case',model:'580SR'}),[]);
  assert.deepEqual(await tractorCards.search('KB-JD-3010-OMR28873R-060'),[]);
  assert.deepEqual(await tractorCards.search('KB-JD-3025D-3035D-3043D-002'),[]);
});

test('held cards return traceable warnings without reading risky text or leaking an adjacent excluded card',async () => {
  const q = 'KB-DONGFENG-ZB75C-OM-007';
  const reply = await cardLookupReply('查知识卡 '+q,tractorCards);
  assert.equal(reply?.knowledgeSources[0]?.entryId,q);
  assert.equal(reply?.knowledgeSources[0]?.diagnosticEvidence,false);
  assert.match(reply!.choices[0].message.content,/待核对/);
  assert.doesNotMatch(JSON.stringify(reply),/25\s*L|变速箱|10\s*L|前差速器/);
  let reads = 0;
  const archive = createCardArchive(async()=>[{filename:'one.md',title:'TS300',cards:[
    ['KB-ONE','机油',1,{group:'B01'}],['KB-TWO','机油',5,{group:'B01'}],['KB-THREE','机油',7,{hold:'条件冲突'}],
  ]}],async()=>{reads++; return '## KB-ONE｜机油\n第一项\n## KB-MOVED｜漏出\n错误项\n## KB-TWO｜机油\n第二项\n## KB-THREE｜机油\n异常项';});
  const matches = await archive.search('机油');
  assert.deepEqual(matches.map(m=>m.body),['第一项']);
  assert.equal((await archive.search('KB-TWO'))[0].body,'第二项');
  const hold = await archive.search('KB-THREE');
  assert.equal(reads,2);
  assert.match(hold[0].title,/条件冲突/);
  assert.doesNotMatch(JSON.stringify(hold),/异常项/);
});

test('both extended books keep their full pre-merge text, source checksums and independent page reviews', async () => {
  const { createHash } = await import('node:crypto');
  const base = path.resolve(supplementDirectory, '../../..');
  const sources = JSON.parse(await readFile(path.join(base,'sources.json'),'utf8'));
  const receipts = [
    ['SRC-WD-WF1404-1804-2022', '72b26175b22477d66423154bfab3e045fb2b394cbc985cd41282e29c4b5680d8',
      'KB-WODE-WF1404-1804-UM-066-1FSL-435', '210ca298e38065817b233358a653115037f5d23d0ff62766e0f0e738fe62fa89', [25,26]],
    ['SRC-DONGFENG-ZB75C-AU-201311-EN', '620c4ae8e123a2d0bd94abe015fd90eec222d846f5b04b31d83ff5f62678595b',
      'KB-DONGFENG-ZB75C-OM-005', '4243ab593563e9e66b88f305db8673fce582f45c5bc063746852a4faef9988b1', [7,27,28,34,35,36]],
  ] as const;
  for (const [id, digest, first, prefix, pages] of receipts) {
    const source = sources.find((row: {source_id:string}) => row.source_id === id);
    assert.equal(source.manual_sha256, digest);
    const filename = id.startsWith('SRC-WD-') ? '增补2000_WDWF22_20261015.md' : '东风-ZB75c-澳大利亚版底盘与电气故障.md';
    const card = (await readFile(path.join(base, '机型知识卡',filename), 'utf8')).replace(/\r\n/g, '\n');
    const marker = '\n## ' + first + '｜';
    assert.equal(card.split(marker).length, 2);
    assert.equal(createHash('sha256').update(card.split(marker)[0]).digest('hex'), prefix);
    for (const page of pages) {
      assert.ok(source.verified_pdf_pages[page]);
      if (id.startsWith('SRC-WD-')) assert.equal(source.verified_pdf_pages[page],
        '2026-12-23增核：第二章主要配套农机具，按行及共用栏核对，存疑项另列。');
    }
  }
});

test('one scoped formal paragraph is cited in full, never replaced by its supplemental copy', async () => {
  const ask = (brand: string, model: string, content: string) => chat({ brand, model, diagnosisMode: 'auto',
    machineType: '拖拉机', history: [{ role: 'user', content }] });
  const ls = '美国版 52121611/19，';
  for (const [model, power, other] of [['MT122','16.0 kW','18.4 kW'], ['MT125','18.4 kW','16.0 kW']]) {
    const result = await ask('LS', model, ls + '这台发动机的额定功率是多少？');
    assert.equal(result.knowledgeSources.length,1);
    const source = result.knowledgeSources[0];
    assert.equal(source.entryId, 'KB-LS-MT122-MT125-OM-192-' + model + '-POWER');
    assert.equal(source.sourceId,'SRC-LS-MT122-MT125-OPERATORS-MANUAL');
    assert.match(source.locator!, /PDF物理第192页/);
    const text = result.choices[0].message.content;
    assert.ok(text.includes(power) && text.includes('3000 r/min') && !text.includes(other));
    assert.ok(result.diagnosticReply?.sourceNote.endsWith(' ' + source.entryId));
    assert.equal(result.diagnosticReply?.supportLevel,'reference_only');
  }
  const exercise = await ask('东风','ZB75c','澳大利亚版，差速锁在转弯时能用吗？');
  assert.match(exercise.choices[0].message.content, /转弯时禁止接合差速锁/);
  const table = await ask('沃得','WF1404-3','国三 86 页本，1LF-435 耕深多少？');
  assert.match(table.choices[0].message.content, /22–28 cm。.*\n仅限沃得国三 WF 七机型 86 页本.*排除国四及 82 页本。.*\n.*序列号覆盖待核实/);
  assert.equal(table.knowledgeSources[0].entryId,'KB-WODE-WF1404-1804-UM-066-1LF-435');
  assert.deepEqual(table.coordination?.directEligibleIds, []);
  for (const q of ['国三 82 页本，1LF-435 耕深多少', '国四 86 页本，1LF-435 耕深多少', '国三 86 页本，1LF-435A 耕深多少']) {
    const mismatch = await ask('沃得','WF1404-3',q);
    assert.ok(!mismatch.knowledgeSources.some(row => row.entryId === table.knowledgeSources[0].entryId));
  }
  for (const prefix of ['美国版 52121611/18', '美国版', '日本版 52121611/19']) {
    const wrongBook = await ask('LS','MT125',prefix+'，发动机额定功率多少千瓦？');
    assert.doesNotMatch(wrongBook.choices[0].message.content,/18\.4 kW/);
  }
});

test('ordinary assembly uses pitch, grade and manual, with a narrow follow-up and no default torque', async () => {
  const machine = { brand:'LS', model:'MT122', machineType:'拖拉机', diagnosisMode:'auto' as const };
  const user = (content:string) => ({ role:'user' as const, content });
  const question = user('美国版52121611/19，普通装配 M12×1.25 这螺栓的扭矩是多少？');
  const first = await chat({...machine, history:[question]});
  assert.match(first.choices[0].message.content,/强度等级是多少/);
  assert.doesNotMatch(first.choices[0].message.content,/Re-use|Permanent/);
  const follow = (text:string) => chat({...machine,history:[question,
    {role:'assistant',content:first.choices[0].message.content},user(text)]});
  const answer = await follow('8.8级');
  assert.match(answer.choices[0].message.content,/Re-use 75（56），Permanent 90（67），Maximum 100（74）.*不得当作默认紧固值/);
  assert.equal(answer.knowledgeSources[0].entryId,'KB-LS-MT122-MT125-OM-132-M12X1D25-G8D8');
  for (const term of ['不知道', 'MT125 8.8级', '10.8级', '刹车失灵了，8.8级']) {
    const bad = await follow(term);
    assert.doesNotMatch(bad.choices[0].message.content,/Re-use \d/);
    if (term.includes('刹车')) assert.equal(bad.coordination?.route,'safe');
  }
  const safety = await chat({...machine, history:[user('美国版52121611/19，热车能不能直接打开水箱盖？')]});
  assert.equal(safety.coordination?.route,'safe');
  assert.doesNotMatch(safety.choices[0].message.content,/慢慢松盖/);
});
