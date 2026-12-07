import { relationJsonChunks } from '../shared/relation-json';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getKnowledgeCatalog } from '../server/knowledge/catalog';
import type { KnowledgeCatalog } from '../shared/knowledge-catalog';
import { buildKnowledgeRelations, pageKnowledgeRelations, readCatalogRelations } from '../server/knowledge/relations';
import { semanticRelations } from '../server/knowledge/relations-semantic';
import { membershipStrength, componentStrength } from '../shared/relation-strength';
import { parseKnowledgeRelations } from '../src/features/knowledge/relations-api';
import { readSemanticReport } from '../scripts/lib/semantic-report.mjs';

test('heuristic membership and shared components remain bounded and deterministic', () => {
  assert.equal(membershipStrength(20,0),0); assert.equal(membershipStrength(0,0),0);
  const roles={symptom:2,cause:1,check:1,action:0,retest:0,tagged:2,untagged:0};
  assert.ok(componentStrength(4,5,roles,roles,.2,.3) <= .2);
  const data=buildKnowledgeRelations(getKnowledgeCatalog());
  assert.ok(data.nodes.length >= 5636); assert.ok(data.nodes.some(id => id.includes('T1254B'))); assert.ok(data.edges.every(e=>Number.isFinite(e.strength) && e.strength>=0 && e.strength<=1));
  assert.ok(!data.nodes.some(id=>id.includes('千寻位置')));
  assert.ok(data.edges.filter(e=>e.type==='membership' && e.evidence.childCount===0).every(e=>e.strength===0));
  assert.deepEqual(buildKnowledgeRelations(getKnowledgeCatalog()),data);
  let bytes = 0; for (const chunk of relationJsonChunks(data)) bytes += Buffer.byteLength(chunk); console.log(`[relations] ${data.nodes.length} nodes, ${data.edges.length} edges, ${bytes} bytes uncompressed`);
  assert.equal(parseKnowledgeRelations(data,new Set(data.nodes)),data);
  const page=pageKnowledgeRelations(data,new URLSearchParams('offset=100&limit=200'));
  assert.deepEqual(page.edges,data.edges.slice(100,300)); assert.equal(page.page?.total,data.edges.length);
  assert.equal(parseKnowledgeRelations(page,new Set(data.nodes)),page);
  const fullWindow = pageKnowledgeRelations(data, new URLSearchParams('offset=42&limit=600'));
  assert.equal([...relationJsonChunks(fullWindow)].join(''), JSON.stringify(fullWindow));
  const emptyWindow = pageKnowledgeRelations(data, new URLSearchParams('offset='+data.edges.length));
  assert.equal([...relationJsonChunks(emptyWindow)].join(''), JSON.stringify(emptyWindow));
  assert.throws(()=>pageKnowledgeRelations(data,new URLSearchParams('limit=10001')),/分页/);
});
test('streamed windows retain cross-model order, same-name part exclusions and exact page totals', () => {
  const counts = { entryCount: 2, faultCount: 0, sourceCount: 1,
    roleCoverage: { symptom: 1, cause: 0, check: 0, action: 0, retest: 0, tagged: 1, untagged: 1 } };
  const model = (id: string) => ({ ...counts, id, name: id, scope: 'exact' as const, machineType: '拖拉机' as const,
    components: [{ ...counts, id: 'c', name: '组件', unresolvedPartCount: 0,
      parts: ['p', 'q'].map(id => ({ ...counts, id, name: '同名零件' })) }] });
  const brands = [['A', ['X', 'Y']], ['B', ['X']]] as const;
  const catalog: KnowledgeCatalog = {
    totals: { entries: 6, archivedEntries: 6, learningEntries: 0, sources: 3, brands: 2, models: 3, faultEntries: 0, mappedEntries: 6 },
    expansion: { targetLabel: '1w+', countingUnit: 'indexed-entry', status: 'planned' }, limitations: [],
    brands: brands.map(([id, models]) => ({ ...counts, id, name: id, models: models.map(model) })),
  };
  const all = buildKnowledgeRelations(catalog);
  assert.equal([...relationJsonChunks(readCatalogRelations(catalog, new URLSearchParams()))].join(''), JSON.stringify(all));
  const partIds = brands.flatMap(([brand, models]) => models.map(name => ['p', 'q'].map(part => JSON.stringify([brand, name, 'c', part]))));
  const pairs = partIds.flatMap((parts, modelIndex) => parts.flatMap(left =>
    partIds.slice(modelIndex + 1).flat().map(right => [left, right])));
  assert.deepEqual(all.edges.filter(edge => edge.evidence.name === '同名零件').map(edge => [edge.from, edge.to]), pairs);
  for (let offset = 0; offset <= all.edges.length; offset++) {
    const params = new URLSearchParams({ offset: String(offset), limit: '3' });
    const streamed = [...relationJsonChunks(readCatalogRelations(catalog, params))].join('');
    assert.equal(streamed, JSON.stringify(pageKnowledgeRelations(all, params)));
  }
  assert.throws(() => readCatalogRelations(catalog, new URLSearchParams({ offset: String(all.edges.length + 1) })), /分页/);
});

