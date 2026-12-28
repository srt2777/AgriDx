import type { CommonKnowledgeFramework } from './common-knowledge';
/** Knowledge browsing follows the archived index. Counts never imply full-machine validation. */
export interface CatalogCounts {
  entryCount: number;
  faultCount: number;
  sourceCount: number;
  /** Distinct archived entry types attached to this taxonomy node. */
  entryTypes?: string[];
  /** Entries per reviewed role (entry-roles.jsonl) in this node; untagged entries are only in `untagged`. */
  roleCoverage: RoleCoverage;
  /** Reviewed risk labels only; absent in older catalog responses. Never inferred from roles or symptoms. */
  riskCoverage?: RiskCoverage;
}

export interface CatalogPart extends CatalogCounts {
  id: string;
  name: string;
}

export interface CatalogComponent extends CatalogCounts {
  id: string;
  name: string;
  parts: CatalogPart[];
  /** Entries whose evidence does not identify a specific part. */
  unresolvedPartCount: number;
}

export interface CatalogModel extends CatalogCounts {
  id: string;
  name: string;
  scope: 'exact' | 'series' | 'pending';
  machineType: '拖拉机' | '配套导航系统' | '待核实';
  components: CatalogComponent[];
}

export interface CatalogBrand extends CatalogCounts {
  id: string;
  name: string;
  models: CatalogModel[];
}

export type KnowledgeRole = 'symptom' | 'cause' | 'check' | 'action' | 'retest';
export const KNOWLEDGE_ROLES: readonly KnowledgeRole[] = ['symptom', 'cause', 'check', 'action', 'retest'];
export interface RoleCoverage {
  symptom: number; cause: number; check: number; action: number; retest: number;
  /** Entries with at least one role. */
  tagged: number;
  /** Diagnostic entries not yet tagged (pending human review); not the same as "no role". */
  untagged: number;
}
export interface RiskCoverage {
  high: number;
  medium: number;
  low: number;
  reviewed: number;
  /** Diagnostic archive entries with no reviewed risk label; not equivalent to low risk. */
  unreviewed: number;
}
export interface KnowledgePages { pdf?: string; printed?: string }

export interface CatalogEntry {
  entryId: string;
  title: string;
  entryType: string;
  /** The indexed fact's primary or independently reviewed, model-matched edition body. */
  content: string;
  sourceId: string;
  sourceUrl: string;
  locator: string;
  version: string;
  scopeBoundary: string;
  status: string;
  knowledgePath: string;
  sourceTitle?: string;
  pages?: KnowledgePages;
  roles?: KnowledgeRole[];
  roleBasis?: '原文标记' | '人工核对';
  riskLevel?: 'high' | 'medium' | 'low';
  configuration?: 'CAB' | 'ROPS';
  driveConfiguration?: '2WD' | '4WD';
  emissionStage?: '国三' | '国四';
}

export interface CatalogSelection {
  brand: string;
  model: string;
  component?: string;
  part?: string;
  /** One row per applicable (fact, manual). Distinct fact counts are published on the directory nodes. */
  entries: CatalogEntry[];
  /** Optional. Legacy consumers can still request the complete selection. */
  evidence?: { page: number; pageSize: 20; total: number; query: string };
  gaps: string[];
  configuration?: 'CAB' | 'ROPS';
  driveConfiguration?: '2WD' | '4WD';
  emissionStage?: '国三' | '国四';
}

export interface LearningEntry {
  learningKind?: 'terminology';
  guidance?: import('./guidance').GuidanceCitation;
  sourceUrl?: string;
  collection: 'learning';
  entryId: string;
  title: string;
  entryType: '通识学习';
  content: string;
  topic: string;
  status: string;
  knowledgePath: string;
  diagnosticEvidence: false;
}

export type LibraryEntry = LearningEntry | (CatalogEntry & {
  collection: 'archive';
  brand: string;
  models: string[];
});

/** Disjoint browsing groups derived from existing index metadata, not new evidence. */
export const LIBRARY_KINDS = ['archive', 'general', 'terminology'] as const;
export type LibraryKind = typeof LIBRARY_KINDS[number];
export interface KnowledgeOrganization {
  counts: Record<LibraryKind, number>;
  archiveTypes: { name: string; count: number }[];
  topics: { kind: 'general' | 'terminology'; name: string; count: number }[];
}

