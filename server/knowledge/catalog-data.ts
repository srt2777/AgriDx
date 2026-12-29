import { CatalogWindow } from './catalog-window';
import type {
  CatalogBrand, CatalogComponent, CatalogCounts, CatalogEntry, CatalogFilters,
  CatalogModel, CatalogPart, KnowledgeCatalog,
  KnowledgeLibrary, KnowledgeOrganization, LearningEntry, LibraryEntry, RoleCoverage, RiskCoverage,
} from '../../shared/knowledge-catalog';
import { canonicalCatalogBrand, KNOWLEDGE_ROLES } from '../../shared/knowledge-catalog';
import type { ArchiveSource } from './archive';
import { archiveRecords, evidenceEditions, type KnowledgeChunk } from './types';
import { buildCommonFramework, linksForSource, validateCommonDefinition,
  type HierarchyLink, type HierarchyRecord } from './common';
import type { CommonFrameworkDefinition } from '../../shared/common-knowledge';

import { evidenceWindow, matchesMachineEvidence, INFORMATION_TYPES, isKnowledgeIdTerm, knowledgeIdTokens, libraryCitation, librarySearchText, libraryTerms, matchesLibraryFilters, selectCatalogScope } from '../../shared/catalog-selection';

import { indexSearchBlock, mayContain, searchProbes } from '../../shared/library-search-index';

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
interface SearchableLibraryEntry {
  entry?: LibraryEntry;
  raw?: KnowledgeChunk;
  models?: string[];
}

function titleOf(chunk: KnowledgeChunk) {
  const divider = chunk.heading.indexOf('｜');
  return divider < 0 ? '' : chunk.heading.slice(divider + 1);
}

// Frozen archive rows already own the source, roles and page data. A
// broad query needs only the searchable fields, not 600k+ new objects
// with duplicate role arrays, page ranges and applicable configurations.
function displayEntry(row: SearchableLibraryEntry): LibraryEntry {
  if (row.entry) return row.entry;
  const chunk = row.raw!;
  // Page views are short lived. Caching each rendered card here would
  // retain a duplicate of the archive after an export or a full traversal.
  return { ...asEntry(chunk), collection: 'archive', brand: chunk.brand!, models: row.models! };
}
function normalizedRow(row: SearchableLibraryEntry) {
  if (row.entry) return librarySearchText(row.entry);
  const chunk = row.raw!;
  return librarySearchText({ entryId: chunk.entryId!, title: titleOf(chunk), entryType: chunk.entryType!,
    content: chunk.text, collection: 'archive', brand: chunk.brand!, models: row.models!, sourceId: chunk.sourceId! });
}
function rowId(row: SearchableLibraryEntry) {
  return row.entry?.entryId ?? row.raw!.entryId!;
}
function filterFields(row: SearchableLibraryEntry) {
  if (row.entry) return row.entry;
  const chunk = row.raw!;
  return { collection: 'archive' as const, brand: chunk.brand!, models: row.models!, entryType: chunk.entryType!, roles: chunk.roles };
}
function searchableText(state: CatalogState, row: SearchableLibraryEntry) {
  return state.searchText.get(row) ?? state.searchText.remember(row, normalizedRow(row));
}
type LibraryRow = SearchableLibraryEntry & { editions?: SearchableLibraryEntry[] };
interface CatalogState {
  catalog: KnowledgeCatalog;
  publishedEntries: boolean;
  chunks: KnowledgeChunk[];
  links: Map<string, HierarchyRecord>;
  chunksByModel: Map<string, Map<string, KnowledgeChunk[]>>;
  commonDefinition: CommonFrameworkDefinition;
  projectCommon: typeof buildCommonFramework;
  library: ReturnType<typeof catalogLibrary>;
  modelLibraryRows: CatalogWindow<KnowledgeChunk[], readonly LibraryRow[]>;
  searchText: CatalogWindow<SearchableLibraryEntry, string>;
  browsing?: {
    rows: KnowledgeChunk[];
    components?: Map<string, { all: KnowledgeChunk[]; parts: Map<string, KnowledgeChunk[]> }>;
    displayed: Map<KnowledgeChunk, CatalogEntry>;
  };
  categoryPage?: { collection: KnowledgeLibrary['collection']; kind: CatalogFilters['kind']; matches: SearchableLibraryEntry[] };
}

