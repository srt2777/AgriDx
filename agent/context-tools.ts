import type { CardArchive } from '../shared/card-reference';
import { searchResearchKnowledge } from '../shared/research-knowledge';
import { registerLiteratureTools } from './literature-tools';
import type { LiteratureSearch } from '../shared/literature-archive';
import { build_default_registry } from './default-tools';
import type { SessionDetail, PriorDeviceReport } from '../shared/memory';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { evidenceEditions } from '../server/knowledge/types';
import { getKnowledgeRelations } from '../server/knowledge/relations';

/** Bind sensitive device/session data from the authenticated host, never from model parameters. */
export function buildContextRegistry(memory?:{session:SessionDetail;priorReports:PriorDeviceReport[]}, literatureSearch?: LiteratureSearch, cardArchive?: CardArchive) {
  const registry=build_default_registry();
  registry.register('search_research_knowledge', '检索已对照论文正文的研究知识，保留来源、章节、工况与局限；不代表当前机型适用或维修规程。', {type:'object',properties:{query:{type:'string',minLength:1,maxLength:100}},required:['query'],additionalProperties:false}, ({query}) => ({entries:searchResearchKnowledge(query)}), {risk:'read',max_output:16000});
  if (literatureSearch) registerLiteratureTools(registry, literatureSearch);
  if (cardArchive) registry.register('search_reference_cards', '按机型、主题或完整编号查找待核验拖拉机知识卡，返回编号、来源定位、适用范围和原卡链接。', {
    type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['query'], additionalProperties: false,
  }, async ({query}, context) => {
    const cards = await cardArchive.search(query, context?.signal);
    return {entries: cards.map(card => ({...card.citation, excerpt: card.body.slice(0, 450)}))};
  }, {risk: 'read', timeout_s: 10, max_output: 16000});
  registry.register('get_knowledge_entry', '读取知识正文、来源和适用范围。检索结果含 sourceId 时一并传入，读取该册的页码和正文。', {
    type: 'object', properties: { entryId: { type: 'string', minLength: 1, maxLength: 120 }, sourceId: { type: 'string', minLength: 1, maxLength: 160 } },
    required: ['entryId'], additionalProperties: false,
  }, async ({entryId, sourceId}, context) => {
    if (typeof entryId === 'string' && entryId.startsWith('RK-')) return searchResearchKnowledge(entryId).find(entry => entry.entryId === entryId) ?? { error: 'NOT_FOUND' };
    const entry = typeof entryId === 'string' ? loadKnowledgeSnapshot().getEntry(entryId) : undefined;
    const chunk = sourceId && entry ? evidenceEditions(entry).find(view => view.sourceId === sourceId) : entry;
    if (!chunk && !entry && cardArchive && /^KB-[a-z0-9_.-]+$/i.test(entryId)) {
      const [card] = await cardArchive.search(entryId, context?.signal);
      if (card && (!sourceId || sourceId === card.citation.sourceId)) return { ...card.citation, content: card.body };
    }
    if (!chunk) return { error: 'NOT_FOUND' };
    return { entryId: chunk.entryId, content: chunk.text, source: chunk.sourceTitle ?? chunk.source, sourceId: chunk.sourceId, locator: chunk.locator, pages: chunk.pages,
      models: chunk.models, brand: chunk.brand, scopeBoundary: chunk.scopeBoundary, status: chunk.status, applicability: '待核实', entryType: chunk.entryType,
      sourceType: chunk.entryType === '通识学习' ? '通识（无手册页码）' : chunk.entryType ?? '归档资料' };
  }, {risk: 'read', max_output: cardArchive ? 20000 : 4000});
  registry.register('get_session_state','读取当前会话中用户报告的症状与进度；用户报告尚未核实。',{type:'object',properties:{},additionalProperties:false},()=>memory?{sourceType:'用户报告，待核实',progress:memory.session.progress,summary:memory.session.summary}: {error:'SESSION_UNAVAILABLE'});
  registry.register('list_prior_reports','读取当前设备的历史用户报告，均待核实。',{type:'object',properties:{},additionalProperties:false},()=>memory?{sourceType:'用户报告，待核实',reports:memory.priorReports.map(({question,progress,updatedAt})=>({question,progress,updatedAt}))}:{error:'SESSION_UNAVAILABLE'});
  registry.register('explore_relations','读取知识目录节点的启发式关系，不能作为维修因果或适用性。',{type:'object',properties:{nodeId:{type:'string',minLength:1,maxLength:300}},required:['nodeId'],additionalProperties:false},({nodeId})=>{
    const relations=getKnowledgeRelations();if(!relations.nodes.includes(nodeId))return {error:'NOT_FOUND'};
    return {sourceType:'目录与待审候选',limitations:relations.limitations,degraded:relations.degraded,neighbors:relations.edges.filter(edge=>edge.from===nodeId||edge.to===nodeId).sort((a,b)=>b.strength-a.strength).slice(0,20)};
  });
  registry.register('ask_user_for_info','信息不足时提出一个简洁问题并结束本轮。',{type:'object',properties:{question:{type:'string',minLength:1,maxLength:500}},required:['question'],additionalProperties:false},({question})=>({question}));
  return registry;
}