export interface KnowledgeLibrary {
  collection: 'all' | 'archive' | 'learning';
  query: string;
  page: number;
  pageSize: number;
  total: number;
  entries: LibraryEntry[];
}

export const MANUAL_COLLECTION_TYPES = ['operator', 'repair', 'operatorMaintenance', 'installation'] as const;
type ManualType = typeof MANUAL_COLLECTION_TYPES[number];
interface ManualCount { manuals: number; physicalPages: number }

export interface ManualCollectionStats {
  asOf: string;
  wholeManuals: number;
  wholePhysicalPages: number;
  completeSplitManuals: number;
  splitPhysicalPages: number;
  reviewedDrafts: number;
  // Earlier snapshots did not count attachment and product improvement instructions.
  byType?: Record<Exclude<ManualType, 'installation'>, ManualCount> & { installation?: ManualCount };
  processing?: {
    preparedPages: number;
    ocrPages: number;
    candidateSections: number;
    distinctTextSegments: number;
    pageLedger?: {
      observedAt: string;
      pagesWithCandidates: number;
      pagesAwaitingRecognition: number;
      pagesAwaitingTextRepair: number;
      pagesWithFormalCitations: number;
      pagesWithDraftCitations: number;
    };
  };
}

export function isManualCollectionStats(value: unknown): value is ManualCollectionStats {
  if (typeof value !== 'object' || !value) return false;
  const stats = value as Partial<ManualCollectionStats>;
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (!(typeof stats.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stats.asOf) &&
    count(stats.wholeManuals) && count(stats.wholePhysicalPages) && stats.wholePhysicalPages >= stats.wholeManuals &&
    count(stats.completeSplitManuals) && count(stats.splitPhysicalPages) && stats.splitPhysicalPages >= stats.completeSplitManuals &&
    count(stats.reviewedDrafts))) return false;
  const totalPages = stats.wholePhysicalPages + stats.splitPhysicalPages;
  const byType = stats.byType;
  if (byType !== undefined) {
    if (!byType || typeof byType !== 'object') return false;
    const types = MANUAL_COLLECTION_TYPES
      .filter(type => type !== 'installation' || Object.hasOwn(byType, type))
      .map(type => byType[type]!);
    if (!types.every(type => type && count(type.manuals) && count(type.physicalPages) && type.physicalPages >= type.manuals)) return false;
    if (types.reduce((total, type) => total + type.manuals, 0) !== stats.wholeManuals + stats.completeSplitManuals ||
        types.reduce((total, type) => total + type.physicalPages, 0) !== totalPages) return false;
  }
  const progress = stats.processing;
  if (progress === undefined) return true;
  if (!(progress && count(progress.preparedPages) && progress.preparedPages <= totalPages &&
    count(progress.ocrPages) && progress.ocrPages <= progress.preparedPages && count(progress.candidateSections) &&
    count(progress.distinctTextSegments) && progress.distinctTextSegments <= progress.candidateSections)) return false;
  const ledger = progress.pageLedger;
  return ledger === undefined || (!!ledger &&
    typeof ledger.observedAt === 'string' && Number.isFinite(Date.parse(ledger.observedAt)) &&
    count(ledger.pagesWithCandidates) && count(ledger.pagesAwaitingRecognition) && count(ledger.pagesAwaitingTextRepair) &&
    ledger.pagesWithCandidates + ledger.pagesAwaitingRecognition + ledger.pagesAwaitingTextRepair <= progress.preparedPages &&
    count(ledger.pagesWithFormalCitations) && ledger.pagesWithFormalCitations <= progress.preparedPages &&
    count(ledger.pagesWithDraftCitations) && ledger.pagesWithDraftCitations <= progress.preparedPages);
}

