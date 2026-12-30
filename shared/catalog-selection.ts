import { libraryCitation } from './library-citation';
export { isKnowledgeIdTerm, libraryCitation } from './library-citation';
import { KNOWLEDGE_STAGES, type CommonFrameworkDefinition, type CommonKnowledgeFramework } from './common-knowledge';
import { canonicalCatalogBrand, type CatalogEntry, type CatalogFilters, type KnowledgeCatalog, type LibraryEntry } from './knowledge-catalog';

export const INFORMATION_TYPES = new Set(['资料索引', '资料核验', '机型资料', '资料缺口', '系统适用边界']);

interface CatalogScopeRow {
  entryId?: string;
  entryType?: string;
  brand?: string;
  configuration?: string;
  driveConfiguration?: string;
  emissionStage?: string;
}

/** The offline view and the server apply the same public query rules, including alternate editions. */
export type LibraryFiltersRow = { collection: 'learning'; topic: string; learningKind?: 'terminology' } |
  { collection: 'archive'; brand: string; models: string[]; entryType: string; roles?: CatalogEntry['roles'] };

export function matchesLibraryFilters(entry: LibraryFiltersRow, filters: CatalogFilters, brand?: string) {
  const kind = entry.collection === 'archive' ? 'archive' : entry.learningKind === 'terminology' ? 'terminology' : 'general';
  return (!filters.collection || filters.collection === 'all' || entry.collection === filters.collection) &&
    (!filters.model || (entry.collection === 'archive' && entry.models.includes(filters.model) && entry.brand === brand)) &&
    (!filters.kind || kind === filters.kind) &&
    (!filters.topic || (entry.collection === 'learning' && entry.topic === filters.topic)) &&
    (!filters.entryType || (entry.collection === 'archive' && entry.entryType === filters.entryType)) &&
    (!filters.role || (entry.collection === 'archive' && Boolean(entry.roles?.includes(filters.role))));
}

function normalizeSearch(value: string): string { return value.normalize('NFKC').toLocaleLowerCase(); }

export function libraryTerms(query: string) { return normalizeSearch(query).split(/\s+/).filter(Boolean); }

/** A direct archive URL is the only request that can omit the search
 * directory. Additional filters always go through normal scope matching. */
export function directCitation(filters: CatalogFilters) {
  if (filters.collection !== 'archive' || !filters.entry || !filters.q ||
    Object.keys(filters).some(key => !['collection', 'entry', 'q'].includes(key))) return;
  const pair = libraryCitation(libraryTerms(filters.q));
  return pair?.entry === filters.entry ? pair : undefined;
}

/** Keep the same searchable fields as the original model-specific list.
 * In particular, a manual version and a folio need not occur in the body. */
export function matchesMachineEvidence(entry: CatalogEntry, terms: readonly string[]) {
  if (!terms.length) return true;
  const text = normalizeSearch([entry.entryId, entry.title, entry.content, entry.sourceId, entry.locator,
    entry.version, entry.entryType].join('\n'));
  return terms.every(term => text.includes(term));
}

export function evidenceWindow(filters: CatalogFilters, total: number) {
  const pageSize = 20 as const;
  const page = Math.min(Number(filters.evidencePage || '1'), Math.max(1, Math.ceil(total / pageSize)));
  const start = (page - 1) * pageSize;
  return { start, end: start + pageSize, evidence: { page, pageSize, total, query: filters.evidenceQuery?.trim() ?? '' } };
}

/** Advance by one to keep embedded references inside hyphenated IDs. */
export function* knowledgeIdTokens(searchable: string) {
  for (let at = searchable.indexOf('kb-'); at >= 0; at = searchable.indexOf('kb-', at + 1)) {
    const token = /^kb-[a-z0-9-]{4,120}/.exec(searchable.slice(at, at + 123))?.[0];
    if (token) yield token;
  }
}

export type LibrarySearchFields = Pick<LibraryEntry, 'entryId' | 'title' | 'entryType' | 'content'> &
  ({ collection: 'archive'; brand: string; models: string[]; sourceId: string } | { collection: 'learning'; topic: string });

export function librarySearchText(entry: LibrarySearchFields) {
  return normalizeSearch([
    entry.entryId, entry.title, entry.entryType, entry.content,
    ...(entry.collection === 'archive' ? [entry.brand, ...entry.models, entry.sourceId] : [entry.topic]),
  ].join('\n'));
}

export function commonEntryIds(definition: CommonFrameworkDefinition, symptomId: string): Set<string> {
  if (!definition.symptoms.some(x => x.id === symptomId)) throw new RangeError('当前通用框架没有该运行表现');
  return new Set(definition.links.filter(x => x.symptomIds.includes(symptomId)).map(x => x.entryId));
}

