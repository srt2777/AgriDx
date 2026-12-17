import type {
  CatalogBrand, CatalogComponent, CatalogCounts, CatalogEntry, CatalogFilters,
  CatalogModel, CatalogPart, KnowledgeCatalog,
  KnowledgeLibrary, KnowledgeOrganization, LearningEntry, LibraryEntry, LibraryKind, RoleCoverage, RiskCoverage,
} from '../../shared/knowledge-catalog';
import { canonicalCatalogBrand, KNOWLEDGE_ROLES } from '../../shared/knowledge-catalog';
import type { ArchiveSource } from './archive';
import { evidenceEditions, type KnowledgeChunk } from './types';
import { buildCommonFramework, commonEntryIds, distinctFactCount, linksForSource, validateCommonDefinition,
  type HierarchyLink, type HierarchyRecord } from './common';
import type { CommonFrameworkDefinition } from '../../shared/common-knowledge';

const INFORMATION_TYPES = new Set(['资料索引', '资料核验', '机型资料', '资料缺口', '系统适用边界']);

interface PartDefinition { id: string; name: string; evidence_terms: string[] }
interface ComponentDefinition { id: string; name: string; parts: PartDefinition[] }
interface HierarchyIndex {
  schema_version: number;
  components: ComponentDefinition[];
  entries: HierarchyRecord[];
}
interface SourceMetadata {
  source_id: string;
  model: string;
  document_type: string;
}
interface SearchableLibraryEntry { entry: LibraryEntry; searchable: string }
type LibraryRow = SearchableLibraryEntry & { editions?: SearchableLibraryEntry[] };
interface CatalogState {
  catalog: KnowledgeCatalog;
  chunks: KnowledgeChunk[];
  links: Map<string, HierarchyRecord>;
  chunksByModel: Map<string, Map<string, KnowledgeChunk[]>>;
  commonDefinition: CommonFrameworkDefinition;
  library: LibraryRow[];
  libraryById: Map<string, LibraryRow>;
  modelLibraryRows: WeakMap<KnowledgeChunk[], readonly LibraryRow[]>;
}

/** Group the existing records exactly once; no facts, causal edges or applicability are inferred. */
function organizeLibrary(archived: LibraryEntry[], learning: LearningEntry[]): KnowledgeOrganization {
  const counts: KnowledgeOrganization['counts'] = { archive: archived.length, general: 0, terminology: 0 };
  const archiveTypes = new Map<string, number>();
  const topics = new Map<string, { kind: 'general' | 'terminology'; name: string; count: number }>();
  for (const entry of archived) archiveTypes.set(entry.entryType, (archiveTypes.get(entry.entryType) ?? 0) + 1);
  for (const entry of learning) {
    const kind = entry.learningKind === 'terminology' ? 'terminology' : 'general';
    counts[kind]++;
    const key = JSON.stringify([kind, entry.topic]);
    const item = topics.get(key) ?? { kind, name: entry.topic, count: 0 };
    item.count++;
    topics.set(key, item);
  }
  return {
    counts,
    archiveTypes: [...archiveTypes].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    topics: [...topics.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'zh-CN')),
  };
}

function libraryKind(entry: LibraryEntry): LibraryKind {
  return entry.collection === 'archive' ? 'archive' : entry.learningKind === 'terminology' ? 'terminology' : 'general';
}

function roleCoverage(chunks: KnowledgeChunk[]): RoleCoverage {
  const tagged = chunks.filter(chunk => chunk.roles?.length);
  const taggedIds = new Set(tagged.map(chunk => chunk.entryId));
  const result: RoleCoverage = {
    symptom: 0, cause: 0, check: 0, action: 0, retest: 0, tagged: taggedIds.size,
    untagged: distinctFactCount(chunks.filter(chunk => !INFORMATION_TYPES.has(chunk.entryType!) && !taggedIds.has(chunk.entryId))),
  };
  for (const role of KNOWLEDGE_ROLES) {
    result[role] = distinctFactCount(tagged.filter(chunk => chunk.roles!.includes(role)));
  }
  return result;
}