export interface KnowledgeCatalog {
  totals: {
    entries: number;
    archivedEntries: number;
    learningEntries: number;
    sources: number;
    brands: number;
    models: number;
    faultEntries: number;
    mappedEntries: number;
  };
  /** Knowledge-base release from the same immutable snapshot; null if metadata is unavailable. */
  kbVersion?: string | null;
  /** SHA over hierarchy.json + entries.jsonl + sources.json; moves on any classification/entry change. */
  snapshotSha256?: string | null;
  /** Collection checkpoint. Counts of live Agent entries are calculated separately above. */
  manualCollection?: ManualCollectionStats;
  expansion: { targetLabel: '1w+'; countingUnit: 'indexed-entry'; status: 'planned' | 'reached' };
  brands: CatalogBrand[];
  /** Derived from the same snapshot, preserving the original records and meanings. */
  organization?: KnowledgeOrganization;
  selected?: CatalogSelection;
  library?: KnowledgeLibrary;
  limitations: string[];
  common?: CommonKnowledgeFramework;
}

export interface CatalogFilters {
  brand?: string;
  model?: string;
  component?: string;
  part?: string;
  symptom?: string;
  configuration?: 'CAB' | 'ROPS';
  driveConfiguration?: '2WD' | '4WD';
  emissionStage?: '国三' | '国四';
  collection?: KnowledgeLibrary['collection'];
  kind?: LibraryKind;
  topic?: string;
  entryType?: string;
  entry?: string;
  q?: string;
  page?: string;
  /** Page through a machine's evidence without changing the library page. */
  evidencePage?: string;
  evidenceQuery?: string;
  /** Library search: only entries tagged with this role. */
  role?: KnowledgeRole;
}

export const CATALOG_FILTER_KEYS = ['brand', 'model', 'component', 'part', 'symptom', 'configuration', 'driveConfiguration', 'emissionStage', 'collection', 'kind', 'topic', 'entryType', 'entry', 'q', 'page', 'role', 'evidencePage', 'evidenceQuery'] as const;
export function validCatalogCondition(key: typeof CATALOG_FILTER_KEYS[number], value: string): boolean {
  if (key === 'configuration') return ['CAB', 'ROPS'].includes(value);
  if (key === 'driveConfiguration') return ['2WD', '4WD'].includes(value);
  if (key === 'emissionStage') return ['国三', '国四'].includes(value);
  if (key === 'collection') return ['all', 'archive', 'learning'].includes(value);
  if (key === 'kind') return (LIBRARY_KINDS as readonly string[]).includes(value);
  if (key === 'role') return (KNOWLEDGE_ROLES as readonly string[]).includes(value);
  if (key === 'page' || key === 'evidencePage') return /^[1-9]\d{0,5}$/.test(value);
  return true;
}

/** Parse the same finite set of filters in Express and the static preview.
 * Cache-busting and other unrelated parameters must not trigger a full snapshot. */
export function readCatalogFilters(params: URLSearchParams): CatalogFilters {
  const filters: CatalogFilters = {};
  for (const key of CATALOG_FILTER_KEYS) {
    const values = params.getAll(key);
    if (!values.length) continue;
    const value = values[0].trim();
    if (values.length > 1 || !value || values[0].length > 100) {
      throw new RangeError('目录筛选须为非空文本（各上限100字符）');
    }
    if (!validCatalogCondition(key, value)) throw new RangeError('配置或排放筛选值无效');
    Object.assign(filters, { [key]: value });
  }
  if ((filters.evidencePage && !filters.model) || (filters.evidenceQuery && !filters.evidencePage)) {
    throw new RangeError('机型资料分页须指定品牌和完整型号，范围内搜索须同时指定页码');
  }
  if ((filters.model && !filters.brand) || (filters.component && !filters.model) || (filters.part && !filters.component)) {
    throw new RangeError('请依次选择品牌、完整型号、组件和零部件');
  }
  return filters;
}

/** 3.5.10起来源品牌统一为主品牌，子品牌/产品线另存；旧标签筛选仍映射到主品牌。 */
export const LEGACY_BRAND_LABELS: Readonly<Record<string, string>> = {
  雷沃欧豹: '雷沃',
  雷沃阿波斯: '雷沃',
  '千寻位置 / 千耘': '千寻位置',
};

export function canonicalCatalogBrand(brand: string | undefined): string | undefined {
  return brand === undefined ? undefined : LEGACY_BRAND_LABELS[brand] ?? brand;
}