test('client rejects invalid nodes, duplicates and unsafe strength', () => {
  const value={kbVersion:null,formulaVersion:'1.0.0',nodes:['a','b'],edges:[{from:'a',to:'b',type:'membership',strength:.5,basis:'目录',evidence:{count:1}}],degraded:[],limitations:['仅资料关联']};
  const ids=new Set(['a','b']);
  assert.equal(parseKnowledgeRelations(value,ids),value);
  for(const bad of [NaN,Infinity,-.1,1.1]) assert.throws(()=>parseKnowledgeRelations({...value,edges:[{...value.edges[0],strength:bad}]},ids));
  assert.throws(()=>parseKnowledgeRelations({...value,edges:[value.edges[0],value.edges[0]]},ids));
  assert.throws(()=>parseKnowledgeRelations({...value,nodes:['a','c']},ids));
});
test('semantic candidates require a matching complete snapshot and stay pending', () => {
  const sha='a'.repeat(64), report={schema_version:1,snapshot:{sha256:sha},relations:[{relation_id:'KR-1',relation:'complementary',review_state:'pending',left_entry_id:'e1',right_entry_id:'e2'}]};
  const entryNodes=new Map([['e1',['a']],['e2',['b']]]), ids=new Set(['a','b']);
  const yes=semanticRelations({report,snapshotSha256:sha,entryNodes},ids);
  assert.equal(yes.edges.length,1);assert.equal(yes.edges[0].evidence.reviewState,'pending');
  assert.ok(semanticRelations({report,snapshotSha256:'b'.repeat(64),entryNodes},ids).degraded.length);
  assert.ok(semanticRelations({report:{...report,example:{omitted_relations:1}},snapshotSha256:sha,entryNodes},ids).degraded.length);
  assert.ok(semanticRelations({},ids).degraded.length);
});
test('audited report loader rejects stale content and excludes raw files from output', () => {
  const root=mkdtempSync(path.join(tmpdir(),'relations-audit-'));
  const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
  try {
    const base='知识库/整理后的知识库/农用拖拉机知识库'; mkdirSync(path.join(root,base),{recursive:true});mkdirSync(path.join(root,'docs'),{recursive:true});
    const source='[]', body='manual body', entry=JSON.stringify({knowledge_path:`${base}/card.md`})+'\n';
    const files:Record<string,string>={ [`${base}/sources.json`]:hash(source), [`${base}/entries.jsonl`]:hash(entry), [`${base}/card.md`]:hash(body) };
    for(const [name,content] of [[`${base}/sources.json`,source],[`${base}/entries.jsonl`,entry],[`${base}/card.md`,body]]) writeFileSync(path.join(root,name),content);
    const sorted=Object.fromEntries(Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0));
    const report={schema_version:1,blocked:false,review_state:'pending',summary:{candidates:0},snapshot:{sha256:hash(JSON.stringify(sorted)),files},relations:[]};
    writeFileSync(path.join(root,'docs/knowledge-semantic-report.json'),JSON.stringify(report));
    const result=readSemanticReport(root);assert.ok(result.report);assert.ok(!JSON.stringify(result).includes('manual body'));
    writeFileSync(path.join(root,`${base}/card.md`),'changed');assert.match(readSemanticReport(root).reason!,/不一致/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