/** Group the existing records exactly once; no facts, causal edges or applicability are inferred. */
function organizeLibrary(archived: KnowledgeChunk[], learning: LearningEntry[]): KnowledgeOrganization {
  const counts: KnowledgeOrganization['counts'] = { archive: archived.length, general: 0, terminology: 0 };
  const archiveTypes = new Map<string, number>();
  const topics = new Map<string, { kind: 'general' | 'terminology'; name: string; count: number }>();
  for (const entry of archived) archiveTypes.set(entry.entryType!, (archiveTypes.get(entry.entryType!) ?? 0) + 1);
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

// Count a fact once even when two manuals give it different roles or
// applicability. Preserve the first reviewed risk, taking the union of
// roles across all editions. No arrays of filtered copies per directory.
function countDirectory(chunks: KnowledgeChunk[], contiguous: boolean): CatalogCounts {
  const riskCoverage: RiskCoverage = { high: 0, medium: 0, low: 0, reviewed: 0, unreviewed: 0 };
  const roleCoverage: RoleCoverage = { symptom: 0, cause: 0, check: 0, action: 0, retest: 0, tagged: 0, untagged: 0 };
  const sources = new Set<string>();
  const types = new Set<string>();
  // Validated snapshots list a fact directly before its other editions.
  // Filtering by brand, model, component or part preserves that order.
  // Standalone catalogs can also receive noncontiguous test or legacy rows.
  const flags = contiguous ? undefined : new Map<string, number>();
  let previous: string | undefined;
  let lastBits = 0, total = 0;
  const fault = 1, substantive = 2, tagged = 4, eligible = 8, reviewed = 16;
  let faultCount = 0;
  for (const chunk of chunks) {
    const id = chunk.entryId!;
    const type = chunk.entryType!;
    if (flags) lastBits = flags.get(id) ?? 0;
    else if (previous !== id) {
      total++;
      lastBits = 0;
      previous = id;
    }
    let bits = lastBits;
    sources.add(chunk.sourceId!);
    if (type) types.add(type);
    if (type === '维护/故障知识' && !(bits & fault)) {
      faultCount++;
      bits |= fault;
    }
    if (!INFORMATION_TYPES.has(type)) {
      if (!(bits & (substantive | tagged))) roleCoverage.untagged++;
      bits |= substantive;
      if (chunk.diagnosticEvidence !== false) {
        if (!(bits & eligible)) riskCoverage.unreviewed++;
        bits |= eligible;
        if (chunk.riskLevel && chunk.riskBasis?.trim() && !(bits & reviewed)) {
          riskCoverage[chunk.riskLevel]++;
          riskCoverage.reviewed++;
          riskCoverage.unreviewed--;
          bits |= reviewed;
        }
      }
    }
    if (chunk.roles?.length) {
      if (!(bits & tagged)) {
        if (bits & substantive) roleCoverage.untagged--;
        roleCoverage.tagged++;
        bits |= tagged;
      }
      let mask = 32;
      for (const role of KNOWLEDGE_ROLES) {
        if (!(bits & mask) && chunk.roles.includes(role)) {
          roleCoverage[role]++;
          bits |= mask;
        }
        mask *= 2;
      }
    }
    if (flags) flags.set(id, bits);
    else lastBits = bits;
  }
  return { roleCoverage, riskCoverage, entryCount: flags?.size ?? total, faultCount, sourceCount: sources.size,
    entryTypes: [...types].sort((a, b) => a.localeCompare(b, 'zh-CN')) };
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
  const components = new Map<string, Map<string, PartDefinition>>();
  for (const component of index.components) {
    if (!component.id || !component.name || !Array.isArray(component.parts) || components.has(component.id)) {
      throw new Error('分层导航组件定义无效或重复');
    }
    const ids = new Map<string, PartDefinition>();
    for (const part of component.parts) {
      if (!part.id || !part.name || ids.has(part.id) || !part.evidence_terms?.length ||
        part.evidence_terms.some((term) => typeof term !== 'string' || !term.trim())) {
        throw new Error(`分层导航零件定义无效：${component.id}`);
      }
      ids.set(part.id, part);
    }
    components.set(component.id, ids);
  }
  const byId = new Map<string, KnowledgeChunk>();
  for (const chunk of chunks) byId.set(chunk.entryId!, chunk);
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
    for (const view of chunk.editionEvidence ? [chunk, ...chunk.editionEvidence] : [chunk]) {
      const parts = linksForSource(record, view.sourceId!);
      const seen = parts.length > 1 ? new Set<string>() : undefined;
      for (const link of parts) {
        const component = components.get(link.component_id);
        if (!component || seen?.has(link.component_id) || !Array.isArray(link.part_ids) ||
            (link.part_ids.length > 1 && new Set(link.part_ids).size !== link.part_ids.length)) {
          throw new Error(`分层导航组件关联无效：${record.entry_id}`);
        }
        seen?.add(link.component_id);
        for (const partId of link.part_ids) {
          // Only a term containing LF can cross the heading/body boundary.
          const part = component.get(partId);
          if (!part?.evidence_terms.some(term => term.includes('\n')
            ? (view.heading + '\n' + view.text).includes(term)
            : view.heading.includes(term) || view.text.includes(term))) {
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
  commonData: unknown, learning: LearningEntry[] = [], options: { lazy?: boolean; publishedEntries?: boolean } = {}): CatalogSelector {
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
  const assemble = () => assembleKnowledgeCatalog(chunks, sources, index, links, commonDefinition, learning,
    !!options.publishedEntries && Object.isFrozen(chunks));
  if (!options.lazy) return assemble();
  // Validate the input immediately and build navigation and library search on demand.
  let selector: CatalogSelector | undefined;
  return filters => (selector ??= assemble())(filters);
}

// Common navigation can only refer to IDs in the approved framework.
// Keep the working set bounded by those links. Reuse an empty model grid
// only once the snapshot has frozen it. An independently built mutable
// catalog or a symptom selection must retain its own projection.
function commonProjection(definition: CommonFrameworkDefinition): typeof buildCommonFramework {
  if (!Object.isFrozen(definition)) return buildCommonFramework;
  const ids = new Set(definition.links.map(link => link.entryId));
  let emptyModel: ReturnType<typeof buildCommonFramework> | undefined;
  return (current, rows, scope, symptom) => {
    if (current !== definition) return buildCommonFramework(current, rows, scope, symptom);
    const relevant = rows.filter(row => row.entryId !== undefined && ids.has(row.entryId));
    if (scope !== 'model' || symptom || relevant.length) return buildCommonFramework(current, relevant, scope, symptom);
    if (emptyModel && Object.isFrozen(emptyModel)) return emptyModel;
    return emptyModel = buildCommonFramework(current, relevant, scope, symptom);
  };
}

function assembleKnowledgeCatalog(chunks: KnowledgeChunk[], sources: Map<string, SourceMetadata>, index: HierarchyIndex,
  links: Map<string, HierarchyRecord>, commonDefinition: CommonFrameworkDefinition, learning: LearningEntry[],
  publishedEntries: boolean): CatalogSelector {
  // Populate the exact-model lists in original archive order. Brand and model
  // strings remain independent so names shared across manufacturers cannot mix.
  const chunksByBrand = new Map<string, KnowledgeChunk[]>();
  const chunksByModel = new Map<string, Map<string, KnowledgeChunk[]>>();
  const contiguous = links.size === chunks.length && chunks.every(chunk =>
    chunk.entryId && (!chunk.editionEvidence || chunk.editionEvidence.every(view => view.entryId === chunk.entryId)));
  const counts = (rows: KnowledgeChunk[]) => countDirectory(rows, contiguous);
  // selectKnowledgeCatalog projects fields explicitly and never exposes the
  // records themselves. Retain independent copies for mutable callers.
  const views = Object.isFrozen(chunks) ? archiveRecords(chunks) : chunks.flatMap(evidenceEditions);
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
      // An installation bulletin can list several model families or serial
      // ranges on its cover. Do not prefill one of these as the user's tractor.
      const scope = modelChunks.some(row => !row.models?.length && row.entryId?.startsWith('KB-TT50-'))
        ? 'pending' as const : modelScope(model);
      return {
        id: model, name: model, scope,
        machineType: navigation ? '配套导航系统' : scope === 'pending' ? '待核实' : '拖拉机',
        ...counts(modelChunks), components,
      };
    });
    return { id: brand, name: brand, ...counts(brandChunks), models };
  });
  const projectCommon = commonProjection(commonDefinition);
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
    common: projectCommon(commonDefinition, chunks, 'archive'),
    limitations: [
      '知识总数为归档条目与通识学习条目之和；归档含资料索引、核验及缺口记录，尚未实现从零部件到整机的全部性能覆盖。',
      '型号名称按来源保留；系列、平台与待核实范围不代表完整型号。同册型号、别名及不同配置不视为互换。',
      '零件关联用于查找证据，故障表中的可能原因不等于确诊；维修、调整与停机策略须遵守对应版本和配置。',
      '条目数按已有索引去重；同条证据可关联多个组件和零件，分层计数不可相加。维护/故障类别也含维护条目。',
      '全部知识参与检索问答；通识资料用于原理解释与待验证分析，保留核验状态，不作为具体机型维修操作或参数的证据。',
      '1w+按可独立定位的索引条目累计；数量达到目标不代表独立故障种类、机型覆盖或实车验证程度。',
    ],
  };
  catalog.organization = organizeLibrary(chunks, learning);
  const state: CatalogState = { catalog, publishedEntries, chunks: views, links, chunksByModel, commonDefinition, projectCommon,
    library: catalogLibrary(chunks, learning, sources),
    // Both halves together retain at most eight candidate lists, 100,000
    // references to rows, and 64 Mi UTF-16 units of normalized text.
    modelLibraryRows: new CatalogWindow(4, 50_000), searchText: new CatalogWindow(49_152, 32 * 1024 * 1024) };
  const recentModels = new Map<string, KnowledgeCatalog>();
  // Keep a row budget as well as a model limit. A family with many
  // editions can otherwise leave hundreds of thousands of rendered
  // records live after scrolling through a few consecutive models.
  let recentRows = 0;
  function navigation(filters: CatalogFilters, key?: string) {
    const selected = (key ? recentModels.get(key) : undefined) ?? selectKnowledgeCatalog(state, filters);
    if (key) {
      if (!recentModels.delete(key)) recentRows += selected.selected?.entries.length ?? 0;
      recentModels.set(key, selected);
      while (recentModels.size > 1 && (recentModels.size > 24 || recentRows > 20_000)) {
        const oldest = recentModels.keys().next().value!;
        recentRows -= recentModels.get(oldest)!.selected?.entries.length ?? 0;
        recentModels.delete(oldest);
      }
    }
    return selected;
  }
  return (filters = {}) => {
    // A new search or page does not change the selected model's navigation.
    // Reuse it only within this immutable snapshot and bound retained responses.
    const key = filters.brand && filters.model && !filters.evidencePage && !filters.component && !filters.part && !filters.symptom &&
      !filters.configuration && !filters.driveConfiguration && !filters.emissionStage
      ? JSON.stringify([canonicalCatalogBrand(filters.brand), filters.model]) : undefined;
    // Agent tools often consume just the page of matches. Do not build a
    // model's entire navigation and copy every body until a caller actually
    // reads it. Keep invalid scopes on the eager validation path, and pin
    // brand and model before returning in case the caller reuses its filters.
    if (key && filters.q && !recentModels.has(key) &&
        state.chunksByModel.get(canonicalCatalogBrand(filters.brand)!)?.has(filters.model!)) {
      const modelScope = { brand: filters.brand, model: filters.model };
      let view: KnowledgeCatalog | undefined;
      const expand = () => view ??= navigation(modelScope, key);
      return { ...state.catalog, get common() { return expand().common; },
        get selected() { return expand().selected; }, library: selectLibrary(state, filters) };
    }
    const selected = navigation(filters, key);
    return filters.collection || filters.kind || filters.topic || filters.entryType || filters.entry || filters.q || filters.page || filters.role
      ? { ...selected, library: selectLibrary(state, filters) } : selected;
  };
}