function counts(chunks: KnowledgeChunk[]): CatalogCounts {
  const riskCoverage: RiskCoverage = { high: 0, medium: 0, low: 0, reviewed: 0, unreviewed: 0 };
  const eligible = new Set<string>();
  const reviewed = new Set<string>();
  for (const chunk of chunks) {
    if (INFORMATION_TYPES.has(chunk.entryType!) || chunk.diagnosticEvidence === false) continue;
    const id = chunk.entryId!;
    eligible.add(id);
    // Only archive metadata with a recorded basis counts. Runtime risk heuristics are not annotations.
    if (chunk.riskLevel && chunk.riskBasis?.trim() && !reviewed.has(id)) {
      reviewed.add(id);
      riskCoverage[chunk.riskLevel]++;
    }
  }
  riskCoverage.reviewed = reviewed.size;
  riskCoverage.unreviewed = eligible.size - reviewed.size;
  return {
    roleCoverage: roleCoverage(chunks),
    riskCoverage,
    entryCount: distinctFactCount(chunks),
    faultCount: distinctFactCount(chunks.filter(chunk => chunk.entryType === '维护/故障知识')),
    sourceCount: new Set(chunks.map((chunk) => chunk.sourceId)).size,
    entryTypes: [...new Set(chunks.map((chunk) => chunk.entryType).filter((type): type is string => Boolean(type)))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
  };
}

function modelScope(name: string): CatalogModel['scope'] {
  if (/待核实|未知/.test(name)) return 'pending';
  if (/系列|平台|拖拉机/.test(name)) return 'series';
  return 'exact';
}

function modelsOf(chunk: KnowledgeChunk, sources: Map<string, SourceMetadata>): string[] {
  // The archive loader already validates entry-specific configuration subsets.
  return chunk.models ?? [sources.get(chunk.sourceId!)!.model];
}

function includesLink(links: HierarchyLink[], component: string, part?: string): boolean {
  return links.some((link) => link.component_id === component && (!part || link.part_ids.includes(part)));
}

function validateHierarchy(index: HierarchyIndex, chunks: KnowledgeChunk[]): Map<string, HierarchyRecord> {
  if (index.schema_version !== 1 || !Array.isArray(index.components) || !Array.isArray(index.entries)) {
    throw new Error('分层导航索引格式无效');
  }
  const components = new Map<string, ComponentDefinition>();
  for (const component of index.components) {
    if (!component.id || !component.name || !Array.isArray(component.parts) || components.has(component.id)) {
      throw new Error('分层导航组件定义无效或重复');
    }
    const ids = new Set<string>();
    for (const part of component.parts) {
      if (!part.id || !part.name || ids.has(part.id) || !part.evidence_terms?.length ||
        part.evidence_terms.some((term) => typeof term !== 'string' || !term.trim())) {
        throw new Error(`分层导航零件定义无效：${component.id}`);
      }
      ids.add(part.id);
    }
    components.set(component.id, component);
  }
  const byId = new Map(chunks.map((chunk) => [chunk.entryId!, chunk]));
  const links = new Map<string, HierarchyRecord>();
  for (const record of index.entries) {
    const chunk = byId.get(record.entry_id);
    if (!chunk || links.has(record.entry_id) || !Array.isArray(record.components) || !record.components.length) {
      throw new Error(`分层导航条目无效或重复：${record.entry_id}`);
    }
    if (record.edition_components !== undefined && (!record.edition_components ||
        typeof record.edition_components !== 'object' || Array.isArray(record.edition_components) ||
        !Object.keys(record.edition_components).length || Object.entries(record.edition_components).some(([id, items]) =>
          !chunk.editionEvidence?.some(view => view.sourceId === id) || !Array.isArray(items) || !items.length))) {
      throw new Error(`分册导航须有对应分册证据及组件：${record.entry_id}`);
    }
    for (const view of evidenceEditions(chunk)) {
      const seen = new Set<string>();
      const text = `${view.heading}\n${view.text}`;
      for (const link of linksForSource(record, view.sourceId!)) {
        const component = components.get(link.component_id);
        if (!component || seen.has(link.component_id) || !Array.isArray(link.part_ids) ||
            new Set(link.part_ids).size !== link.part_ids.length) {
          throw new Error(`分层导航组件关联无效：${record.entry_id}`);
        }
        seen.add(link.component_id);
        for (const partId of link.part_ids) {
          const part = component.parts.find(candidate => candidate.id === partId);
          if (!part?.evidence_terms.some(term => text.includes(term))) {
            throw new Error(`零件关联须在原知识段中有依据：${record.entry_id}/${view.sourceId}/${partId}`);
          }
        }
      }
    }
    links.set(record.entry_id, record);
  }
  for (const id of byId.keys()) {
    if (!links.has(id)) throw new Error(`新知识条目尚未维护分层导航：${id}`);
  }
  return links;
}

type CatalogSelector = (filters?: CatalogFilters) => KnowledgeCatalog;

/** Validate the archive catalog before building its navigation and search state. */
export function buildKnowledgeCatalog(chunks: KnowledgeChunk[], sourceRecords: ArchiveSource[], hierarchy: unknown,
  commonData: unknown, learning: LearningEntry[] = [], options: { lazy?: boolean } = {}): CatalogSelector {
  if (!hierarchy || typeof hierarchy !== 'object') throw new Error('分层导航索引格式无效');
  const index = hierarchy as HierarchyIndex;
  const links = validateHierarchy(index, chunks);
  const commonDefinition = validateCommonDefinition(commonData, chunks, index.entries, index.components.map(item => item.id));
  const sources = new Map<string, SourceMetadata>();
  for (const source of sourceRecords) {
    if (typeof source.model !== 'string' || !source.model.trim() || typeof source.document_type !== 'string' || !source.document_type.trim()) {
      throw new Error(`目录来源型号或资料类型缺失：${source.source_id}`);
    }
    sources.set(source.source_id, { source_id: source.source_id, model: source.model, document_type: source.document_type });
  }
  const assemble = () => assembleKnowledgeCatalog(chunks, sources, index, links, commonDefinition, learning);
  if (!options.lazy) return assemble();
  // Validate the input immediately and build navigation and library search on demand.
  let selector: CatalogSelector | undefined;
  return filters => (selector ??= assemble())(filters);
}

function assembleKnowledgeCatalog(chunks: KnowledgeChunk[], sources: Map<string, SourceMetadata>, index: HierarchyIndex,
  links: Map<string, HierarchyRecord>, commonDefinition: CommonFrameworkDefinition, learning: LearningEntry[]): CatalogSelector {
  // Populate the exact-model lists in original archive order. Brand and model
  // strings remain independent so names shared across manufacturers cannot mix.
  const chunksByBrand = new Map<string, KnowledgeChunk[]>();
  const chunksByModel = new Map<string, Map<string, KnowledgeChunk[]>>();
  const views = chunks.flatMap(evidenceEditions);
  for (const chunk of views) {
    const brand = chunk.brand!;
    const brandChunks = chunksByBrand.get(brand) ?? [];
    brandChunks.push(chunk);
    chunksByBrand.set(brand, brandChunks);
    const modelChunks = chunksByModel.get(brand) ?? new Map<string, KnowledgeChunk[]>();
    for (const model of new Set(modelsOf(chunk, sources))) {
      const entries = modelChunks.get(model) ?? [];
      entries.push(chunk);
      modelChunks.set(model, entries);
    }
    chunksByModel.set(brand, modelChunks);
  }
  const brandNames = [...chunksByBrand.keys()];
  const brands: CatalogBrand[] = brandNames.sort((a, b) => a.localeCompare(b, 'zh-CN')).map((brand) => {
    const brandChunks = chunksByBrand.get(brand)!;
    const byModel = chunksByModel.get(brand)!;
    const modelNames = [...byModel.keys()];
    const models: CatalogModel[] = modelNames.sort((a, b) => a.localeCompare(b, 'zh-CN')).map((model) => {
      const modelChunks = byModel.get(model)!;
      const navigation = modelChunks.every((chunk) => /配套|导航|辅助转向/.test(sources.get(chunk.sourceId!)!.document_type));
      const byComponent = new Map<string, {
        chunks: KnowledgeChunk[];
        resolvedIds: Set<string>;
        byPart: Map<string, KnowledgeChunk[]>;
      }>();
      for (const chunk of modelChunks) {
        for (const link of linksForSource(links.get(chunk.entryId!)!, chunk.sourceId!)) {
          let component = byComponent.get(link.component_id);
          if (!component) {
            component = { chunks: [], resolvedIds: new Set(), byPart: new Map() };
            byComponent.set(link.component_id, component);
          }
          component.chunks.push(chunk);
          if (link.part_ids.length) component.resolvedIds.add(chunk.entryId!);
          for (const partId of link.part_ids) {
            const entries = component.byPart.get(partId) ?? [];
            entries.push(chunk);
            component.byPart.set(partId, entries);
          }
        }
      }
      const components: CatalogComponent[] = index.components
        .filter((definition) => navigation
          ? ['navigation', 'documents'].includes(definition.id)
          : definition.id !== 'navigation' || byComponent.has(definition.id))
        .map((definition) => {
          const group = byComponent.get(definition.id);
          const componentCounts = counts(group?.chunks ?? []);
          const parts: CatalogPart[] = definition.parts.flatMap(part => {
            const entries = group?.byPart.get(part.id);
            return entries ? [{ id: part.id, name: part.name, ...counts(entries) }] : [];
          });
          return {
            id: definition.id, name: definition.name, ...componentCounts, parts,
            unresolvedPartCount: componentCounts.entryCount - (group?.resolvedIds.size ?? 0),
          };
        });
      return {
        id: model, name: model, scope: modelScope(model),
        machineType: navigation ? '配套导航系统' : modelScope(model) === 'pending' ? '待核实' : '拖拉机',
        ...counts(modelChunks), components,
      };
    });
    return { id: brand, name: brand, ...counts(brandChunks), models };
  });
  const catalog: KnowledgeCatalog = {
    totals: {
      entries: chunks.length + learning.length, archivedEntries: chunks.length, learningEntries: learning.length,
      sources: new Set(views.map(chunk => chunk.sourceId)).size,
      brands: brands.length, models: brands.reduce((total, brand) => total + brand.models.length, 0),
      faultEntries: chunks.filter((chunk) => chunk.entryType === '维护/故障知识').length,
      mappedEntries: links.size,
    },
    expansion: { targetLabel: '1w+', countingUnit: 'indexed-entry', status: chunks.length + learning.length >= 10000 ? 'reached' : 'planned' },
    brands,
    common: buildCommonFramework(commonDefinition, chunks, 'archive'),
    limitations: [
      '知识总数为归档条目与通识学习条目之和；归档含资料索引、核验及缺口记录，尚未实现从零部件到整机的全部性能覆盖。',
      '型号名称按来源保留；系列、平台与待核实范围不代表完整型号。同册型号、别名及不同配置不视为互换。',
      '零件关联用于查找证据，故障表中的可能原因不等于确诊；维修、调整与停机策略须遵守对应版本和配置。',
      '条目数按已有索引去重；同条证据可关联多个组件和零件，分层计数不可相加。维护/故障类别也含维护条目。',
      '全部知识参与检索问答；通识资料用于原理解释与待验证分析，保留核验状态，不作为具体机型维修操作或参数的证据。',
      '1w+按可独立定位的索引条目累计；数量达到目标不代表独立故障种类、机型覆盖或实车验证程度。',
    ],
  };
  const archiveEntry = (chunk: KnowledgeChunk): LibraryEntry => ({ ...asEntry(chunk), collection: 'archive',
    brand: chunk.brand!, models: modelsOf(chunk, sources) });
  const archived = chunks.map(archiveEntry);
  catalog.organization = organizeLibrary(archived, learning);
  // Interleave both collections so the common entrance immediately exposes both.
  const combined: LibraryEntry[] = [];
  for (let index = 0; index < Math.max(archived.length, learning.length); index++) {
    if (archived[index]) combined.push(archived[index]);
    if (learning[index]) combined.push(learning[index]);
  }
  const searchable = (entry: LibraryEntry): SearchableLibraryEntry => ({ entry, searchable: normalizeSearch([
    entry.entryId, entry.title, entry.entryType, entry.content,
    ...(entry.collection === 'archive' ? [entry.brand, ...entry.models, entry.sourceId] : [entry.topic]),
  ].join('\n')) });
  const editions = new Map(chunks.filter(chunk => chunk.editionEvidence).map(chunk =>
    [chunk.entryId, chunk.editionEvidence!.map(view => searchable(archiveEntry(view)))]));
  const library = combined.map(entry => ({ ...searchable(entry), editions: editions.get(entry.entryId) }));
  const libraryById = new Map(library.map(row => [row.entry.entryId, row]));
  const state: CatalogState = { catalog, chunks: views, links, chunksByModel, commonDefinition, library, libraryById,
    modelLibraryRows: new WeakMap() };
  const recentModels = new Map<string, KnowledgeCatalog>();
  return (filters = {}) => {
    // A new search or page does not change the selected model's navigation.
    // Reuse it only within this immutable snapshot and bound retained responses.
    const key = filters.brand && filters.model && !filters.component && !filters.part && !filters.symptom &&
      !filters.configuration && !filters.driveConfiguration && !filters.emissionStage
      ? JSON.stringify([canonicalCatalogBrand(filters.brand), filters.model]) : undefined;
    const selected = (key ? recentModels.get(key) : undefined) ?? selectKnowledgeCatalog(state, filters);
    if (key) {
      recentModels.delete(key);
      recentModels.set(key, selected);
      if (recentModels.size > 24) recentModels.delete(recentModels.keys().next().value!);
    }
    return filters.collection || filters.kind || filters.topic || filters.entryType || filters.entry || filters.q || filters.page || filters.role
      ? { ...selected, library: selectLibrary(state, filters) } : selected;
  };
}

function normalizeSearch(value: string): string { return value.normalize('NFKC').toLocaleLowerCase(); }

function libraryCandidates(state: CatalogState, filters: CatalogFilters, brand?: string): readonly LibraryRow[] {
  if (filters.entry) {
    const row = state.libraryById.get(filters.entry);
    return row ? [row] : [];
  }
  if (!filters.model) return state.library;
  const views = brand ? state.chunksByModel.get(brand)?.get(filters.model) : undefined;
  if (!views) return [];
  const existing = state.modelLibraryRows.get(views);
  if (existing) return existing;
  // Keep the existing row order and the set of IDs from every applicable edition.
  const ids = new Set(views.map(chunk => chunk.entryId!));
  const candidates = [...ids].map(id => state.libraryById.get(id)!);
  state.modelLibraryRows.set(views, candidates);
  return candidates;
}

// A pasted knowledge ID is also a substring search. Index every occurrence,
// including references in the body and alternate editions, not just the row ID.
// The array identity ties the index to the current immutable snapshot and model.
const idOccurrences = new WeakMap<readonly LibraryRow[], { token: string; position: number }[]>();

function narrowByKnowledgeId(rows: readonly LibraryRow[], terms: readonly string[]): readonly LibraryRow[] {
  const prefix = terms.find(term => /^kb-[a-z0-9-]{4,120}$/.test(term));
  if (!prefix || rows.length < 64) return rows;
  let sorted = idOccurrences.get(rows);
  if (!sorted) {
    const occurrences: { token: string; position: number }[] = [];
    for (let position = 0; position < rows.length; position++) {
      const row = rows[position];
      const add = ({ searchable }: SearchableLibraryEntry) => {
        // Advance by one to keep embedded IDs, even inside other hyphenated IDs.
        for (let at = searchable.indexOf('kb-'); at >= 0; at = searchable.indexOf('kb-', at + 1)) {
          const token = /^kb-[a-z0-9-]{4,120}/.exec(searchable.slice(at, at + 123))?.[0];
          if (token) occurrences.push({ token, position });
        }
      };
      add(row);
      row.editions?.forEach(add);
    }
    sorted = occurrences.sort((a, b) => a.token < b.token ? -1 : a.token > b.token ? 1 : 0);
    idOccurrences.set(rows, sorted);
  }
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid].token < prefix) lo = mid + 1;
    else hi = mid;
  }
  const positions = new Set<number>();
  while (lo < sorted.length && sorted[lo].token.startsWith(prefix)) positions.add(sorted[lo++].position);
  return [...positions].sort((a, b) => a - b).map(position => rows[position]);
}