/** Reference presence is a collection gap measure, never an accuracy or performance coverage score. */
export function buildCommonFramework(definition: CommonFrameworkDefinition, chunks: readonly { entryId?: string }[], scope: 'archive' | 'model', symptomId?: string): CommonKnowledgeFramework {
  const allowedIds = new Set(chunks.map(x => x.entryId));
  const symptom = symptomId ? definition.symptoms.find(x => x.id === symptomId) : undefined;
  if (symptomId && !symptom) throw new RangeError('当前通用框架没有该运行表现');
  const links = definition.links.filter(x => allowedIds.has(x.entryId) && (!symptomId || x.symptomIds.includes(symptomId)));
  const cells = definition.systems.flatMap(system => system.performanceTargets.flatMap(target => KNOWLEDGE_STAGES.map(stageId => {
    const entryIds = links.filter(link => link.performanceIds.includes(target.id) && link.stages.some(s => s.id === stageId)).map(x => x.entryId);
    return { performanceId: target.id, stageId, status: entryIds.length ? 'references' as const : 'gap' as const, entryIds };
  })));
  return {
    schemaVersion: 1, scope, ...(symptomId ? { selectedSymptom: symptomId } : {}), systems: definition.systems, symptoms: definition.symptoms,
    questions: [...definition.questions, ...(symptom?.questions ?? [])], stages: definition.stages,
    cells, linkedEntries: links.length, gapCells: cells.filter(x => x.status === 'gap').length,
  };
}

/** Exact strings identify archive nodes; an unknown model never falls back to a nearby model. */
export function selectCatalogScope<Row extends CatalogScopeRow>(
  catalog: KnowledgeCatalog, definition: CommonFrameworkDefinition, requested: CatalogFilters,
  rows: (brand?: string, model?: string) => readonly Row[],
  linked: (row: Row, component: string, part?: string) => boolean,
  projectCommon: typeof buildCommonFramework = buildCommonFramework,
): { result: KnowledgeCatalog; selectedRows: Row[] } {
  const filters: CatalogFilters = requested.brand ? { ...requested, brand: canonicalCatalogBrand(requested.brand) } : requested;
  // An explicit condition requires matching metadata; unknown conditions stay a collection gap.
  const applicable = (chunk: Row) =>
    (!filters.configuration || chunk.configuration === filters.configuration) &&
    (!filters.driveConfiguration || chunk.driveConfiguration === filters.driveConfiguration) &&
    (!filters.emissionStage || chunk.emissionStage === filters.emissionStage);
  const symptomIds = filters.symptom ? commonEntryIds(definition, filters.symptom) : undefined;
  if (!filters.model) {
    const scoped = filters.symptom || filters.brand || filters.configuration || filters.driveConfiguration || filters.emissionStage;
    const result = scoped ? {
      ...catalog,
      common: projectCommon(definition, rows().filter(x => (!filters.brand || x.brand === filters.brand) && applicable(x)),
        'archive', filters.symptom),
    } : catalog;
    return { result, selectedRows: [] };
  }
  const brand = catalog.brands.find((item) => item.name === filters.brand);
  const model = brand?.models.find((item) => item.name === filters.model);
  if (!brand || !model) throw new RangeError('该品牌和型号没有归档资料，请按目录选择并核对完整型号。');
  const component = filters.component ? model.components.find((item) => item.id === filters.component) : undefined;
  if (filters.component && !component) throw new RangeError('组件不属于所选资料目录。');
  if (filters.part && !component?.parts.some((part) => part.id === filters.part)) {
    throw new RangeError('零部件没有该型号的关联证据，请重新选择。');
  }
  const selectedChunks = rows(brand.name, model.name).filter((chunk) => applicable(chunk) && (!filters.component ||
      linked(chunk, filters.component, filters.part)));
  const symptomChunks = symptomIds ? selectedChunks.filter(chunk => symptomIds.has(chunk.entryId!)) : selectedChunks;
  const missing = model.components.filter((item) => !['documents', 'machine'].includes(item.id) && item.faultCount === 0);
  const gaps = [
    ...missing.map((item) => `${item.name}：当前没有归档的维护/故障类别条目，待补匹配资料。`),
    ...(model.scope !== 'exact' ? ['本目录仅有系列、平台或待核实范围，须确认完整型号后才可用作本机维修依据。'] : []),
    ...(selectedChunks.length && selectedChunks.every((chunk) => INFORMATION_TYPES.has(chunk.entryType!))
      ? ['当前选择仅有资料范围、核验或背景信息，不提供对应维修事实。'] : []),
    ...(component?.unresolvedPartCount ? ['部分证据只定位到组件，具体零件尚待核实；未补造件号或兼容性。'] : []),
    ...(!selectedChunks.length ? ['当前选择没有归档条目；不得据此判断机器正常或生成维修策略。'] : []),
    ...(symptomIds && !symptomChunks.length ? ['该运行表现暂无本目录的关联证据；通用分类不提供其他机型的维修策略。'] : []),
    ...(filters.configuration || filters.driveConfiguration || filters.emissionStage
      ? ['已按明确的配置/驱动/排放元数据筛选；未登记这些条件的条目保留待核实，未作为匹配证据返回。'] : []),
  ];
  const result = {
    ...catalog,
    common: projectCommon(definition, selectedChunks, 'model', filters.symptom),
    selected: {
      brand: brand.name, model: model.name, component: filters.component, part: filters.part,
      entries: [], gaps,
      configuration: filters.configuration, driveConfiguration: filters.driveConfiguration, emissionStage: filters.emissionStage,
    },
  };
  return { result, selectedRows: symptomChunks };
}