/** Keep the interleaved archive/learning order without projecting every
 * edition for a page of 20 titles. The slot and ID caches belong to this
 * immutable generation. An old catalog can still serve its own pages. */
function catalogLibrary(chunks: KnowledgeChunk[], learning: LearningEntry[], sources: Map<string, SourceMetadata>) {
  const pairs = Math.min(chunks.length, learning.length);
  const total = chunks.length + learning.length;
  const entries: LibraryRow[] = [];
  let complete = false;
  let positions: Map<string, number> | undefined;
  const immutable = Object.isFrozen(chunks) && Object.isFrozen(learning);
  function archiveRow(raw: KnowledgeChunk): LibraryRow {
    const row = { raw, models: modelsOf(raw, sources) };
    if (!immutable) return { entry: displayEntry(row) };
    return row;
  }
  function sourceAt(position: number): KnowledgeChunk | LearningEntry {
    if (position < pairs * 2) {
      const index = Math.floor(position / 2);
      return position % 2 ? learning[index] : chunks[index];
    }
    return chunks.length > pairs ? chunks[position - pairs] : learning[position - pairs];
  }
  function project(position: number, keep: boolean): LibraryRow {
    if (entries[position]) return entries[position];
    const item = sourceAt(position);
    const row: LibraryRow = 'collection' in item ? { entry: item } : archiveRow(item);
    if (keep && !('collection' in item) && item.editionEvidence) row.editions = item.editionEvidence.map(archiveRow);
    // Plain pages expose only the primary row. Do not retain a partial
    // projection that could hide alternate editions from later searches.
    if (keep) entries[position] = row;
    return row;
  }
  function all() {
    if (!complete) {
      for (let position = 0; position < total; position++) project(position, true);
      complete = true;
    }
    return entries;
  }
  let general: LibraryRow[] | undefined;
  function learningOnly() {
    return general ??= learning.map((_, index) => project(index < pairs ? index * 2 + 1 : pairs + index, true));
  }
  function get(id: string) {
    if (!positions) {
      positions = new Map<string, number>();
      for (let position = 0; position < total; position++) {
        positions.set(entries[position] ? rowId(entries[position]) : sourceAt(position).entryId!, position);
      }
    }
    const position = positions.get(id);
    return position === undefined ? undefined : project(position, true);
  }
  function page(start: number, end: number) {
    const selected: LibraryEntry[] = [];
    for (let position = start; position < Math.min(total, end); position++) {
      selected.push(displayEntry(project(position, false)));
    }
    return selected;
  }
  // Standalone callers can pass mutable arrays. Preserve their original
  // eager projection. Published snapshot arrays are frozen before selection.
  if (!immutable) all();
  return { all, get, page, total, learningOnly };
}