function selectLibrary(state: CatalogState, filters: CatalogFilters): KnowledgeLibrary {
  const collection = filters.collection ?? 'all';
  const query = filters.q?.trim() ?? '';
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  const brand = filters.model ? canonicalCatalogBrand(filters.brand) : undefined;
  const matchesView = ({ entry, searchable }: SearchableLibraryEntry) =>
    (collection === 'all' || entry.collection === collection) &&
    (!filters.entry || entry.entryId === filters.entry) &&
    (!filters.model || (entry.collection === 'archive' && entry.models.includes(filters.model) && entry.brand === brand)) &&
    (!filters.kind || libraryKind(entry) === filters.kind) &&
    (!filters.topic || (entry.collection === 'learning' && entry.topic === filters.topic)) &&
    (!filters.entryType || (entry.collection === 'archive' && entry.entryType === filters.entryType)) &&
    (!filters.role || (entry.collection === 'archive' && Boolean(entry.roles?.includes(filters.role)))) && terms.every(term => searchable.includes(term));
  const unfiltered = collection === 'all' && !filters.model && !filters.kind && !filters.topic &&
    !filters.entryType && !filters.entry && !filters.role && terms.length === 0;
  const matches = unfiltered ? state.library : [];
  if (!unfiltered) {
    for (const row of narrowByKnowledgeId(libraryCandidates(state, filters, brand), terms)) {
      const match = matchesView(row) ? row : row.editions?.find(matchesView);
      if (match) matches.push(match);
    }
  }
  const pageSize = 20;
  const requested = Number(filters.page ?? '1');
  const page = Math.min(Number.isSafeInteger(requested) && requested > 0 ? requested : 1, Math.max(1, Math.ceil(matches.length / pageSize)));
  return { collection, query, page, pageSize, total: matches.length,
    entries: matches.slice((page - 1) * pageSize, page * pageSize).map(item => item.entry) };
}