function libraryCandidates(state: CatalogState, filters: CatalogFilters, brand?: string): readonly LibraryRow[] {
  if (filters.entry) {
    const row = state.library.get(filters.entry);
    return row ? [row] : [];
  }
  if (!filters.model) {
    return filters.collection === 'learning' || filters.kind === 'general' || filters.kind === 'terminology' || filters.topic
      ? state.library.learningOnly() : state.library.all();
  }
  const views = brand ? state.chunksByModel.get(brand)?.get(filters.model) : undefined;
  if (!views) return [];
  const existing = state.modelLibraryRows.get(views);
  if (existing) return existing;
  // Keep the existing row order and the set of IDs from every applicable edition.
  const ids = new Set(views.map(chunk => chunk.entryId!));
  const candidates = [...ids].map(id => state.library.get(id)!);
  return state.modelLibraryRows.remember(views, candidates);
}

// For a corpus-wide text search, retain a compact negative filter per
// block, never a second copy of all normalized paragraphs. A positive
// probe still needs all terms in one edition. Folded filter bytes are
// copied so sparse blocks do not keep the 64 KiB scratch buffer alive.
const textBlocks = new WeakMap<readonly LibraryRow[], Uint8Array[]>();
function* broadSearch(state: CatalogState, rows: readonly LibraryRow[], terms: string[], matches: (row: SearchableLibraryEntry) => boolean) {
  const probes = searchProbes(terms);
  const blockSize = 384;
  let blocks = textBlocks.get(rows);
  if (!blocks) textBlocks.set(rows, blocks = []);
  for (let i = 0; i < rows.length; i += blockSize) {
    const at = i / blockSize;
    if (blocks[at] && !mayContain(blocks[at], probes)) continue;
    const collect: string[] | undefined = blocks[at] ? undefined : [];
    for (let j = i; j < Math.min(i + blockSize, rows.length); j++) {
      const row = rows[j];
      let found: SearchableLibraryEntry | undefined;
      for (const candidate of row.editions ? [row, ...row.editions] : [row]) {
        const text = state.searchText.get(candidate) ?? normalizedRow(candidate);
        collect?.push(text);
        if (!found && terms.every(term => text.includes(term)) && matches(candidate)) {
          found = candidate;
          if (!collect) break;
        }
      }
      if (found) yield found;
    }
    if (collect) blocks[at] = indexSearchBlock(collect).slice();
  }
}

// A pasted knowledge ID is also a substring search. Index every occurrence,
// including references in the body and alternate editions, not just the row ID.
// The array identity ties the index to the current immutable snapshot and model.
const idOccurrences = new WeakMap<readonly LibraryRow[], { token: string; position: number }[]>();

function narrowByKnowledgeId(state: CatalogState, rows: readonly LibraryRow[], terms: readonly string[]): readonly LibraryRow[] {
  const prefix = terms.find(isKnowledgeIdTerm);
  if (!prefix || rows.length < 64) return rows;
  let sorted = idOccurrences.get(rows);
  if (!sorted) {
    const occurrences: { token: string; position: number }[] = [];
    for (let position = 0; position < rows.length; position++) {
      const row = rows[position];
      const add = (candidate: SearchableLibraryEntry) => {
        // Reading a pasted ID must not populate the full-text cache for
        // the entire collection. A RegExp match can also hold its parent
        // string in V8. Keep only the independent, short ASCII identifier.
        const text = state.searchText.get(candidate) ?? normalizedRow(candidate);
        const id = rowId(candidate).toLowerCase();
        for (const token of knowledgeIdTokens(text)) {
          occurrences.push({ token: token === id ? id : token.split('').join(''), position });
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
  const terms = libraryTerms(query);
  const citation = libraryCitation(terms);
  const brand = filters.model ? canonicalCatalogBrand(filters.brand) : undefined;
  const matchesScope = (row: SearchableLibraryEntry) =>
    (!filters.entry || rowId(row) === filters.entry) && matchesLibraryFilters(filterFields(row), filters, brand);
  const matchesView = (row: SearchableLibraryEntry) => {
    if (!matchesScope(row)) return false;
    if (citation) return rowId(row) === citation.entry && (row.entry ? row.entry.collection === 'archive'
      && row.entry.sourceId === citation.source : row.raw!.sourceId === citation.source);
    if (!terms.length) return true;
    const text = searchableText(state, row);
    return terms.every(term => text.includes(term));
  };
  const unfiltered = collection === 'all' && !filters.model && !filters.kind && !filters.topic &&
    !filters.entryType && !filters.entry && !filters.role && terms.length === 0;
  // A page change need not scan the whole collection again. Keep only one
  // unscoped category, with no free text, machine data or user identifiers.
  const category = !unfiltered && !filters.model && !filters.topic && !filters.entryType &&
    !filters.entry && !filters.role && terms.length === 0;
  const prior = category && state.categoryPage;
  const listing = prior && prior.collection === collection && prior.kind === filters.kind ? prior.matches : undefined;
  const matches = listing ?? [];
  if (!unfiltered && !listing) {
    const rows = citation ? libraryCandidates(state, { entry: citation.entry }) : libraryCandidates(state, filters, brand);
    if (rows.length > 8192 && terms.length && !filters.model) {
      for (const hit of broadSearch(state, rows, terms, matchesScope)) matches.push(hit);
    } else {
      for (const row of narrowByKnowledgeId(state, rows, terms)) {
        const match = matchesView(row) ? row : row.editions?.find(matchesView);
        if (match) matches.push(match);
      }
    }
    if (category) state.categoryPage = { kind: filters.kind, collection, matches };
  }
  const pageSize = 20;
  const requested = Number(filters.page ?? '1');
  const total = unfiltered ? state.library.total : matches.length;
  const page = Math.min(Number.isSafeInteger(requested) && requested > 0 ? requested : 1, Math.max(1, Math.ceil(total / pageSize)));
  const start = (page - 1) * pageSize;
  return { collection, query, page, pageSize, total,
    entries: unfiltered ? state.library.page(start, start + pageSize) : matches.slice(start, start + pageSize).map(displayEntry) };
}

export function asEntry(chunk: KnowledgeChunk): CatalogEntry {
  return projectEntry(chunk, false);
}

// Snapshot rows have two nested values, both already immutable. Share those
// references only for published selections. Mutable standalone projections
// still own their arrays and page objects, even with a frozen input row.
function projectEntry(chunk: KnowledgeChunk, published: boolean): CatalogEntry {
  const entry: CatalogEntry = {
    entryId: chunk.entryId!, title: titleOf(chunk),
    entryType: chunk.entryType!, content: chunk.text, sourceId: chunk.sourceId!,
    sourceUrl: chunk.sourceUrl!, locator: chunk.locator!, version: chunk.version!,
    scopeBoundary: chunk.scopeBoundary!, status: chunk.status!, knowledgePath: chunk.source,
  };
  if (chunk.sourceTitle) entry.sourceTitle = chunk.sourceTitle;
  if (chunk.pages) entry.pages = published && Object.isFrozen(chunk.pages) ? chunk.pages : { ...chunk.pages };
  if (chunk.roles) {
    entry.roles = published && Object.isFrozen(chunk.roles) ? chunk.roles : [...chunk.roles];
    entry.roleBasis = chunk.roleBasis;
  }
  if (chunk.riskLevel) entry.riskLevel = chunk.riskLevel;
  // These keys have always been present, including when undefined.
  entry.configuration = chunk.configuration;
  entry.driveConfiguration = chunk.driveConfiguration;
  entry.emissionStage = chunk.emissionStage;
  return published && Object.isFrozen(entry.pages) && Object.isFrozen(entry.roles) ? Object.freeze(entry) : entry;
}

// Do not build a complete part directory for a request for 20 titles.
// A component or part lookup builds it once for the current model only.
function modelComponents(current: CatalogState, rows: KnowledgeChunk[]) {
  const components = new Map<string, { all: KnowledgeChunk[]; parts: Map<string, KnowledgeChunk[]> }>();
  for (const row of rows) {
    for (const link of linksForSource(current.links.get(row.entryId!)!, row.sourceId!)) {
      let component = components.get(link.component_id);
      if (!component) {
        component = { all: [], parts: new Map() };
        components.set(link.component_id, component);
      }
      component.all.push(row);
      for (const id of link.part_ids) {
        const group = component.parts.get(id) ?? [];
        group.push(row);
        component.parts.set(id, group);
      }
    }
  }
  return components;
}

function selectKnowledgeCatalog(current: CatalogState, filters: CatalogFilters): KnowledgeCatalog {
  let displayed: Map<KnowledgeChunk, CatalogEntry> | undefined;
  let previous: Map<KnowledgeChunk, CatalogEntry> | undefined;
  const { result, selectedRows } = selectCatalogScope(current.catalog, current.commonDefinition, filters,
    (brand, model) => {
      if (!brand || !model) return current.chunks;
      const rows = current.chunksByModel.get(brand)!.get(model)!;
      if (current.browsing?.rows !== rows) {
        previous = current.browsing?.displayed;
        current.browsing = { rows, displayed: new Map() };
      }
      const view = current.browsing;
      displayed = view.displayed;
      if (!filters.component) return rows;
      view.components ??= modelComponents(current, rows);
      const group = view.components.get(filters.component);
      return (filters.part ? group?.parts.get(filters.part) : group?.all) ?? [];
    },
    (row, component, part) => includesLink(linksForSource(current.links.get(row.entryId!)!, row.sourceId!), component, part),
    current.projectCommon);
  let visible = selectedRows;
  if (result.selected && filters.evidencePage) {
    const terms = libraryTerms(filters.evidenceQuery ?? '');
    const matches = terms.length ? selectedRows.filter(row => matchesMachineEvidence(asEntry(row), terms)) : selectedRows;
    const { start, end, evidence } = evidenceWindow(filters, matches.length);
    result.selected.evidence = evidence;
    visible = matches.slice(start, end);
  }
  if (result.selected) result.selected.entries = visible.map(row => {
    // The server freezes published responses deeply. Standalone, mutable
    // consumers must still receive a new projection on every selection.
    // Only identical immutable edition objects in the new selection
    // may reuse a projection. Never retain the previous model's list.
    const prior = displayed?.get(row) ?? previous?.get(row);
    if (prior && Object.isFrozen(prior) && Object.isFrozen(row)) {
      if (previous) displayed?.set(row, prior);
      return prior;
    }
    const entry = projectEntry(row, current.publishedEntries);
    if (Object.isFrozen(row)) displayed?.set(row, entry);
    return entry;
  });
  return result;
}