function asEntry(chunk: KnowledgeChunk): CatalogEntry {
  return {
    entryId: chunk.entryId!, title: chunk.heading.split('｜').slice(1).join('｜'),
    entryType: chunk.entryType!, content: chunk.text, sourceId: chunk.sourceId!,
    sourceUrl: chunk.sourceUrl!, locator: chunk.locator!, version: chunk.version!,
    scopeBoundary: chunk.scopeBoundary!, status: chunk.status!, knowledgePath: chunk.source,
    ...(chunk.sourceTitle ? { sourceTitle: chunk.sourceTitle } : {}),
    ...(chunk.pages ? { pages: { ...chunk.pages } } : {}),
    ...(chunk.roles ? { roles: [...chunk.roles], roleBasis: chunk.roleBasis } : {}),
    ...(chunk.riskLevel ? { riskLevel: chunk.riskLevel } : {}),
    configuration: chunk.configuration, driveConfiguration: chunk.driveConfiguration, emissionStage: chunk.emissionStage,
  };
}

/** Exact strings identify archive nodes; an unknown model never falls back to a nearby model. */
function selectKnowledgeCatalog(current: CatalogState, requested: CatalogFilters): KnowledgeCatalog {
  const filters: CatalogFilters = requested.brand ? { ...requested, brand: canonicalCatalogBrand(requested.brand) } : requested;
  // An explicit condition requires matching metadata; unknown conditions stay a collection gap.
  const applicable = (chunk: KnowledgeChunk) =>
    (!filters.configuration || chunk.configuration === filters.configuration) &&
    (!filters.driveConfiguration || chunk.driveConfiguration === filters.driveConfiguration) &&
    (!filters.emissionStage || chunk.emissionStage === filters.emissionStage);
  const symptomIds = filters.symptom ? commonEntryIds(current.commonDefinition, filters.symptom) : undefined;
  if (!filters.model) return filters.symptom || filters.brand || filters.configuration || filters.driveConfiguration || filters.emissionStage ? {
    ...current.catalog,
    common: buildCommonFramework(current.commonDefinition,
      current.chunks.filter(x => (!filters.brand || x.brand === filters.brand) && applicable(x)), 'archive', filters.symptom),
  } : current.catalog;
  const brand = current.catalog.brands.find((item) => item.name === filters.brand);
  const model = brand?.models.find((item) => item.name === filters.model);
  if (!brand || !model) throw new RangeError('该品牌和型号没有归档资料，请按目录选择并核对完整型号。');
  const component = filters.component ? model.components.find((item) => item.id === filters.component) : undefined;
  if (filters.component && !component) throw new RangeError('组件不属于所选资料目录。');
  if (filters.part && !component?.parts.some((part) => part.id === filters.part)) {
    throw new RangeError('零部件没有该型号的关联证据，请重新选择。');
  }
  const selectedChunks = current.chunksByModel.get(brand.name)!.get(model.name)!.filter((chunk) => applicable(chunk) && (!filters.component ||
      includesLink(linksForSource(current.links.get(chunk.entryId!)!, chunk.sourceId!), filters.component, filters.part)));
  const symptomChunks = selectedChunks.filter(chunk => !symptomIds || symptomIds.has(chunk.entryId!));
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
  return {
    ...current.catalog,
    common: buildCommonFramework(current.commonDefinition, selectedChunks, 'model', filters.symptom),
    selected: {
      brand: brand.name, model: model.name, component: filters.component, part: filters.part,
      entries: symptomChunks.map(asEntry), gaps,
      configuration: filters.configuration, driveConfiguration: filters.driveConfiguration, emissionStage: filters.emissionStage,
    },
  };
}
