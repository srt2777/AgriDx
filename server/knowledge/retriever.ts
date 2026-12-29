import { separateBrakeWords, weakBrake, differentExhaustColour, exhaustColour, exhaustTableQuestion, mentionsExhaustColour } from './operator-language';
import { headingOverlap } from './heading-overlap';
import { indexedBody, snapshotModelKeys } from './index-inputs';
import { handoffKind, publicationKey, publicationMatches, publicationPositions, publicationRequest,
  publicationTerms, type PublicationRequest } from './publication-lookup';
import { isWheelTable as isElectronicWheelTable, wheelChapter } from './electronic-width';
import { snapshotSubjects, tableSubjects } from '../../shared/table-subjects';
import { addToScope, PositionIndex, ScopePosting, scopePositions } from './position-index';
import { indexedCell, cellReading, cellRequest, isIndexedCell } from './table-selection';
import { engineRequest, engineRows, isElectronicEngineRow, isEngineRow } from './engine-trouble';
import { isWheelTable, wheelTableKeys, wheelTableSubjects } from './wheel-table';
import { figureLabelKeys, figureLabelQuery, isFigureLabel, standaloneFigureId } from './figure-legend';
import { axleMarketConflict, axleBook, axleNeedsSerial, isAxleEntry, axleIndexKeys } from './axle-chart';
/**
 * 本地轻量 RAG
 *
 * 设计原则：
 * - 不引入向量库 / ES / Redis / LangChain。
 * - 启动时扫描 server/knowledge/ 下的 .md，并加载拖拉机归档索引中的独立条目。
 * - 查询时用关键词重叠打分（中文 bigram + 英文 token），取 top-K 片段。
 * - 普通症状检索与精确查表共用同一代快照，只把命中的证据交给对话。
 * - 未来接入 PDF/Word 时，只需在 loadAll() 里加新解析器，返回 {path, heading, text}。
 */
import crypto from 'node:crypto';
import { parsePages } from './pages';
import { evidenceEditions, type KnowledgeChunk, type DiagnosticMetadata } from './types';
export type { KnowledgeChunk, DiagnosticMetadata } from './types';
import { loadRetrievalData, peekRetrievalData, type RetrievalData, type IndexedChunk } from './retrieval-data';
import { archiveApplicability, archiveModelKey, archiveModelKeys, canonicalBrand, publicationIdsIn, queryWithoutIdentity, referenceVocabulary, requestedEntryIds, resolveScope, type ResolvedScope, type RetrievalContext } from './scope';
import { MANUAL_TOPIC, manualTopicMatches, printedFieldRequest, reportedFaultTopic } from './manual-topic';
import { frontTreadSubjects } from './front-tread';
import { indexedTableEngines, sriModelEngines } from './sri-engines';
import { sriSpeedIndexKeys, sriSpeedSubjects } from './sri-speed';
import { groundSpeedSubjects } from './ground-speed';
import { standaloneTyreField, tyreFieldMatches } from './tyre-lookup';
import { fenderBook, fenderColumn, fenderIndexKeys, pairedFenderText } from './fender-chart';
import { rimTreadIndexKey, rimTreadLocator, rimTreadSubjects } from './rim-tread';
import { rearTreadLookup } from './rear-tread';
import { hasIndexedReference, isAirFilterManualEntry, isAirFilterManualLookup, isManualDirectoryLookup, isManualValueLookup, isMasseyTransmissionLookup, masseyFigureReferenceMatches, masseyMountingFigures, masseyPtoProcedureMatches, matchesManualLookupTerm, pressureChartSubjects, weightChartSubjects, mentionsEntryId, referenceVerification, requiredDiagnosticCoverage } from './evidence';
import { buildVectorIndex, rankVectorCandidates, VECTOR_ONLY_ARCHIVE_LIMIT, VECTOR_ONLY_LEARNING_LIMIT, type VectorIndex } from './vectorRecall';
import { requestedFaultCodes, documentedFaultCodeRange, documentedSpnFmiRows, faultCodeKey, integerDisplayCode, controllerTableMatches, matchesSingleFaultRow, asksForPrintedFaultCodeComparison, type FaultCodeQuery, type FaultCodeClarification } from './fault-codes';
import { faultSymptomPhrases, normalizeFaultSymptom } from './fault-symptom';
import { electronicCodeManual, equipmentQuestion, serialQuestion } from './controller-details';
import { componentsForEvidence } from './common';

const MAX_CHUNKS_IN_PROMPT = 6;
export const DEFAULT_PROMPT_CONTEXT_MAX_CHARS = 8000;
const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 128;
const NON_DIAGNOSTIC_TYPES = new Set(['机型资料', '资料缺口', '资料索引', '资料核验', '系统适用边界', '通识学习']);
const COMMON_RAIL = /共轨|common[\s‐‑–-]*rail/i;
const HIGH_PRESSURE_FUEL = /高压(?:燃油|柴油|喷射|喷油)|high[\s‐‑–-]*pressure\s+(?:fuel|diesel|injection)/i;

// ---- 启动时索引 ----
let chunks: KnowledgeChunk[] = [];
let index: IndexedChunk[] = [];
let editionsByPosition = new Map<number, IndexedChunk[]>();
let positionsByEntryId = new PositionIndex();
let publicationRows: PositionIndex | undefined;
// Per-edition legend keys are intentionally separate from symptom recall.
// null records a non-unique key: never resolve ambiguity by document order.
let engineTables = new Map<string, KnowledgeChunk[]>();
let selectedCells = new Map<string, KnowledgeChunk | null>();
let figureLabels = new Map<string, IndexedChunk | null>();
// Build only the printed book being consulted. Positions refer to the
// generation's immutable evidence views. Different manuals can use the
// same tyre and column for different readings.
type ChartIndex = {
  offsets: PositionIndex;
  rim: boolean; axle: boolean; wheel: boolean; sri: boolean;
};
const chartRows = new Map<string, number[]>();
const chartIndexes = new Map<string, ChartIndex>();
const legendRows = new Map<string, IndexedChunk[]>();
let pendingCells: KnowledgeChunk[] = [];

function manualCharts(manual: string): ChartIndex | undefined {
  const pending = chartRows.get(manual);
  if (!pending) return chartIndexes.get(manual);
  const result: ChartIndex = { offsets: new PositionIndex(), rim: false, axle: false, wheel: false, sri: false };
  function include(view: IndexedChunk, position: number) {
    if (view.chunk.requiredManualNumber !== manual || isEngineRow(view.chunk) || isFigureLabel(view.chunk)) return;
    const groups = view.requiredSubjects;
    if (!groups) return;
    const fender = fenderIndexKeys(groups);
    const rim = fender?.[0] ?? rimTreadIndexKey(groups);
    const axle = !rim && isAxleEntry(view.chunk) ? axleIndexKeys(groups) : undefined;
    const wheel = !rim && !axle && isWheelTable(view.chunk) ? wheelTableKeys(groups) : undefined;
    const keys = rim ? fender ?? [rim] : axle ?? wheel ?? sriSpeedIndexKeys(groups);
    if (!keys) return;
    if (rim) result.rim = true;
    else if (axle) result.axle = true;
    else if (wheel) result.wheel = true;
    else result.sri = true;
    for (const key of keys) result.offsets.add(key, position);
  }
  for (const position of pending) {
    const editions = editionsByPosition.get(position);
    if (editions) for (const view of editions) include(view, position);
    else include(index[position], position);
  }
  chartIndexes.set(manual, result);
  chartRows.delete(manual);
  return result;
}

function legendEntry(manual: string, query: string) {
  const rows = legendRows.get(manual);
  if (rows) {
    for (const view of rows) for (const term of figureLabelKeys(view.chunk)) {
      const key = manual + ':' + term;
      figureLabels.set(key, figureLabels.has(key) ? null : view);
    }
    legendRows.delete(manual);
  }
  return figureLabels.get(manual + ':' + query)?.chunk;
}

function selectedEntry(key: string) {
  if (pendingCells.length) {
    const cells = new Map<string, KnowledgeChunk | null>();
    for (const chunk of pendingCells) {
      const cell = indexedCell(chunk);
      if (cell) for (const alias of cell.keys) {
        // A second claim to the same cell invalidates this lookup.
        cells.set(alias, cells.has(alias) ? null : chunk);
      }
    }
    selectedCells = cells;
    pendingCells = [];
  }
  return selectedCells.get(key);
}
// Keep the original snapshot offsets for both vector ranking and citations.
// A row requiring a direct reference or a full table lookup can never be
// admitted by the broad question path. Mixed editions still need ranking.
let generalPositions: number[] = [];
let positionsByBrand = new Map<string, ScopePosting>();
let positionsByModel = new Map<string, ScopePosting>();
let seriesPendingPositions = new ScopePosting();
let learningPositions: number[] = [];
let generation = 0;
let preparedSnapshot: RetrievalData | undefined;

// Check the set of published IDs before a compact fault-table readout.
// In particular, a top-k result cannot tell us whether another row was
// excluded by applicability, review or ranking. Do not start a new read.
export function printedCauseRows() {
  if (!preparedSnapshot || preparedSnapshot !== peekRetrievalData()) return [];
  return chunks.filter(row => row.entryId?.startsWith('TF1000-'));
}
let manualScopesByModel = new Map<string, KnowledgeChunk[]>();
let manualSeriesScopes: KnowledgeChunk[] = [];
let chunksByFaultNumber = new Map<string, { controller?: string; chunk: KnowledgeChunk }[]>();
let faultRangeViews: { range: NonNullable<ReturnType<typeof documentedFaultCodeRange>>; chunk: KnowledgeChunk }[] = [];
let singleRowViews: KnowledgeChunk[] = [];
const controllerBooks = new Set<string>();
const controllerModels = new Set<string>();
let spnFmiTables: KnowledgeChunk[] = [];
let threeFieldCodeScopes: KnowledgeChunk[] = [];
let integerCodeScopes: KnowledgeChunk[] = [];
let displayCodeScopes: KnowledgeChunk[] = [];
let retrievalRequests = 0;
let cacheHits = 0;
let scoringPasses = 0;
const retrievalCache = new Map<string, { expiresAt: number; chunks: KnowledgeChunk[] }>();
const manualAvailabilityCache = new Map<string, { available: boolean | undefined }>();
/** 检索选项：vectorRecall 缺省开启；关掉只用于加向量前后的对照验收。 */
export interface RetrieveOptions {
  vectorRecall?: boolean;
  /** Local, request-specific edition reader. Used only to order eligible hits. */
  preferManualField?: (row: KnowledgeChunk) => boolean;
}
/** 向量索引按快照 generation 缓存；快照切换时重建，不跨代复用。 */
let vectorIndex: VectorIndex | undefined;
let vectorIndexGeneration = -1;
/** 供测试与阈值校准直接对生产索引做召回探查；诊断服务仍只走 retrieve()。 */
export function getVectorIndex(): VectorIndex {
  if (!vectorIndex || vectorIndexGeneration !== generation) {
    // A multi-edition fact has one vector position. Its shared heading can recall it,
    // while its edition-specific body contributes only after the machine scope is known.
    // Preserve canonical offsets, including holes for code rows, identification
    // drawings and exact chart cells. These never compete for symptom recall.
    let next = 0;
    vectorIndex = buildVectorIndex({ length: index.length, textAt(position) {
      if (generalPositions[next] !== position) return '';
      next++;
      const item = index[position];
      if (editionsByPosition.has(position)) return item.heading;
      // One vector query must not populate the full text cache for
      // unrelated models. Keyword matches still use their warmed text.
      return item.haystack || searchBody(item.chunk, item.heading);
    } });
    vectorIndexGeneration = generation;
  }
  return vectorIndex;
}

/** Import-time parsing handles both current six-field cards and older bullet labels. */
function diagnosticFields(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  let current: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^(?:[-*]\s+)?([^：:\n]{1,35})[：:]\s*(.*)$/);
    if (match) {
      current = match[1].trim();
      fields.set(current, [fields.get(current), match[2]].filter(Boolean).join('\n'));
    } else if (current && line.trim() && !/^[-*]\s/.test(line)) {
      fields.set(current, `${fields.get(current)}\n${line.trim()}`);
    } else if (/^[-*]\s/.test(line)) {
      current = undefined;
    }
  }
  return fields;
}

function substantiveClauses(value: string): string[] {
  return value.replace(/[*_`]/g, '').split(/[。；;\n]/).map((clause) => clause.trim())
    .filter((clause) => clause.length >= 4 && !/^(?:资料不足|资料缺口|待补|待核实|尚待|暂无|未知|无资料|未提供|未给出|未记录|未确认|不提供|没有提供)/.test(clause))
    .filter((clause) => !/(?:原文|原表|本页|手册|资料|该页|本条|此条).{0,15}(?:未给|未列|未提供|没有给|没有列|没有提供|不提供)/.test(clause))
    .filter((clause) => !/(?:维护|操作|保养)[／/](?:维护|操作|保养)主题|不表示实车(?:已经|已(?:发生)?)故障|未(?:把|将)该主题(?:列为|作为)独立故障|按本机手册补充|相关内容待补/.test(clause))
    // Matching identity/configuration is important, but is not a diagnostic check of a component.
    .filter((clause) => !/^(?:先|首先|仅|必须)?(?:匹配|确认|核对|核实|补充).{0,8}(?:完整机型|机型|型号|品牌|版本|版次|实际配置|市场|排放|手册编号)/.test(clause))
    .filter((clause) => !/^(?:未配相应附件|不按国四整机|不扩展|仅限|仅适用|适用限制)/.test(clause));
}

function headingWithoutId(chunk: KnowledgeChunk): string {
  return chunk.entryId && chunk.heading.includes('｜') ? chunk.heading.split('｜').slice(1).join('｜') : chunk.heading;
}

/** Coverage means source content exists, never that the actual machine has been diagnosed. */
export function deriveDiagnosticMetadata(chunk: KnowledgeChunk): DiagnosticMetadata {
  // Reference tables have no diagnostic coverage. Only symptom/cause
  // fields and the heading can still affect their risk classification.
  const diagnostic = Boolean(chunk.entryId) && chunk.diagnosticEvidence !== false && !NON_DIAGNOSTIC_TYPES.has(chunk.entryType ?? '');
  // Only these field endings can match the readers below. Whitespace
  // between a heading and the delimiter is allowed by diagnosticFields.
  const fields = /(?:现象|症状|原因|选摘|步骤|方法|排查|核对|方向|变速配置|建议|边界)\s*[：:]/.test(chunk.text)
    ? diagnosticFields(chunk.text) : undefined;
  const fieldText = (labels: RegExp) => fields ? [...fields].filter(([label]) => labels.test(label))
    .map(([, value]) => value).join('\n') : '';
  const symptom = fieldText(/^(?:故障现象|适用现象|现象|故障症状|症状)$/);
  const causes = fieldText(/(?:可能原因(?:选摘)?|故障原因|故障表.*原因)$/);
  const checks = fieldText(/^(?:诊断步骤|检查方法|检查步骤|排查步骤|故障排查|初步核对|核对方向|原文核对方向|原文方向|初步方向|必须先区分变速配置)$/);
  const repair = fieldText(/^(?:维修建议|维修方法|维修步骤|处理建议|处理方法|对应处理方向|原文处理方向|手册处理方向|维修边界|整理维修边界)$/);
  const heading = headingWithoutId(chunk);
  const coverage = {
    symptom: diagnostic && (substantiveClauses(symptom).length > 0 || (!symptom && /不能|无法|不转|不着|不足|故障|打滑|异常|过热|过高|跑偏|沉重|泄漏|漏油|失效|失灵|不起|无力|异响|冒.*烟/.test(heading))),
    causes: diagnostic && substantiveClauses(causes).length > 0,
    checks: diagnostic && substantiveClauses(checks).some((clause) => /检查|核查|核对|核实|对照|查看|观察|确认|区分|记录|检测|测量|排查|检验|识别|复核/.test(clause)),
    repair: diagnostic && substantiveClauses(repair).some((clause) => /更换|调整|紧固|修理|修复|清洁|清洗|清理|补充|补加|纠正|排除|维护|保养|润滑|降挡|减载|减少|停机|停止|联系|维修人员|经销商|专业人员/.test(clause)),
  };
  // Routine closing warnings may mention high-pressure systems even in a lamp or horn entry.
  // Classify the fault itself, not generic safety/footer text or applicability declarations.
  const riskText = `${heading}\n${symptom}\n${causes}`;
  const highRisk = /制动|刹车|转向|方向盘|高压|共轨|动力输出轴|\bpto\b|液压.{0,12}(?:喷射|泄漏|漏油)|(?<!不)着火|起火|火灾|失控|自动驾驶|无人|失联|断联|通信中断/i.test(riskText);
  return { coverage, riskLevel: highRisk ? 'high' : coverage.symptom ? 'low' : 'unknown' };
}

export function prepareChunk(chunk: KnowledgeChunk): IndexedChunk {
  return indexChunk(chunk, false);
}

function searchBody(chunk: KnowledgeChunk, heading: string) {
  const body = chunk.entryId ? indexedBody(chunk.text) : chunk.text;
  return (heading + '\n' + body).toLowerCase();
}

// A materialized search string always contains the heading separator. Only
// private, frozen server rows use the empty marker. Serialization calls
// prepareChunk, which always emits the complete lexical representation.
function searchText(view: IndexedChunk): string {
  if (!view.haystack) view.haystack = searchBody(view.chunk, view.heading);
  return view.haystack;
}

function deferredHandbook(chunk: KnowledgeChunk) {
  return chunk.entryType === '机型资料' || chunk.entryType === '操作/维护知识' || chunk.entryType === '安全操作' ||
    chunk.entryId?.startsWith('KB-JD-SI50-ASM-');
}

// This is also the boundary for callers that read a row without ranking it.
function materializeHandbook(chunk: KnowledgeChunk): KnowledgeChunk {
  return !chunk.diagnosticMetadata && deferredHandbook(chunk)
    ? { ...chunk, diagnosticMetadata: deriveDiagnosticMetadata(chunk) } : chunk;
}

function indexChunk(chunk: KnowledgeChunk, deferReference: boolean, subjects = tableSubjects,
  engines = sriModelEngines): IndexedChunk {
  const heading = headingWithoutId(chunk).toLowerCase();
  const manualTopic = chunk.text.includes('- 检索主题：') ? MANUAL_TOPIC.exec(chunk.text)?.[1] : undefined;
  const { figures, required } = subjects(chunk.text);
  const boxes = !chunk.text.includes('- 查表答疑：') ? [] : [...chunk.text.matchAll(/^- 查表答疑：([^｜\r\n]+)｜/gm)].flatMap(match =>
    match[1].toUpperCase().split('、').filter(term => /^PLB-[A-Z](?:-\d+)?$/.test(term)));
  // Prepare published handbook rows on demand. A display-code projection
  // or derived edition can change the input text; keep its original metadata.
  // Compiled exports and mutable inputs still materialize the full record.
  const defer = deferReference && deferredHandbook(chunk) && !chunk.diagnosticMetadata &&
    !chunk.faultCodes && !chunk.trialSample && !chunk.spnFmiTable && Object.isFrozen(chunk);
  return { chunk: defer ? chunk : { ...chunk, diagnosticMetadata: deriveDiagnosticMetadata(chunk) },
    heading, haystack: defer ? '' : searchBody(chunk, heading),
    ...(manualTopic ? { manualTopic } : {}),
    figureSubjects: figures.length ? figures : undefined,
    tableBoxes: boxes.length ? boxes : undefined,
    // A separately cited edition has its own validated figure line but
    // no primary search terms. Use that exact cell, never its sibling's.
    requiredSubjects: required ??
      (figures.length === 1 && (rimTreadIndexKey(figures[0]) || sriSpeedIndexKeys(figures[0]) ||
        isAxleEntry(chunk) && axleIndexKeys(figures[0]) || isWheelTable(chunk) && wheelTableKeys(figures[0]))
        ? figures[0] : undefined),
    tableSymptom: chunk.entryType === '维护/故障知识' && chunk.text.includes('原表可能原因')
      ? normalizeFaultSymptom(chunk.text.match(/^[-*]\s+故障现象[：:]\s*(.+)$/m)?.[1] ?? '') : undefined,
    // Match every discriminator read by archiveApplicability, including
    // gates expressed as predicates on the title ID and scope note.
    applicabilityKey: JSON.stringify([chunk.sourceId, chunk.brand, chunk.model, chunk.models, chunk.requiresExactModel, chunk.requiresBrand,
      chunk.trialSample, chunk.spnFmiTable, Boolean(chunk.spnFmiTable && chunk.scopeBoundary?.includes('英文出口版')),
      Boolean(!chunk.engineModel && chunk.entryId?.includes('-SRI-P') && chunk.scopeBoundary?.includes('封面列 ')),
      Boolean(chunk.scopeBoundary?.includes('非排放认证与 Tier 1/Stage I 认证发动机')),
      engines(chunk), chunk.engineModel, chunk.requiredEngineSerialRange, chunk.requiredEngineBrand, chunk.requiredEngineFuel, chunk.configuration, chunk.driveConfiguration, chunk.requiresExplicitDrive, chunk.powershiftEdition, chunk.version, chunk.requiredMarket, chunk.requiredManualIssue, chunk.requiredManualNumber, chunk.requiredServiceOption, chunk.requiredAttachment, chunk.requiredBrakeSystem, chunk.emissionStage, chunk.emissionStageUnknown, chunk.minimumMachineSerial, chunk.maximumMachineSerial, chunk.allowReferenceWithoutMachineSerial]) };
}

/** Cache stores public static documents only; returned arrays/metadata cannot mutate it. */
function cloneChunk(chunk: KnowledgeChunk): KnowledgeChunk {
  return { ...chunk,
    ...(chunk.guidance ? { guidance: { ...chunk.guidance } } : {}),
    models: chunk.models ? [...chunk.models] : undefined,
    faultCodes: chunk.faultCodes ? [...chunk.faultCodes] : undefined,
    roles: chunk.roles ? [...chunk.roles] : undefined,
    pages: chunk.pages ? { ...chunk.pages } : undefined,
    indexedReference: chunk.indexedReference ? Object.freeze({ ...chunk.indexedReference }) : undefined,
    diagnosticMetadata: chunk.diagnosticMetadata ? { ...chunk.diagnosticMetadata,
      coverage: { ...chunk.diagnosticMetadata.coverage } }
      : deferredHandbook(chunk) ? deriveDiagnosticMetadata(chunk) : undefined,
    relevance: chunk.relevance ? { ...chunk.relevance } : undefined,
    retrieval: chunk.retrieval ? { ...chunk.retrieval, basis: [...chunk.retrieval.basis] } : undefined,
  };
}

function requiresDirectLookup(view: IndexedChunk): boolean {
  const { chunk } = view;
  const topic = view.requiredSubjects?.[0]?.[0];
  return !!(chunk.entryId?.includes('-RIM-FND-') || topic?.startsWith('轮辋表型') ||
    topic?.startsWith('表速配置') || isFigureLabel(chunk) || isEngineRow(chunk) || isIndexedCell(chunk) ||
    isWheelTable(chunk) || isAxleEntry(chunk));
}

/** One decision for the server and the sharded browser export. A mixed
 * fact remains eligible if at least one edition can explain a symptom. */
export function directLookupOnly(first: IndexedChunk, editions?: readonly IndexedChunk[]): boolean {
  return !!(first.chunk.singleFaultRow || handoffKind(first.chunk.entryId) || isFigureLabel(first.chunk) ||
    (editions ? editions.every(requiresDirectLookup) : requiresDirectLookup(first)));
}

/** Prepare scoring metadata once for each successfully published immutable snapshot. */
function prepareSnapshot(snapshot: RetrievalData | undefined): void {
  if (preparedSnapshot === snapshot) return;
  const editions = new Map<number, IndexedChunk[]>();
  // Intern only the exact serialized key within this build. Each view
  // retains its own subject, verification, citation and model gates.
  const keys = new Map<string, string>();
  const subjects = snapshot?.prepared ? tableSubjects : snapshotSubjects();
  const engines = indexedTableEngines();
  const prepare = (chunk: KnowledgeChunk) => {
    const view = indexChunk(chunk, !snapshot?.prepared, subjects, engines);
    const key = view.applicabilityKey;
    const shared = keys.get(key);
    if (shared === undefined) keys.set(key, key);
    else view.applicabilityKey = shared;
    return view;
  };
  const nextIndex = snapshot?.chunks.map((chunk, position) => {
    const prepared = snapshot.prepared?.[position];
    if (prepared) {
      if (!Array.isArray(prepared)) return prepared;
      editions.set(position, prepared);
      return prepared[0];
    }
    // An unchanged server document retains object identity only after every
    // input has been checked again. Reuse just lexical metadata, never query
    // results, filters, model registries or a browser's compiled shard.
    if (!snapshot.prepared && preparedSnapshot && !preparedSnapshot.prepared && Object.isFrozen(chunk)) {
      // An insertion in an early shard can move every later entry. The ID
      // is only a hint to find the old offset. Require the exact immutable
      // instance again, including its evidence editions, before reusing it.
      const prior = chunk === preparedSnapshot.chunks[position] ? position :
        chunk.entryId ? positionsByEntryId.first(chunk.entryId) : undefined;
      if (prior !== undefined && chunk === preparedSnapshot.chunks[prior] && index[prior]) {
        const views = editionsByPosition.get(prior);
        if (views) editions.set(position, views);
        return index[prior];
      }
    }
    if (!chunk.editionEvidence) return prepare(chunk);
    const evidence = evidenceEditions(chunk);
    // evidenceEditions omits the sibling list from a private primary copy.
    // Restore immutability before ranking, so it can defer its search text
    // and diagnostic fields just like the other views of this same fact.
    if (!snapshot.prepared && Object.isFrozen(chunk)) Object.freeze(evidence[0]);
    const views = evidence.map(prepare);
    editions.set(position, views);
    return views[0];
  }) ?? [];
  editionsByPosition = editions;
  index = nextIndex;
  chunks = nextIndex.map(item => item.chunk);
  preparedSnapshot = snapshot;
  const manualIds = new Set(snapshot?.manualSourceIds);
  const allViews = nextIndex.slice();
  for (const views of editions.values()) {
    for (let i = 1; i < views.length; i++) allViews.push(views[i]);
  }
  // Status is parsed solely from the exact review text, never from a
  // neighboring entry, model or manual. Keep this cache local to the build.
  const reviewStates = new Map<string | undefined, ReturnType<typeof referenceVerification>>();
  function review(status?: string) {
    const cached = reviewStates.get(status);
    if (cached !== undefined) return cached;
    const state = referenceVerification(status);
    reviewStates.set(status, state);
    return state;
  }
  controllerBooks.clear();
  // Each edition has its own selector, scope, and original chapter.
  selectedCells = new Map();
  pendingCells = [];
  controllerModels.clear();
  singleRowViews = [];
  const scopes = new Map<string, KnowledgeChunk>();
  for (const { chunk, applicabilityKey } of allViews) {
    if (chunk.sourceId && manualIds.has(chunk.sourceId)) scopes.set(applicabilityKey, chunk);
    if (chunk.singleFaultRow && review(chunk.status) === 'verified') singleRowViews.push(chunk);
    if (isIndexedCell(chunk)) pendingCells.push(chunk);
    if (!chunk.controllerRow || !chunk.requiredManualNumber || review(chunk.status) !== 'verified') continue;
    controllerBooks.add(chunk.requiredManualNumber);
    for (const key of archiveModelKeys(chunk)) controllerModels.add(key);
  }
  const manualScopes = [...scopes.values()];
  // Limit manual availability checks to scopes which could match the first
  // named model. archiveApplicability still verifies every model and condition.
  manualScopesByModel = new Map();
  manualSeriesScopes = [];
  for (const chunk of manualScopes) {
    if (chunk.model === '具体系列待核实') {
      manualSeriesScopes.push(chunk);
      continue;
    }
    for (const model of new Set(archiveModelKeys(chunk))) {
      const scopes = manualScopesByModel.get(model) ?? [];
      scopes.push(chunk);
      manualScopesByModel.set(model, scopes);
    }
  }
  chunksByFaultNumber = new Map();
  faultRangeViews = [];
  spnFmiTables = [];
  positionsByEntryId = new PositionIndex();
  publicationRows = undefined;
  chartRows.clear();
  chartIndexes.clear();
  legendRows.clear();
  engineTables = new Map();
  figureLabels = new Map();
  generalPositions = [];
  positionsByBrand = new Map();
  positionsByModel = new Map();
  seriesPendingPositions = new ScopePosting();
  learningPositions = [];
  const displayScopes = new Map<string, KnowledgeChunk>();
  const threeFieldScopes = new Map<string, KnowledgeChunk>();
  const integerScopes = new Map<string, KnowledgeChunk>();
  const modelKeys = snapshotModelKeys(archiveModelKeys);
  const brandKeys = new Map<string, string | undefined>();
  const brandKey = (brand?: string) => {
    if (!brand) return undefined;
    if (!brandKeys.has(brand)) brandKeys.set(brand, canonicalBrand(brand));
    return brandKeys.get(brand);
  };
  const indexChart = (view: IndexedChunk, position: number) => {
    const manual = view.chunk.requiredManualNumber;
    if (!manual) return;
    if (isEngineRow(view.chunk)) {
      const rows = engineTables.get(manual) ?? [];
      rows.push(view.chunk);
      engineTables.set(manual, rows);
      return;
    }
    if (isFigureLabel(view.chunk)) {
      if (review(view.chunk.status) !== 'verified' || !hasIndexedReference(view.chunk)) return;
      const labels = legendRows.get(manual) ?? [];
      labels.push(view);
      legendRows.set(manual, labels);
      return;
    }
    if (!view.requiredSubjects) return;
    const positions = chartRows.get(manual) ?? [];
    if (positions.at(-1) !== position) positions.push(position);
    chartRows.set(manual, positions);
  };
  for (const [position, { chunk }] of nextIndex.entries()) {
    // Index only dedicated chart cards. Positions refer to this snapshot,
    // so the usual applicability, verification and evidence checks still run.
    // Keep an edition's own manual and aliases searchable. A shared cell
    // contributes one candidate position even when several editions match.
    const chartViews = editionsByPosition.get(position);
    if (chartViews) {
      for (const view of chartViews) indexChart(view, position);
    } else if (chunk.requiredManualNumber) indexChart(nextIndex[position], position);
    const direct = directLookupOnly(nextIndex[position], chartViews);
    if (!direct) generalPositions.push(position);
    if (chunk.entryId) positionsByEntryId.add(chunk.entryId, position);
    if (chunk.entryType === '通识学习' && chunk.diagnosticEvidence === false) {
      if (!direct) learningPositions.push(position);
      continue;
    }
    if (!chunk.entryId) continue;
    if (!chartViews) {
      if (chunk.model === '具体系列待核实') seriesPendingPositions.add(position, direct);
      const brand = brandKey(chunk.brand);
      if (brand) addToScope(positionsByBrand, brand, position, direct);
      for (const key of modelKeys(chunk)) if (key) addToScope(positionsByModel, key, position, direct);
      continue;
    }
    const brands = new Set<string>();
    const models = new Set<string>();
    let pending = false;
    for (const view of chartViews) {
      const row = view.chunk;
      if (row.model === '具体系列待核实') pending = true;
      const brand = brandKey(row.brand);
      if (brand) brands.add(brand);
      for (const key of modelKeys(row)) if (key) models.add(key);
    }
    if (pending) seriesPendingPositions.add(position, direct);
    for (const brand of brands) addToScope(positionsByBrand, brand, position, direct);
    for (const key of models) addToScope(positionsByModel, key, position, direct);
  }
  for (const { chunk, applicabilityKey } of allViews) {
    if (review(chunk.status) === 'failed') continue;
    if (chunk.entryType === '维护/故障知识' && chunk.requiredManualNumber && review(chunk.status) === 'verified') {
      const range = documentedFaultCodeRange(chunk.text);
      if (range) faultRangeViews.push({ range, chunk });
    }
    if (chunk.spnFmiTable) {
      if (review(chunk.status) !== 'verified') continue;
      spnFmiTables.push(chunk);
      const source = chunk.text.split('\n').filter(line => !line.startsWith('- 报码释义：')).join('\n');
      for (const { code, meaning } of documentedSpnFmiRows(chunk.text)) {
        const key = faultCodeKey(code);
        const matching = chunksByFaultNumber.get(key) ?? [];
        // A code match exposes just the selected row, under the original archive ID and page.
        matching.push({ chunk: { ...chunk, singleFaultRow: true, faultCodes: [code],
          text: '- 手册要点：' + code + '，' + meaning + '\n' + source } });
        chunksByFaultNumber.set(key, matching);
      }
      continue;
    }
    for (const code of chunk.faultCodes ?? []) {
      const [prefixOrCode, number] = code.split(' ');
      const controller = number ? prefixOrCode : undefined;
      const key = number ? faultCodeKey(number) : prefixOrCode;
      const matching = chunksByFaultNumber.get(key) ?? [];
      matching.push({ controller, chunk });
      chunksByFaultNumber.set(key, matching);
      if (key.startsWith('ERROR-')) displayScopes.set(applicabilityKey, chunk);
      if (key.includes('/')) threeFieldScopes.set(applicabilityKey, chunk);
      if (integerDisplayCode.test(key)) integerScopes.set(applicabilityKey, chunk);
    }
  }
  displayCodeScopes = [...displayScopes.values()];
  threeFieldCodeScopes = [...threeFieldScopes.values()];
  integerCodeScopes = [...integerScopes.values()];
  // Release stale postings even if the next query never needs vectors.
  vectorIndex = undefined;
  vectorIndexGeneration = -1;
  generation++;
  publicCitations.clear();
  retrievalCache.clear();
  manualAvailabilityCache.clear();
}

/** Browsers without module workers share the page with a compiled reader.
 * Drop its derived maps on exit, without touching a server snapshot. */
export function releaseCompiledIndex() {
  if (!preparedSnapshot?.prepared) return;
  prepareSnapshot(undefined);
}

// Adjacent ID lookups in one publication can share the parsed *public*
// scope, never an answer. Only cache an exact catalogue context with no
// user observations. A serial, if present, must be the printed lower bound.
// Keep ID width and every surrounding byte because parsing uses offsets.
type CitationInput = { symptomText: string; scope: ResolvedScope; terms: ReturnType<typeof symptomTokens> };
// Only a fully parsed public handbook citation may share identity-free
// tokenization. Applicability and edition choice are always recomputed.
const noChartSelectors = new Set<string>();
const publicCitations = new Map<string, CitationInput>();
const publicReference = /^(?:(?:北美版|欧洲版|英文出口版|澳大利亚版|日本版|简体中文出口版|中国版|美国版)，)?(?:版次 ([A-Z]\d{1,2}|\d{2}[A-Z]{3}\d{4})，)?(?:查阅|查看|查询) (KB-JD-[A-Z0-9-]+)(?:，随车手册 (OM[A-Z]+\d+[A-Z]?)(?: ([A-Z]\d{1,2}|\d{2}[A-Z]{3}\d{4}))?)?(?:，整机序列号 ([A-Z0-9]{6,17}))?$/;

function publicCitation(query: string, context: RetrievalContext, requested: Set<string>): CitationInput | undefined {
  if (requested.size !== 1 || context.brand !== '约翰迪尔' || !context.model ||
      context.machineType !== '拖拉机' || context.engineModel || context.faultCodes?.length) return;
  const match = publicReference.exec(query);
  if (!match || !requested.has(match[2])) return;
  const version = referenceVocabulary(match[2]);
  if (version === undefined) return;
  const record = chunks[positionsByEntryId.first(match[2]) ?? -1];
  if (!record || record.brand !== context.brand || !record.models?.includes(context.model) ||
      (match[1] && match[1] !== record.requiredManualIssue) ||
      (match[3] && match[3] !== record.requiredManualNumber) ||
      (match[4] && match[4] !== record.requiredManualIssue) ||
      (match[5] && match[5] !== record.minimumMachineSerial)) return;
  const key = availabilityKey(version + '/' + query.replace(match[2], ' '.repeat(match[2].length)), context);
  if (!key) return;
  const prior = publicCitations.get(key);
  if (prior) return prior;
  const symptomText = queryWithoutIdentity(query);
  const parsed = { symptomText, scope: resolveScope(query, context),
    terms: symptomTokens(symptomText.replace(GENERIC_QUERY_WORDS, ' ')) };
  if (publicCitations.size >= 128) publicCitations.delete(publicCitations.keys().next().value!);
  publicCitations.set(key, parsed);
  return parsed;
}

function availabilityKey(query: string, context: RetrievalContext): string | undefined {
  return typeof crypto.createHash === 'function'
    ? crypto.createHash('sha256').update(JSON.stringify([query, context])).digest('hex') : undefined;
}

function rememberManualAvailability(query: string, context: RetrievalContext, scope: ReturnType<typeof resolveScope>): boolean | undefined {
  const model = scope.models.find(name => name !== '国三' && name !== '国四');
  const applies = (chunk: KnowledgeChunk) => archiveApplicability(chunk, scope) !== undefined;
  const available = scope.identityConflict || scope.ambiguous || !scope.tractorArchive || !model
    ? undefined : Boolean(manualScopesByModel.get(model)?.some(applies) || manualSeriesScopes.some(applies));
  const key = availabilityKey(query, context);
  if (key) {
    if (manualAvailabilityCache.size >= CACHE_MAX_ENTRIES) manualAvailabilityCache.delete(manualAvailabilityCache.keys().next().value!);
    manualAvailabilityCache.set(key, { available });
  }
  return available;
}

/** Source availability is independent of topic ranking; never infer "no manual" from zero hits. */
export function hasApplicableManual(query: string, context: RetrievalContext = {}): boolean | undefined {
  const snapshot = peekRetrievalData();
  if (!snapshot) return undefined;
  prepareSnapshot(snapshot);
  const key = availabilityKey(query, context);
  const cached = key ? manualAvailabilityCache.get(key) : undefined;
  return cached ? cached.available : rememberManualAvailability(query, context, resolveScope(query, context));
}

/** Same one retrieval, plus independently checked source availability. Coverage belongs to the router. */
export function retrieveWithDiagnostics(query: string, k = MAX_CHUNKS_IN_PROMPT, context: RetrievalContext = {}, options: RetrieveOptions = {}) {
  const found = retrieve(query, k, context, options);
  const manualAvailable = hasApplicableManual(query, context);
  const outcome = manualAvailable === false ? 'no_manual' as const : found.length ? 'insufficient_evidence' as const : 'no_results' as const;
  const { ambiguity, clarification } = getFaultCodeDiagnostics(query, context);
  return { chunks: found, manualAvailable, outcome, ...(ambiguity.length ? { faultCodeAmbiguity: ambiguity } : {}),
    ...(clarification ? { faultCodeClarification: clarification } : {}) };
}

export function getFaultCodeAmbiguity(query: string, context: RetrievalContext) {
  return getFaultCodeDiagnostics(query, context).ambiguity;
}

export function getFaultCodeDiagnostics(query: string, context: RetrievalContext) {
  const evidence = chunksByFaultNumber.size ? findFaultCodeEvidence(query, context, resolveScope(query, context)) : undefined;
  return { ambiguity: evidence?.ambiguity ?? [], clarification: evidence?.clarification };
}

/**
 * An unsupported code is a lookup miss, not a diagnosis. Offer a field the
 * driver can read, without returning any candidate explanation or range.
 */
export function unmatchedControllerReading(query: string, context: RetrievalContext) {
  if (!controllerBooks.size || !/\d{1,7}[.．]\d{1,2}/.test(query) ||
      !/(?:仪表|屏幕|报码|报错|故障码|错误码|代码|控制单元|控制器|什么(?:意思|含义)|啥意思)/.test(query)) return;
  const readings = requestedFaultCodes(query, context.faultCodes ?? []);
  // A bare reading must have a display label. Do not promote an
  // arbitrary decimal or a quantity to a fault code.
  const bare = !readings.length && /(?:仪表(?:盘)?报|故障码|报码|错误码)\s*[:：]?\s*(\d{1,7}\.\d{1,2})(?=\s*(?:是什么|什么意思|啥意思|[？?。！!]|$))/.exec(query);
  const reading = bare ? { number: bare[1], controller: undefined } : readings.length === 1 ? readings[0] : undefined;
  if (!reading || !/^\d{1,7}\.\d{1,2}$/.test(reading.number)) return;
  const scope = resolveScope(query, context);
  if (scope.brand !== '约翰迪尔' || scope.models.length !== 1 || scope.identityConflict || scope.ambiguous) return;
  if (!controllerModels.has(scope.models[0]) && !scope.manualNumbers?.some(number => controllerBooks.has(number))) return;
  const code = reading.controller ? reading.controller + ' ' + reading.number : reading.number;
  if (scope.customBuild) {
    return { kind: 'modified', code, lead: '改装车要按实际安装的控制器认码。', prompt: '仪表或控制器铭牌上写的厂家和型号是什么？' };
  }
  if (!reading.controller) {
    return { kind: 'digits', code, lead: '这串数字要和控制器代号一起核对。', prompt: '数字左边还有哪些字母或数字？看不到的话，说说同屏的图标也行。' };
  }
  return { kind: 'unmatched', code, lead: '暂未匹配到这台车的同版报码行。', prompt: '报码时车有什么变化，还是只有仪表提示？' };
}

/** Look up the missing field only. No code meaning, limit or source is
 * returned. A subsequent answer must still pass the normal retrieval gate. */
export function nextControllerQuestion(request: FaultCodeQuery, query: string, context: RetrievalContext) {
  const candidates = chunksByFaultNumber.get(faultCodeKey(request.number));
  if (!request.controller || !candidates || !context.model || !context.brand || context.faultCodes?.length) return;
  const scope = resolveScope(query, context);
  const electronic = electronicCodeManual(scope.manualNumbers?.[0]);
  if (scope.models.length !== 1 || scope.manualNumbers?.length !== 1 || new Set(scope.manualIssues).size !== (electronic ? 0 : 1) ||
      scope.incompatibleChineseExport || scope.electric) return;
  const questions = new Map<string, { text: string; options?: string[] }>();
  for (const { chunk, controller } of candidates) {
    if (scope.regionalManualMarket && !(chunk.controllerRow && chunk.requiredMarket === 'CN')) continue;
    if (!chunk.singleFaultRow || controller !== request.controller || !chunk.faultCodes ||
        !matchesSingleFaultRow(chunk.faultCodes, request) || chunk.entryType === '资料核验' ||
        !(electronic && chunk.controllerRow && chunk.entryId?.includes('-OMV-DC-') ||
          chunk.requiredMarket === 'EXPORT' && chunk.version?.includes('简体中文出口版') ||
          chunk.controllerRow && chunk.requiredMarket === 'CN' && chunk.version?.includes('中国版')) ||
        chunk.requiredManualNumber !== scope.manualNumbers[0] || chunk.requiredManualIssue !== scope.manualIssues?.[0] ||
        referenceVerification(chunk.status) !== 'verified' ||
        !(chunk.status?.startsWith('自动复核通过') || chunk.status === '引用选页已核对。' ||
          electronic && chunk.status === '已对照网页正文。')) continue;
    // Compare only the identity fields when deciding what to ask. Preserve
    // every supplied constraint, in particular an out-of-range serial.
    const identity = { ...chunk, requiredServiceOption: undefined, requiredAttachment: undefined };
    const missingSerial = !!identity.minimumMachineSerial && !scope.machineSerial;
    if (missingSerial) {
      if (!/^\d{6}$/.test(identity.minimumMachineSerial!) || /(?:序列号|整机号|整机编号|\bPIN\b)/i.test(query)) continue;
      delete identity.minimumMachineSerial;
      delete identity.maximumMachineSerial;
    }
    if (archiveApplicability(identity, scope) !== 'matched') continue;
    const option = chunk.controllerRow && (chunk.requiredAttachment === 'front_pto' && !scope.frontPto ||
        chunk.requiredAttachment === 'air_conditioning' && !scope.airConditioning) ? chunk.requiredAttachment :
      chunk.requiredAttachment === 'front_hitch' && !scope.frontHitch ||
        chunk.requiredAttachment === 'front_axle_suspension' && !scope.frontAxleSuspension
      ? chunk.requiredAttachment : chunk.requiredServiceOption && !scope.serviceOptions?.includes(chunk.requiredServiceOption)
        ? chunk.requiredServiceOption : undefined;
    const q = missingSerial ? { text: serialQuestion } : option && equipmentQuestion(option, query);
    if (q) questions.set(q.text, q);
  }
  if (questions.size === 1) return questions.values().next().value;
}

/** Explain a missing identity field without returning an inapplicable row's condition or action. */
export function japaneseCodeScopeHint(query: string, context: RetrievalContext) {
  if (!singleRowViews.length || !context.faultCodes?.length &&
      !/(?:SPN|FMI)\s*[:：=#]?\s*\d|\b(?:P[A-F0-9]{4}|U[0-3][A-F0-9]{3})\b|\b3J\d{3}-\d{4}-\d\b|\d{1,7}\.\d{1,2}\b/i.test(query)) return;
  const scope = resolveScope(query, context);
  if (!scope.tractorArchive || scope.ambiguous || scope.identityConflict || scope.electric) return;
  const views = singleRowViews.filter(view => view.requiredMarket === 'JP' && (!scope.brand || view.brand === scope.brand));
  if (!views.length) return;
  const requests = requestedFaultCodes(queryWithoutIdentity(query), context.faultCodes ?? []);
  const partial = /(?<![a-z0-9])SPN\s*[:：=#]?\s*(\d{1,7})(?![a-z0-9.])/i.exec(query);
  const namedManual = scope.manualNumbers?.some(number => views.some(view => view.version === number));
  if (!requests.length && !partial && !namedManual) return;
  const knownNumber = requests.some(r => views.some(v => v.faultCodes?.some(code => faultCodeKey(code.split(' ').at(-1)!) === faultCodeKey(r.number)))) ||
    !!partial && views.some(v => v.faultCodes?.some(code => code.split(' ')[1]?.split('.')[0] === String(Number(partial[1]))));
  const model = scope.models.length === 1 ? scope.models[0] : undefined;
  const applicableModels = model ? views.filter(v => v.models?.some(m => archiveModelKey(m) === model)) : [];
  if (!applicableModels.length) {
    if (!scope.brand || !knownNumber && !namedManual) return;
    const book = views[0].brand + '日本版故障表';
    return {text: model ? `这些已核${book}的封面没有列出${context.model ?? model.toUpperCase()}。` :
      `要选定${book}的原页，需要完整机型。`, question:'请核对铭牌型号、销售市场或随车手册品番，以及仪表显示的控制器、完整 SPN/FMI 或 P 码。'};
  }
  const view = applicableModels[0];
  const book = `${view.brand} ${context.model ?? view.models?.find(m => archiveModelKey(m) === model)} 的日本版手册品番为 ${view.version}`;
  if (scope.incompatibleJapaneseMarket || !scope.japaneseEdition && !scope.matchedOnboardManual) {
    return {text: book + '。这些表行只适用于所列日本市场版本。', question:'请核对实车交付市场、随车手册品番和仪表控制器。中国交付版本需要相应的原厂表。'};
  }
  if (scope.manualNumbers?.length && !scope.manualNumbers.every(id => applicableModels.some(v => v.version === id))) {
    const printed = /印刷(?:页脚)?\s*第?\s*(\d+)\s*页/.exec(query)?.[1];
    const ids = new Set(views.filter(v => scope.manualNumbers!.includes(v.version!) && printed && v.pages?.printed === printed).map(v=>v.entryId));
    const matching = applicableModels.filter(v => ids.has(v.entryId) || requests.some(r => matchesSingleFaultRow(v.faultCodes!,r)));
    const locators = [...new Set(matching.map(v => v.locator))];
    return {text: book + '。' + (locators.length === 1 ? '本机型对应的原表见' + locators[0] + '。' : ''),
      question:'请确认手中手册封面的型号与品番，再按该册页脚定位。'};
  }
  if (!requests.length || requests.some(r => r.incomplete || r.number.includes('.') && !r.controller && !r.spnFmi)) {
    if (!requests.length && !partial) return;
    return {text:'目前抄录的信息不足以选定同一个故障表行。',question:'请完整记录仪表的控制器、SPN 和 FMI，或原表列出的完整 P 码。'};
  }
  if (applicableModels.some(v => requests.every(r => matchesSingleFaultRow(v.faultCodes!,r)))) return;
  const owners = new Set(applicableModels.flatMap(v => (v.faultCodes ?? []).filter(code => code.includes('.')).filter(code =>
    requests.some(r => faultCodeKey(code.split(' ')[1]) === faultCodeKey(r.number) || v.faultCodes?.includes(r.number))).map(code => code.split(' ')[0])));
  return {text: (owners.size === 1 ? `相关已核表行的控制器是 ${[...owners][0]}。` : '') +
    '这组报码无法与所选手册中的同一条已核原表行对应。',
    question:'请按仪表复核控制器、完整报码和 FMI，并在本机型、本品番的对应行查处置。'};
}

function spnFmiTableGap(requests: readonly FaultCodeQuery[], scope: ResolvedScope) {
  if (!requests.length) return;
  if (!scope.tractorArchive || scope.ambiguous || scope.identityConflict || scope.electric) return;
  const spns = new Set(requests.flatMap(r => r.number.startsWith('SPN ') ? String(Number(r.number.slice(4))) :
    r.number.includes('.') ? String(Number(r.number.split('.')[0])) : []));
  const knownSpn = spns.size > 0 && spnFmiTables.some(table => (!scope.brand || table.brand === scope.brand) &&
    table.faultCodes?.some(code => spns.has(faultCodeKey(code).split('.')[0])));
  // A unit followed by a decimal, such as MPa 1.25, can resemble a controller code.
  // An entry in an SPN/FMI table is relevant only when labelled or when the SPN is documented.
  if (!knownSpn && !requests.some(r => r.spnFmi || /^(?:SPN|FMI) /.test(r.number))) return;
  const tables = spnFmiTables.filter(table => archiveApplicability(table, scope) === 'matched');
  if (!tables.length) {
    if (scope.brand && knownSpn) {
      return { text: '尚未找到与所报机型和手册版本均相符的故障表行。',
        question: '请核对铭牌完整型号、随车手册编号和语言版本，再抄录同一条报码的 SPN 和 FMI。' };
    }
    return;
  }
  const request = requests[0];
  const text = '这组信息还不能定位到本册故障码表的同一行。';
  if (requests.length === 1 && !request.controller && request.incomplete) {
    const [field, value] = request.number.split(' ');
    if (field === 'SPN') {
      const references = tables.filter(table => table.faultCodes?.some(code => faultCodeKey(code).split('.')[0] === String(Number(value))));
      return { text, question: '请抄录仪表上与 SPN ' + value + ' 同一条报码的 FMI。', references };
    }
    if (field === 'FMI') return { text, question: '请抄录仪表上与 FMI ' + value + ' 同一条报码的 SPN。' };
  }
  if (requests.some(r => r.controller)) return { text: '本册故障表只列 SPN 和 FMI，无法核实所报控制器与这行的对应关系。',
    question: '请核对仪表显示的控制器名称、同一条 SPN/FMI 及随车手册编号。' };
  return { text, question: '请按仪表逐条抄录成对的 SPN 和 FMI，并核对随车手册编号。' };
}

function findFaultCodeEvidence(query: string, context: RetrievalContext, scope: ResolvedScope, topic = queryWithoutIdentity(query)) {
  if (!chunksByFaultNumber.size) return undefined;
  const requests = requestedFaultCodes(topic, context.faultCodes ?? []);
  const compareOriginal = scope.manualNumbers?.length === 1 && asksForPrintedFaultCodeComparison(query);
  const ambiguity: { number: string; controllers: string[] }[] = [];
  const resolved = new Map<KnowledgeChunk, KnowledgeChunk['applicability']>();
  let recognized = false;
  let applicableDisplayTable: boolean | undefined;
  for (const request of requests) {
    const isDotted = request.number.includes('.');
    const isDisplayCode = request.number.startsWith('ERROR-');
    const isThreeFieldCode = request.number.includes('/');
    const known = chunksByFaultNumber.get(isDotted ? faultCodeKey(request.number) : request.number);
    // With missing serial or a stated market, a legacy row without a book
    // must not stand in for the driver's as-yet unidentified controller book.
    const needsEdition = isDotted && !scope.manualNumbers?.length && scope.models.length === 1 &&
      (!scope.machineSerial || /(?:中国版|国行|出口版|出口市场)/.test(query)) && known?.some(({ controller, chunk }) =>
        chunk.controllerRow && controller === request.controller && chunk.brand === scope.brand &&
        archiveModelKeys(chunk).includes(scope.models[0]));
    const eligible = (known ?? []).flatMap(({ controller, chunk }) => {
      if (needsEdition && !chunk.requiredManualNumber) return [];
      if (chunk.entryType === '资料核验' && (!compareOriginal || !request.controller)) return [];
      if (chunk.controllerRow && requests.some(item => !item.controller)) return [];
      if (chunk.singleFaultRow) {
        if (!requests.every(item => matchesSingleFaultRow(chunk.faultCodes!, item)) || archiveApplicability(chunk, scope) !== 'matched') return [];
      } else if (request.controller && controller !== request.controller) return [];
      if (chunk.controllerCodeTable && !controllerTableMatches(query, chunk.version ?? '', chunk.text, controller ? controller + ' ' + request.number : undefined)) return [];
      const applicability = archiveApplicability(chunk, scope);
      return applicability ? [{ controller, chunk, applicability }] : [];
    });
    // Use a printed interval only for an explicitly identified manual and when
    // it supplies the requested code without competing with an individual row.
    if (!eligible.length && requests.length === 1 && isDotted && request.controller && !request.incomplete &&
        scope.manualNumbers?.length === 1 && !scope.identityConflict && !scope.ambiguous) {
      const [number, fmi] = request.number.split('.').map(Number);
      const ranges = faultRangeViews.filter(({ range, chunk }) => range.controller === request.controller &&
        Number(range.fmi) === fmi && number >= range.first && number <= range.last &&
        archiveApplicability(chunk, scope) === 'matched');
      if (ranges.length === 1) {
        recognized = true;
        const { chunk } = ranges[0];
        resolved.set({ ...chunk, singleFaultRow: true, faultCodes: [`${request.controller} ${request.number}`] }, 'matched');
        continue;
      }
    }
    if (integerDisplayCode.test(request.number)) {
      if (!request.explicit || !integerCodeScopes.some(chunk => archiveApplicability(chunk, scope) === 'matched')) continue;
      recognized = true;
      const matching = eligible.filter(({ chunk, applicability }) => {
        if (applicability !== 'matched') return false;
        if (/机械(?:式)?发动机/.test(query) && /机械式发动机不套用/.test(chunk.scopeBoundary || '')) return false;
        if (/(?:没(?:有)?|未)(?:安?装|配备|选装)(?:电子)?(?:前|后)?(?:电控(?:液压)?输出阀|远程阀|EHR)/i.test(query) &&
            /远程阀选配/.test(chunk.scopeBoundary || '')) return false;
        const subsystem = query.match(/\b(?:ECM|EDC|EHR|ADIC|PTO)\b/i)?.[0];
        return !subsystem || chunk.heading.toUpperCase().includes(subsystem.toUpperCase());
      });
      if (scope.brand && scope.models.length === 1 && matching.length === 1) resolved.set(matching[0].chunk, 'matched');
      continue;
    }
    if (isThreeFieldCode) {
      // Keep all three printed fields, including zero padding. Different editions
      // can assign different meanings to the same tuple even on related models.
      if (!known && !(request.explicit && threeFieldCodeScopes.some(chunk => archiveApplicability(chunk, scope) === 'matched'))) continue;
      recognized = true;
      if (request.incomplete) continue;
      const applicable = eligible.filter(item => item.applicability === 'matched');
      if (!scope.brand || scope.models.length !== 1 || applicable.length !== 1) continue;
      resolved.set(applicable[0].chunk, 'matched');
      continue;
    }
    if (isDisplayCode) {
      // Preserve text search for legacy manuals without an indexed display-code table.
      if (!eligible.length) {
        applicableDisplayTable ??= displayCodeScopes.some(chunk => archiveApplicability(chunk, scope) === 'matched');
        if (!applicableDisplayTable) continue;
      }
    } else if (!(isDotted && (request.explicit || request.controller && known?.some(item =>
        item.chunk.controllerCodeTable && archiveApplicability(item.chunk, scope)))) &&
        (!known || (request.controller && !eligible.some(item => item.chunk.singleFaultRow) && !known.some(item => item.controller === request.controller)))) continue;
    // An unlisted code in an applicable table must not recall a differently numbered card.
    recognized = true;
    const controllers = [...new Set(eligible.flatMap(item => item.controller ?? []))].sort();
    if (controllers.length > 1) {
      ambiguity.push({ number: request.number, controllers });
      continue;
    }
    for (const { chunk, applicability } of eligible) {
      if (!request.controller && isDotted && chunk.text.includes('- 报码识别：须提供控制器前缀')) continue;
      resolved.set(chunk, chunk.singleFaultRow || request.controller || !isDotted ? applicability : 'pending');
    }
  }
  let clarification: FaultCodeClarification | undefined;
  const gap = !resolved.size && spnFmiTableGap(requests, scope);
  if (gap) {
    recognized = true;
    clarification = { text: gap.text, question: gap.question };
    // A known SPN can locate a page. Keep all unreported FMI values and meanings out of the Agent context.
    for (const table of gap.references ?? []) {
      const reference = { ...table, faultCodes: undefined, heading: table.entryId + '｜' + requests[0].number + ' 故障表位置',
        text: '- 查阅说明：' + gap.question + '\n- 证据：' + table.locator };
      resolved.set(reference, 'pending');
    }
  }
  return recognized ? { resolved, ambiguity, requests, clarification } : undefined;
}

// Direct document view only. This is not a ranked diagnostic search and
// leaves review and source checks to manualReferenceReply.
export function manualEntryViews(entryId: string): KnowledgeChunk[] {
  const snapshot = peekRetrievalData();
  if (!snapshot) return [];
  prepareSnapshot(snapshot);
  return positionsByEntryId.positions(entryId).flatMap(position =>
    (editionsByPosition.get(position) ?? [index[position]]).map(({ chunk }) => materializeHandbook(chunk)));
}

/** Build only on the first publication query in a generation. No answer text,
 * user input, cross-generation positions or private machine state is retained. */
export function readPublication(request: PublicationRequest, selected: RetrievalContext): KnowledgeChunk[] | undefined {
  const snapshot = peekRetrievalData();
  if (!snapshot) return;
  prepareSnapshot(snapshot);
  if (request.id) return publicationMatches(request, manualEntryViews(request.id), selected);
  if (!publicationRows) {
    const rows = new PositionIndex();
    for (let i = 0; i < index.length; i++) {
      const { chunk } = index[i];
      if (!handoffKind(chunk.entryId)) continue;
      for (const term of publicationTerms(chunk)) rows.add(publicationKey(term), i);
    }
    publicationRows = rows;
  }
  const positions = publicationPositions(request, key => publicationRows!.positions(key));
  if (!positions.length && request.kind !== 'kit' &&
      !(request.kind === 'passage' && request.keys.some(key => key.includes('｜OM')) && request.issue)) return;
  const rows = publicationMatches(request, positions.map(i => index[i].chunk), selected);
  // A shared book or model can have entries in other families. Hand unrelated
  // questions back to the ordinary reader, which still enforces edition gates.
  if (request.kind === 'passage' && !rows.length && !request.issue && !request.page) return;
  return rows;
}

/** Compatibility entry: retrieval, catalog and health share one validated generation. */
export function loadKnowledgeBase(): { fileCount: number; chunkCount: number } {
  const snapshot = loadRetrievalData();
  prepareSnapshot(snapshot);
  return { fileCount: snapshot.fileCount, chunkCount: snapshot.chunks.length };
}

/**
 * 向量召回补位（知识库第 3 步）。
 *
 * 只在 retrieve() 主循环已过硬过滤的 eligiblePositions 里打分：
 * - 关键词已命中的条目：只在 retrieval 上备注“向量语义亦支持（余弦 x.xx）”，
 *   不改 relevance.score、不改排序；向量永远不替关键词决定答案。
 * - 关键词未命中的条目：按余弦取前几名补进 scored 尾部，relevance.score 为 0
 *   （无关键词重叠）、recall 为 'vector'、referenceOnly 为 true；归档最多补
 *   2 条、通识最多补 1 条；通识仍按 2026-10-22 规则标注 generalEvidence。
 * - 结构引用（componentCandidates）里的条目不重复补。
 */
function applyVectorRecall(args: {
  vectorQuery: string;
  scope: ResolvedScope;
  scored: KnowledgeChunk[];
  eligiblePositions: number[];
  keywordScoreByPosition: Map<number, number>;
  scoredByPosition: Map<number, KnowledgeChunk>;
  scoredSources: Set<KnowledgeChunk>;
  componentSources: Set<KnowledgeChunk>;
  selectedEditions: Map<number, IndexedChunk>;
}): void {
  const { vectorQuery, scope, scored, eligiblePositions, keywordScoreByPosition, scoredByPosition, scoredSources, componentSources } = args;
  // 身份词（品牌/型号）与机型通用词已在主路用掉，这里去掉，避免它们主导相似度：
  // 服务层传给检索的 query 自带“东方红 LF1504 拖拉机”前缀，只剩通用词时
  // （如“量子纠缠”），短篇只要含“拖拉机”就能过阈值，造成无中生有的召回。
  // 多取一些候选再按上限截断：前排被关键词命中占满时，后排的仅向量命中仍有机会。
  // Ranking cannot add a result outside the eligibility mask. Avoid
  // building the full index for an empty set (e.g. an excluded edition).
  if (!eligiblePositions.length) return;
  const ranked = rankVectorCandidates(preparedSnapshot?.vectorScan ?? getVectorIndex(), vectorQuery, eligiblePositions, 40);
  let archiveAdded = 0;
  let learningAdded = 0;
  for (const candidate of ranked) {
    const indexed = args.selectedEditions.get(candidate.index) ?? index[candidate.index];
    if (!indexed) continue;
    const c = indexed.chunk;
    const keywordScore = keywordScoreByPosition.get(candidate.index) ?? 0;
    if (keywordScore > 0) {
      const entry = scoredByPosition.get(candidate.index);
      if (entry?.retrieval && entry.retrieval.recall !== 'keyword+vector') {
        entry.retrieval = { ...entry.retrieval, recall: 'keyword+vector',
          basis: [...entry.retrieval.basis, `向量语义亦支持（余弦 ${candidate.cosine.toFixed(2)}）`] };
      }
      continue;
    }
    if (scoredSources.has(c) || componentSources.has(c)) continue;
    const learning = c.entryType === '通识学习' && c.diagnosticEvidence === false;
    if (c.guidance && (!scope.openArchive || scope.brand || scope.models.length)) continue;
    if (learning ? learningAdded >= VECTOR_ONLY_LEARNING_LIMIT : archiveAdded >= VECTOR_ONLY_ARCHIVE_LIMIT) continue;
    const applicability = learning ? undefined : archiveApplicability(c, scope);
    if (!learning && c.entryId && !applicability) continue;
    const vectorNote = `向量语义召回候选（余弦 ${candidate.cosine.toFixed(2)}）；仅召回，不决定答案`;
    const entry: KnowledgeChunk = { ...c, applicability,
      ...(learning && scope.openArchive && c.learningKind !== 'terminology' ? { generalEvidence: true as const } : {}),
      retrieval: learning || !c.entryId
        ? { tier: 'general', basis: ['通用知识；无具体机型手册适用证明', vectorNote], referenceOnly: true, recall: 'vector' }
        : { tier: c.models && c.models.length > 1 ? 'series' : 'exact',
          basis: [applicability === 'pending' ? '机型专用资料可作为通用排查参考，尚未证明适用于当前设备' :
            c.models && c.models.length > 1 ? '来源明确列出的车型范围覆盖当前选择；未通过前缀推断' : '归档品牌与明确型号适用性筛选',
            ...(applicability === 'pending' ? ['具体机型或配置仍待核对'] : []), vectorNote],
          referenceOnly: true, recall: 'vector' },
      // 无关键词重叠：词法分就是 0；相似度只写在 basis 里，不冒充词法分。
      relevance: { score: 0, method: 'keyword-weighted-overlap', calibrated: false } };
    scored.push(entry);
    scoredSources.add(c);
    scoredByPosition.set(candidate.index, entry);
    if (learning) learningAdded++;
    else archiveAdded++;
  }
}

// ---- 关键词打分 ----

function tokenize(text: string): string[] {
  const lower = text.toLowerCase();
  // 英文/数字 token
  const enTokens = lower.match(/[a-z0-9]{2,}/g) || [];
  const shortUnits = lower.match(/(?<![a-z0-9])[mr]\/s(?![a-z0-9])/g) || [];
  // 中文按 2-gram
  const zhBigrams: string[] = [];
  // Do not fabricate bigrams across identity-removal gaps or punctuation.
  for (const run of lower.match(/[\u4e00-\u9fa5]+/g) || []) {
    for (let i = 0; i < run.length - 1; i++) zhBigrams.push(run.slice(i, i + 2));
  }
  return [...enTokens, ...shortUnits, ...zhBigrams];
}

/** Vocabulary only: these aliases express symptoms, never infer a failed component. */
const GENERIC_QUERY_WORDS = /联合收割机|联合收获机|收割机|收获机|拖拉机|插秧机|植保机|播种机|农业机械|农用机械|农机|请问|请帮我|怎么办|怎么修|怎么处理|怎么回事|怎么了|是什么原因|什么原因|我的|这台|那台|这个|那个|\b(?:tractor|combine|transplanter|sprayer)\b/gi;
const SYMPTOM_ALIASES = [
  ['启动', '起动'],
  ['打不着', '打不着火', '不着车', '不能着车', '打不着车', '无法启动', '无法起动', '不能启动', '不能起动', '启动不了', '起动不了', '启动困难', '起动困难', '不着火'],
  ['启动马达', '起动马达', '启动电机', '起动机'],
  // “水温表”也在此组：用户问“水温表显示90℃以上”时点名的是这块表，不加它，
  // 症状门不会激活，别的表的标题靠“显示/正常”两个通用词就能压过水温条目
  //（2026-11-07 实测：机油压力表条目 KB-YTO-EBUY-LXFL-033 排在水温条目之前）。
  ['开锅', '水温过高', '水温高', '发动机过热', '水温表'],
  ['动力不足', '没劲', '没力气', '加速无力', '牵引无力'],
  ['升不起来', '升不起', '提不起来', '不能提升', '无法提升', '提升不起来', '提升无力', '提升不起', '提升失效', '举不起来'],
  ['掉下来', '自己下降', '农具沉降', '自行下降'],
  ['异响', '响声', '噪声', '噪音', '异常声音'],
  ['震动', '振动', '抖动', '颤动'],
  ['方向重', '方向盘很重', '转向沉重', '转向费力'],
  ['刹不住', '刹车不灵', '制动失灵', '制动不灵', '制动力不足', '制动无力', '刹车无力', '刹车没劲', '制动没劲'],
  ['刹车跑偏', '制动跑偏'],
  ['冒黑烟', '黑烟'],
  ['漏油', '渗油', '油液泄漏'],
  ['定位丢失', '没有定位', '未定位', '定位失效'],
  ['断联', '失联', '通信中断'],
] as const;

const SERVICE_ALIASES = [
  ['手刹', '驻车制动', '停车制动'],
  ['变速箱油', '变速器油', '传动油', '变速箱里的油', '变速箱的油', '变速器里的油'],
] as const;

function symptomTokens(text: string): { tokens: Map<string, number>; groups: readonly (readonly string[])[] } {
  const tokens = new Map(tokenize(text).map((token) => [token, 1]));
  // “启动前” describes when to do a procedure, not a starting fault.
  const symptomText = separateBrakeWords(text).replace(/(?:启动|起动)(?:之)?前/g, ' ');
  const groups: (readonly string[])[] = [];
  const coolantService = /防冻液|抗冻液|冷却液/.test(text) &&
    /更换|换一次|必须换|有效期|容量|冰点|(?:多久|多长时间|什么时候|几年).{0,3}换|换液/.test(text);
  const aliases = coolantService ? [...SYMPTOM_ALIASES, ['防冻液', '冷却液', '抗冻液']] : SYMPTOM_ALIASES;
  for (const group of aliases) {
    if (!group.some((term) => symptomText.includes(term))) continue;
    groups.push(group);
    // Expanded aliases must match the whole phrase. Their incidental bigrams
    // (for example 声音 inside 异常声音) would broaden recall to unrelated faults.
    for (const term of group) {
      if (!tokens.has(term)) tokens.set(term, 0.65);
    }
  }
  for (const aliases of SERVICE_ALIASES) {
    if (!aliases.some(term => text.includes(term))) continue;
    for (const term of aliases) if (!tokens.has(term)) tokens.set(term, 0.8);
  }
  return { tokens, groups };
}

/** Restrict the scan before ranking, then apply the same full applicability checks to each hit. */
function scopedPositions(scope: ResolvedScope, includeLearning: boolean): Iterable<number> {
  const models = scope.models.filter(model => model !== '国三' && model !== '国四');
  if (!scope.brand && models.length === 0) return generalPositions;
  return scopePositions(scope.brand, models, positionsByBrand, positionsByModel,
    seriesPendingPositions, includeLearning ? learningPositions : []);
}

/**
 * 故障表标题共用的谓词 / 极性词：它们不点名任何症状主题（哪块表、哪个部件），
 * 只出现在“XX表显示不正常 / XX表指示异常”这类通用表述里。标题命中本来 ×3，
 * 但这些词拿 ×3 时，一块无关表的标题仅凭“显示 / 正常”两个通用词就能压过
 * 真正点名症状的条目（2026-11-07 实测：水温问题上机油压力表条目得分反超
 * 水温表条目）。所以它们在标题里也只按正文权重计分。
 */
const GENERIC_HEADING_TOKENS = new Set(['显示', '指示', '异常', '正常', '不正',
  // “表显”是二元分词切“XX表显示…”时跨“表 / 显示”边界产生的赝词，任何一块
  // 表的标题与任何“X表显示…”的问题都会共享它，不点名任何症状主题。
  '表显']);

/**
 * 症状主题门（仅用于关键词打分）：问题点名了某个症状别名组时，条目必须
 * 含有该组任一词，否则视为主题不符（打不着不能匹配打不开；水温表问题
 * 不能匹配机油压力表条目）。向量召回不用这道门——它的职责就是补回关键
 * 词打分为 0 的语义相关条目（见 headingSharesTopic 的另一条规则）。
 */
function symptomGateBlocked(heading: string, haystack: string, groups: readonly (readonly string[])[]): boolean {
  // A shared component name or an incidental bigram does not establish that
  // a clearly stated symptom is covered (打不着 must not match 打不开).
  if (groups.length && !groups.some((group) => group.some((term) => haystack.includes(term)))) return true;
  // Engine power loss after warming up is not starter torque or implement lift weakness.
  const powerLoss = groups.some(group => group.includes('动力不足'));
  const startingSymptom = groups.some(group => group.includes('启动') || group.includes('起动机') || group.includes('打不着'));
  if (powerLoss && !startingSymptom && /启动机|起动机|启动电机|起动电机|启动马达|起动马达/.test(heading)) return true;
  return false;
}

function scoreChunk(indexed: IndexedChunk, queryTokens: Map<string, number>, groups: readonly (readonly string[])[], symptomPhrases: readonly string[] = []): number {
  const { heading } = indexed;
  const haystack = searchText(indexed);
  if (symptomGateBlocked(heading, haystack, groups)) return 0;
  let score = 0;
  for (const [t, weight] of queryTokens) {
    if (haystack.includes(t)) {
      // 标题命中权重更高；通用谓词除外（见 GENERIC_HEADING_TOKENS）。
      score += (heading.includes(t) && !GENERIC_HEADING_TOKENS.has(t) ? 3 : 1) * weight;
    }
  }
  if (score > 0 && indexed.tableSymptom) {
    // Question wording such as “有哪些可能” also occurs in unrelated headings.
    // A phrase in the symptom column is stronger evidence than that heading overlap.
    for (const phrase of symptomPhrases) if (indexed.tableSymptom.includes(phrase)) score += 3;
  }
  return score;
}



/**
 * 根据用户问题检索最相关的知识片段。
 * 无命中时返回空数组，调用方决定 fallback。
 */
export function retrieve(query: string, k = MAX_CHUNKS_IN_PROMPT, context: RetrievalContext = {}, options: RetrieveOptions = {}): KnowledgeChunk[] {
  retrievalRequests++;
  const snapshot = peekRetrievalData();
  if (!snapshot) return [];
  prepareSnapshot(snapshot);
  if (chunks.length === 0) return [];
  const limit = Number.isFinite(k) ? Math.max(0, Math.min(chunks.length, Math.floor(k))) : MAX_CHUNKS_IN_PROMPT;
  if (!limit) return [];
  const publication = publicationRequest(query, context);
  const records = publication && readPublication(publication, context);
  if (records) {
    // Never crop an ambiguous parts list or a label reused across figures to a single result.
    if (records.length !== 1) return [];
    return [cloneChunk({ ...records[0], applicability: 'pending', diagnosticEvidence: false,
      retrieval: { tier: 'exact', basis: ['核对原册编号、标号或清单件号'], referenceOnly: true, recall: 'keyword' },
      relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } })];
  }
  // Complete, closed table selections have their own index. Returning no
  // result is safer than falling back to a nearby speed or load.
  const selectedCell = cellRequest(query);
  if (selectedCell) {
    let row = selectedEntry(selectedCell.key);
    if (row && isElectronicWheelTable(row)) {
      const link = wheelChapter(row, selectedCell.model);
      if (!link) return [];
      row = { ...row, ...link };
    }
    if (!row || context.faultCodes?.length || context.engineModel || !cellReading(query, row) ||
        context.model?.trim() && archiveModelKey(context.model) !== archiveModelKey(selectedCell.model) ||
        context.brand?.trim() && canonicalBrand(context.brand) !== selectedCell.brand ||
        !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified') return [];
    const scope = resolveScope(query, context);
    if (scope.customBuild || scope.models.filter(model => !['国三', '国四'].includes(model)).length !== 1 ||
        archiveApplicability(row, scope) !== 'matched') return [];
    return [cloneChunk({ ...row, applicability: 'matched',
      retrieval: { tier: row.models && row.models.length > 1 ? 'series' : 'exact',
        basis: ['按原册机型、版本、选项及表格行列核对'], referenceOnly: /待核实/.test(row.scopeBoundary ?? ''), recall: 'keyword' },
      relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } })];
  }
  // No questions, histories or generated answers are stored. Scope and permission participate
  // in the digest so cached public docs cannot cross an equipment/permission boundary.
  // Browser snapshots do not expose Node crypto. Disable caching there rather than
  // retain question text or weaken the digest used by the server's shared cache.
  // The vector-recall flag participates: on/off 对照不得共用缓存。
  const vectorEnabled = options.vectorRecall !== false;
  // A predicate is local to the resolved conversation. It cannot share
  // the cache for a plain query with the same visible words.
  const cacheKey = !options.preferManualField && typeof crypto.createHash === 'function' ? crypto.createHash('sha256').update(JSON.stringify({ query, limit, generation,
    machineType: context.machineType ?? '', brand: context.brand ?? '', model: context.model ?? '',
    engineModel: context.engineModel ?? '', faultCodes: context.faultCodes ?? [],
    permission: 'public-knowledge', vectorRecall: vectorEnabled,
  })).digest('hex') : undefined;
  const now = Date.now();
  const cached = cacheKey ? retrievalCache.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > now) {
    cacheHits++;
    retrievalCache.delete(cacheKey!);
    retrievalCache.set(cacheKey!, cached);
    return cached.chunks.map(cloneChunk);
  }
  if (cached) retrievalCache.delete(cacheKey!);
  // Compute the identity-free text once for keyword, code and vector recall.
  const requestedIds = requestedEntryIds(query);
  const citation = publicCitation(query, context, requestedIds);
  const symptomText = citation?.symptomText ?? queryWithoutIdentity(query);
  const vectorQuery = citation ? '' : symptomText.replace(GENERIC_QUERY_WORDS, ' ');
  const { tokens: qTokens, groups } = citation?.terms ?? symptomTokens(vectorQuery);
  const scope = citation?.scope ?? resolveScope(query, context);
  if (!requestedIds.size && !context.faultCodes?.length && scope.manualNumbers?.length === 1) {
    const rows = engineTables.get(scope.manualNumbers[0]);
    const req = rows && engineRequest(query, scope);
    if (rows && req) {
      const group = engineRows(rows, req, scope, limit);
      if (group.length) return group.map(row => cloneChunk({ ...row, applicability: 'matched',
        retrieval: { tier: row.models && row.models.length > 1 ? 'series' : 'exact',
          basis: ['按随车手册、版次与完整故障现象核对原表'], referenceOnly: false, recall: 'keyword' },
        relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } }));
    }
  }
  const namedScope = Boolean(scope.brand || scope.models.some(model => !['国三', '国四'].includes(model)));
  const organization = snapshot.retrievalOrganization;
  const smoke = requestedIds.size ? undefined : exhaustColour(symptomText);
  const smokeLookup = smoke && exhaustTableQuestion(symptomText);
  // An incidentally shared 动力不足 trigram used to admit the LF brake
  // chart for a report of engine bogging. Block its symptom row before
  // building eligiblePositions, so a vector match cannot reintroduce it.
  const powerOnly = !requestedIds.size && !context.faultCodes?.length &&
    !/刹|制动|驻车|手制|脚制|brak(?:e|ing)/i.test(symptomText) &&
    groups.some(group => group.includes('动力不足'));
  const subjectQuery = symptomText.normalize('NFKC').toLowerCase();
  const subjectText = subjectQuery.replace(/\s/g, '');
  // An explicit ID cannot score a chart or win with a nearby reading.
  // Preserve chart comparisons for editions corroborating web sources.
  const directPosition = citation ? positionsByEntryId.first(requestedIds.values().next().value!) : undefined;
  const plain = directPosition !== undefined && !index[directPosition].chunk.corroboratesWebSource &&
    !editionsByPosition.get(directPosition)?.some(view => view.chunk.corroboratesWebSource);
  const weightSubjects = plain ? noChartSelectors : weightChartSubjects(subjectQuery);
  const wheelSubjects = plain ? noChartSelectors : wheelTableSubjects(query);
  const pressureSubjects = plain || wheelSubjects.size ? wheelSubjects : pressureChartSubjects(axleBook.test(query) ? query : subjectQuery);
  const { selectors: rearTread, tableOnly } = plain ? { selectors: noChartSelectors, tableOnly: false } : rearTreadLookup(subjectQuery);
  // A tyre suffix such as -I3 or -R4 can be mistaken for a model by
  // identity stripping. Use the original query for this bounded grammar.
  const rimTread = plain ? noChartSelectors : rimTreadSubjects(query, scope.models.length === 1 ? scope.models[0] : undefined);
  const fenderField = rimTread.size ? fenderColumn(query) : undefined;
  const fenderPositions: KnowledgeChunk[] = [];
  const treadSubjects = plain || rimTread.size ? rimTread : rearTread.size ? rearTread : frontTreadSubjects(subjectQuery);
  // Read the unstripped question. B1 in a gear context would otherwise
  // have been removed as a possible second tractor model.
  const sri = plain ? noChartSelectors : sriSpeedSubjects(query);
  const speeds = plain || sri.size ? sri : groundSpeedSubjects(subjectQuery);
  const mountingFigures = requestedIds.size ? [] : masseyMountingFigures(query);
  const requestedBoxes = requestedIds.size ? [] : [...symptomText.toUpperCase().matchAll(/\bPLB-[A-Z](?:-\d+)?\b/g)].map(match => match[0]);
  const scopedMasseyFigure = /\bTL\d{3,4}\b/i.test(subjectQuery);
  const figureMatches = (view: IndexedChunk, subject = subjectText) => view.figureSubjects?.some(groups =>
    groups.every(alternatives => alternatives.some(term => matchesManualLookupTerm(subjectQuery, subject, term, weightSubjects, pressureSubjects, treadSubjects, speeds))) &&
    (!scopedMasseyFigure || masseyFigureReferenceMatches(symptomText, `${groups.flat().join(' ')} ${view.chunk.locator ?? ''}`)) &&
    masseyPtoProcedureMatches(symptomText, view.chunk.locator ?? ''));
  const asksForWebArticle = /厂家网页|厂家商城|商城网页|网页(?:原文|栏目)|东方红e购/i.test(query);
  const asksForPrintedManual = /(?:纸本|纸质|印刷版|PDF(?:版)?)(?:使用保养|使用|维修|操作)?(?:说明书|手册)|(?:说明书|手册)(?:的)?(?:纸本|纸质版|PDF版)/i.test(query);
  const normalizedSourceQuery = query.normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const manualValueLookup = !requestedIds.size && !!context.model && !context.faultCodes?.length &&
    (!context.engineModel || scope.manualNumbers?.length === 1) && isManualValueLookup(query);
  const airFilterLookup = manualValueLookup && isAirFilterManualLookup(query);
  const masseyTransmissionLookup = manualValueLookup && isMasseyTransmissionLookup(query);
  const manualDirectoryLookup = !requestedIds.size && !!context.model && !context.faultCodes?.length && isManualDirectoryLookup(query);
  const symptomPhrases = /手册|原表|原因|为何|为什么|怎么回事/.test(symptomText) ? faultSymptomPhrases(symptomText) : [];
  const symptomMatches = requestedIds.size ? [] : organization.symptoms.filter(symptom => symptom.terms.some(term => symptomText.includes(term)));
  const componentIds = new Set(symptomMatches.flatMap(symptom => symptom.componentIds));
  const generalAllowed = scope.tractorArchive && !scope.electric && !scope.identityConflict && !scope.ambiguous;
  const labelQuery = !requestedIds.size && figureLabelQuery(query, scope.models[0]);
  if (labelQuery) {
    // No nearest-neighbour fallback between different printed pages. The
    // scope gate still checks the serial range and publication of this view.
    if (scope.models.length !== 1 || !scope.brand || scope.customBuild || scope.engineModels?.length ||
        scope.identityConflict || scope.ambiguous || context.faultCodes?.length ||
        scope.manualNumbers?.length !== 1 || !scope.manualIssues?.length) return [];
    const label = legendEntry(scope.manualNumbers[0], labelQuery);
    if (!label || scope.manualIssues.some(issue => issue !== label.requiredManualIssue) ||
        archiveApplicability(label, scope) !== 'matched') return [];
    return [cloneChunk({ ...label, applicability: 'matched',
      retrieval: { tier: label.models && label.models.length > 1 ? 'series' : 'exact',
        basis: ['按随车册、版次与图注原文核对标号和页码'], referenceOnly: false, recall: 'keyword' },
      relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } })];
  }
  const tyreCell = !requestedIds.size && scope.manualNumbers?.length === 1 && scope.manualNumbers[0] === 'OMRE579770'
    ? standaloneTyreField(subjectQuery, context) : undefined;
  const isolatedCell = !requestedIds.size && scope.manualNumbers?.length === 1 && scope.manualNumbers[0] === 'OMRE579770'
    ? tableOnly ? rearTread : speeds.size ? speeds : undefined : undefined;
  const commonRailService = !requestedIds.size && COMMON_RAIL.test(symptomText)
    && /拆|松开|拧松|断开|卸压|放气|排气|disconnect|loosen|disassembl|remov|bleed|depressuri/i.test(symptomText);
  const faultCodeEvidence = requestedIds.size ? undefined : findFaultCodeEvidence(query, context, scope, symptomText);
  if (faultCodeEvidence) {
    const exactMatches: KnowledgeChunk[] = [];
    const requests = faultCodeEvidence.requests.filter(request => request.controller)
      .map(request => `${request.controller} ${request.number}`);
    for (const [chunk, applicability] of faultCodeEvidence.resolved) {
      if (exactMatches.some(hit => hit.entryId === chunk.entryId)) continue;
      const qualified = new Set(requests.filter(code => !chunk.controllerCodeTable ||
        controllerTableMatches(query, chunk.version ?? '', chunk.text, code)).map(faultCodeKey));
      // Send only the reported branches to the answering Agent. Direct entry
      // lookup still exposes the complete, independently reviewed table.
      const selected = chunk.controllerCodeTable && qualified.size
        ? chunk.text.split('\n').flatMap(line => {
          if (/^- (?:故障码|诊断步骤|报码所需配置)：/.test(line)) return [];
          const match = /^(- (?:代码原页|报码释义)：)([^｜]+)｜(.+)$/.exec(line);
          if (!match) return [line];
          const pageRow = match[1] === '- 代码原页：';
          const codes = (pageRow ? match[3] : match[2]).split('、').filter(code => qualified.has(faultCodeKey(code)));
          return codes.length ? [match[1] + (pageRow ? match[2] + '｜' + codes.join('、') : codes.join('、') + '｜' + match[3])] : [];
        }).join('\n') : chunk.text;
      const codes = chunk.controllerCodeTable && qualified.size
        ? chunk.faultCodes?.filter(code => qualified.has(faultCodeKey(code))) : chunk.faultCodes;
      exactMatches.push(cloneChunk({ ...chunk, text: selected, faultCodes: codes, applicability,
        retrieval: { tier: (chunk.models?.length ?? 0) > 1 ? 'series' : 'exact',
          basis: [applicability === 'matched' ? '完整故障码精确匹配，车型已筛选' :
            faultCodeEvidence.clarification?.question ?? '资料记录了该故障码，控制器或整机配置需核对'],
          referenceOnly: applicability !== 'matched', recall: 'keyword' },
        relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } }));
      if (exactMatches.length === limit) break;
    }
    return exactMatches;
  }
  if (qTokens.size === 0 && requestedIds.size === 0) return [];

  scoringPasses++;
  const scored: KnowledgeChunk[] = [];
  const componentCandidates: KnowledgeChunk[] = [];
  // 向量召回只在已过硬过滤的条目里打分：eligiblePositions 是 index 下标，
  // keywordScoreByPosition 记关键词分（0 表示关键词未命中）。
  const eligiblePositions: number[] = [];
  const keywordScoreByPosition = new Map<number, number>();
  const scoredByPosition = new Map<number, KnowledgeChunk>();
  const scoredSources = new Set<KnowledgeChunk>();
  const componentSources = new Set<KnowledgeChunk>();
  // Many sections share one source/configuration scope. Resolve each distinct scope once.
  const applicabilityByScope = new Map<string, KnowledgeChunk['applicability']>();
  const applicabilityFor = (view: IndexedChunk) => {
    const key = view.applicabilityKey;
    if (!applicabilityByScope.has(key)) applicabilityByScope.set(key, archiveApplicability(view.chunk, scope));
    return applicabilityByScope.get(key);
  };
  const selectedEditions = new Map<number, IndexedChunk>();
  // Keep snapshot order for equally ranked ID lookups and the original
  // position used by the keyword/vector indexes.
  // A bare ID and a general symptom do not require expanding any chart.
  const printed = !requestedIds.size && scope.models.length === 1 && scope.manualNumbers?.length === 1 &&
    (rimTread.size === 3 || sri.size === 3 || wheelSubjects.size === 3 || pressureSubjects.size > 0)
    ? manualCharts(scope.manualNumbers[0]) : undefined;
  const exactRimCell = rimTread.size === 3 && !!printed?.rim;
  const exactSriCell = sri.size === 3 && !!printed?.sri;
  const exactWheelCell = wheelSubjects.size === 3 && !!printed?.wheel;
  const exactAxleCell = !wheelSubjects.size && pressureSubjects.size > 0 && !!printed?.axle;
  // A single bare reference may be opened with its complete machine and
  // edition context. An ID in a measurement or repair request cannot
  // substitute for the tyre, load index, speed rating or axle reading.
  const standaloneById = requestedIds.size === 1 && scope.models.length === 1 && scope.manualNumbers?.length === 1 &&
    !subjectQuery.replace(/查阅|查找|查看|查询|摘录|解释|解读|学习|北美版|欧洲版|英文出口版|随车|操作手册|手册|说明书|知识条目?|[\s,。?!、:()]/g, '');
  const exactCell = exactRimCell || exactSriCell || exactAxleCell || exactWheelCell;
  // Prepare the exact topic mask once. ID and table-cell requests never
  // enter vector recall, even if the query also contains a symptom word.
  const considerVectors = vectorEnabled && !requestedIds.size && qTokens.size > 0 && !exactCell;
  const headingMatches = considerVectors && groups.length ? headingOverlap(qTokens.keys(), GENERIC_HEADING_TOKENS) : undefined;
  const positions = requestedIds.size
    ? [...requestedIds].flatMap(id => positionsByEntryId.positions(id)).sort((a, b) => a - b)
    : exactCell
      ? printed!.offsets.positions([...(exactRimCell ? rimTread : (exactAxleCell || exactWheelCell) ? pressureSubjects : sri)].join('＋'))
      : scopedPositions(scope, generalAllowed && namedScope);
  const terminologyAllowed = requestedIds.size || !namedScope && /术语|词汇|词表|概念|定义|英文|英语|上位|下位|关联词|翻译/.test(query);
  for (const position of positions) {
    let indexed = index[position];
    // These entries interpret a particular printed code row. An unrecognized or incomplete
    // display value must not fall through to a nearby row by shared words or vector similarity.
    if ((indexed.chunk.singleFaultRow || isFigureLabel(indexed.chunk)) && !requestedIds.size) continue;
    const editions = editionsByPosition.get(position);
    if (editions) {
      // Disjoint model ranges give at most one matched view. For an open question,
      // rank only eligible bodies and retain the first edition when scores tie.
      let eligible = editions.filter(view => referenceVerification(view.chunk.status) !== 'failed' && applicabilityFor(view));
      if (eligible.some(view => view.chunk.corroboratesWebSource)) {
        // A plain article-title lookup preserves its original source. A reader can
        // explicitly choose the independently paginated manual for that same fact.
        const exactTitle = normalizedSourceQuery.includes(editions[0].heading.normalize('NFKC').replace(/\s/g, ''));
        if (asksForPrintedManual !== asksForWebArticle || (exactTitle && !asksForPrintedManual && !asksForWebArticle)) {
          eligible = eligible.filter(view => !!view.chunk.corroboratesWebSource === asksForPrintedManual);
        }
      }
      if (!eligible.length) continue;
      indexed = eligible.length === 1 ? eligible[0] : eligible.map(view => ({
        view, score: scoreChunk(view, qTokens, groups, symptomPhrases) +
          (view.chunk.corroboratesWebSource && !asksForWebArticle && figureMatches(view) ? 30 : 0),
      })).sort((a, b) => b.score - a.score)[0].view;
      selectedEditions.set(position, indexed);
    }
    const c = indexed.chunk;
    // Reject inapplicable editions before reading the symptom, table or
    // search text. Cache keys include all scope discriminators.
    const learning = c.entryType === '通识学习' && c.diagnosticEvidence === false;
    if (c.guidance && (!scope.openArchive || namedScope || context.engineModel || context.faultCodes?.length || scope.manualNumbers?.length)) continue;
    // A vocabulary edge is not a mechanical cause. Use these records for explicit
    // term/ID lookups, keeping symptom-based ranking on the original evidence set.
    if (c.learningKind === 'terminology' && !terminologyAllowed) continue;
    const modelApplicability = !learning && c.entryId ? applicabilityFor(indexed) : undefined;
    // Without a controller-qualified code this is a document reference, even
    // if the machine model and serial happen to match the book exactly.
    const tableReference = c.controllerCodeTable || c.spnFmiTable && !requestedIds.size;
    const applicability = tableReference && modelApplicability ? 'pending' : modelApplicability;
    // A named machine may receive explicitly labelled general references when
    // its applicable documents do not cover this question. Explicit IDs remain isolated lookups.
    if (learning ? !(scope.openArchive || generalAllowed && namedScope || (requestedIds.size && generalAllowed))
      : c.entryId ? !applicability : !scope.genericKnowledge) continue;
    if (isIndexedCell(c) && !requestedIds.size) continue;
    if (powerOnly && weakBrake.test(indexed.tableSymptom || c.heading)) continue;
    if (smoke && (differentExhaustColour(smoke, c.heading) ||
        smokeLookup && !mentionsExhaustColour(smoke, c.heading) && !mentionsExhaustColour(smoke, c.text))) continue;
    if (mountingFigures.length && !requestedIds.size &&
      !masseyMountingFigures(c.heading + '\n' + c.text).some(id => mountingFigures.includes(id))) continue;
    // Standalone lookups must not pick up another table or a repair
    // procedure. Even direct citations require a matched edition.
    if ((isFigureLabel(c) || isEngineRow(c)) && (requestedIds.size !== 1 || !scope.brand || scope.models.length !== 1 ||
        scope.customBuild || scope.engineModels?.length || context.faultCodes?.length ||
        scope.manualNumbers?.length !== 1 || scope.manualNumbers[0] !== c.requiredManualNumber ||
        (isElectronicEngineRow(c)
          ? scope.manualIssues?.length || scope.regionalManualMarket || scope.nonEnglishManual ||
            !hasIndexedReference(c) || referenceVerification(c.status) !== 'verified'
          : !scope.manualIssues?.length || scope.manualIssues.some(issue => issue !== c.requiredManualIssue)) ||
        applicabilityFor(indexed) !== 'matched' ||
        !standaloneFigureId(subjectQuery, c.requiredManualIssue, scope.machineSerial))) continue;
    const wheel = isWheelTable(c);
    if (!wheel && exactWheelCell) continue;
    if (wheel && (!indexed.requiredSubjects || !scope.brand || scope.models.length !== 1 ||
        scope.customBuild || scope.nonEnglishManual || scope.engineModels?.length || context.faultCodes?.length ||
        scope.manualNumbers?.length !== 1 || scope.manualNumbers[0] !== c.requiredManualNumber ||
        !scope.manualIssues?.length || scope.manualIssues.some(issue => issue !== c.requiredManualIssue) ||
        Boolean(c.minimumMachineSerial) !== Boolean(scope.machineSerial) || applicabilityFor(indexed) !== 'matched' ||
        !(exactWheelCell || requestedIds.size === 1 &&
          standaloneFigureId(subjectQuery, c.requiredManualIssue, scope.machineSerial)))) continue;
    const axle = isAxleEntry(c);
    if (!axle && exactAxleCell) continue;
    // A fully specified, bare Chinese-language citation is also a request
    // to read a row. Extra pressure, tyre or repair questions do not match
    // this closed grammar. Edition, market and serial gates still apply.
    const axleCitation = axle && requestedIds.size === 1 && scope.models.length === 1 &&
      scope.manualNumbers?.length === 1 && /^(?:中国版|简体中文出口版)，/.test(query) && publicReference.test(query);
    if (axle && ((!exactAxleCell && !standaloneById && !axleCitation) || !indexed.requiredSubjects || !scope.brand ||
        scope.customBuild || axleMarketConflict(c.requiredManualNumber, scope) ||
        axleNeedsSerial(c.requiredManualNumber) !== Boolean(scope.machineSerial) ||
        !scope.manualIssues?.length || scope.manualIssues.some(issue => issue !== c.requiredManualIssue) ||
        c.requiredManualNumber !== scope.manualNumbers?.[0] || applicabilityFor(indexed) !== 'matched')) continue;
    // A bare, fully scoped archive reference is a request to read the
    // printed entry. In an actual question an ID must never substitute
    // for the front axle, fender type, tyre, SRI and tread position.
    if (c.entryId?.includes('-RIM-FND-') &&
        ((!exactRimCell && !standaloneById) || !scope.brand || scope.nonEnglishManual || scope.customBuild ||
          scope.machineSerial || scope.engineModels?.length || !scope.manualIssues?.length ||
          (!standaloneById && scope.manualIssues.length !== 1) ||
          scope.manualIssues.some(issue => issue !== c.requiredManualIssue) || c.requiredManualNumber !== scope.manualNumbers?.[0] ||
          applicabilityFor(indexed) !== 'matched' || !indexed.requiredSubjects ||
          (!standaloneById && !indexed.requiredSubjects.every(group =>
            group.some(term => rimTread.has(term.toLowerCase())))))) continue;
    // The loader recommendation is independent of the screw setting
    // and position group. Require the same exact chart and edition.
    if (exactRimCell && c.entryId?.includes('-RIM-FND-') && fenderBook.test(c.requiredManualNumber ?? '')) {
      if (c.entryId.endsWith('-LDR') !== (fenderField === 'loader')) continue;
      if (c.entryId.endsWith('-COL1') !== (fenderField === 'first')) continue;
      const positionColumn = c.entryId.endsWith('-POS');
      if (positionColumn && fenderField === 'both') fenderPositions.push(c);
      if (positionColumn !== (fenderField === 'position')) continue;
    }
    if (tyreCell && !tyreFieldMatches(tyreCell, c, subjectQuery)) continue;
    if (!requestedIds.size && indexed.requiredSubjects?.[0]?.[0]?.startsWith('轮辋表型') &&
        (!exactRimCell || !scope.brand || scope.nonEnglishManual || scope.manualIssues?.length !== 1 ||
          scope.manualIssues[0] !== c.requiredManualIssue ||
          // archiveApplicability checks region and edition for each candidate.
          (c.requiredMarket !== 'EU' && c.requiredMarket !== 'NA'))) continue;
    if (!requestedIds.size && indexed.requiredSubjects?.[0]?.[0]?.startsWith('表速配置') &&
        (!exactSriCell || !scope.brand || scope.nonEnglishManual || scope.manualIssues?.length !== 1 ||
          scope.manualIssues[0] !== c.requiredManualIssue || c.requiredMarket !== 'EU' && c.requiredMarket !== 'NA')) continue;
    // A0 prints both transmissions in one 40 km/h table. The specification
    // allows AutoQuad PLUS only on RC. The shared PowrQuad cells remain on MC.
    if (c.requiredManualNumber === 'OMAL226282' && c.entryId?.includes('-SRI-P') &&
        scope.models.some(name => name.endsWith('mc')) && /AutoQuad/i.test(query.normalize('NFKC'))) continue;
    if (isolatedCell && !indexed.requiredSubjects?.some(group => group.some(name => isolatedCell.has(name)))) continue;
    // An alarm colour or start-up condition alone can match unrelated instruments.
    // On a card with explicit subject groups, require one name from each group.
    if (!requestedIds.size && indexed.manualTopic) {
      if (indexed.tableSymptom
        ? !reportedFaultTopic(query, indexed.manualTopic)
        : !manualTopicMatches(query, indexed.manualTopic)) continue;
      // Do not let a different page-count edition or an unconfirmed serial
      // range enter even a model-assisted answer under a loose lexical match.
      const edition = c.scopeBoundary?.match(/(\d+)\s*页本/)?.[1];
      const requested = [...query.matchAll(/(\d+)\s*页(?:版|本)/g)];
      if (edition && requested.some(match => match[1] !== edition)) continue;
      if (c.scopeBoundary?.includes('序列号覆盖待核实') &&
          (!edition || requested.length === 0 || !c.emissionStage || !scope.emissions.includes(c.emissionStage))) continue;
    }
    if (!requestedIds.size && indexed.requiredSubjects?.some(group => !group.some(name => matchesManualLookupTerm(subjectQuery, subjectText, name, weightSubjects, pressureSubjects, treadSubjects, speeds)))) continue;
    // A failed review cannot consume a top-k slot or reach either answer path.
    if (referenceVerification(c.status) === 'failed') continue;
    if (scope.trial?.sourceIds && !c.sourceId) continue;
    // Fuel filter and exhaust-smoke cards can share 燃油 with a common-rail line question.
    // Require evidence about the named high-pressure circuit before lexical and vector ranking.
    if (commonRailService) {
      const text = searchText(indexed);
      if (!COMMON_RAIL.test(text) && !HIGH_PRESSURE_FUEL.test(text)) continue;
    }
    if (requestedIds.size && (!c.entryId || !requestedIds.has(c.entryId) || !mentionsEntryId(query, c.entryId))) continue;
    // The local file preamble describes editing the sample, not diagnostic evidence.
    if (!c.entryId && c.heading === '(概述)') continue;
    // 问题点名了症状组时，标题与问题无主题重叠的条目不进向量召回
    // 仅共享“显示”“异常”等通用词不能让无关的仪表进入向量召回。
    if (considerVectors && (!headingMatches || headingMatches(indexed.heading))) eligiblePositions.push(position);
    const term = c.learningKind === 'terminology' ? c.heading.split('｜')[1]?.split('（')[0] : undefined;
    const termMatch = term && query.includes(term) ? term.length * 10 : 0;
    // Within the user's named publication, each figure group identifies a required part, symptom or circuit.
    // The figure may match even when a different word in the question triggers a generic symptom group.
    const figureMatch = !requestedIds.size && applicability === 'matched' && figureMatches(indexed) && (
      (scope.manualNumbers?.length === 1 && publicationIdsIn(c.version ?? '').includes(scope.manualNumbers[0])) ||
      (c.corroboratesWebSource && !asksForWebArticle));
    const namedBox = applicability === 'matched' && requestedBoxes.length > 0 && indexed.tableBoxes &&
      requestedBoxes.every(box => indexed.tableBoxes!.includes(box));
    const reviewedDocumentLookup = (manualValueLookup && (c.entryType === '机型资料' ||
      c.entryType === '资料核验' && c.requiredServiceOption || airFilterLookup && isAirFilterManualEntry(c) ||
      masseyTransmissionLookup && c.requiredServiceOption === 'mf300_mki_8_speed' && c.entryType === '操作/维护知识') ||
      manualDirectoryLookup && c.entryType === '资料索引') && applicability === 'matched' &&
      c.requiresExactModel && hasIndexedReference(c) && referenceVerification(c.status) === 'verified' &&
      (!context.engineModel || c.engineModel?.trim().toUpperCase() === context.engineModel.trim().toUpperCase()) &&
      figureMatches(indexed, normalizedSourceQuery);
    // Short specification names such as “低怠速” lack a second group.
    // In an identified publication, prefer the verified table cell over a
    // cover page repeating the machine name and starting serial number.
    const exactSpec = !requestedIds.size && applicability === 'matched' && scope.machineSerial && scope.models.length === 1 &&
      scope.manualNumbers?.length === 1 && c.requiredManualNumber === scope.manualNumbers[0] &&
      scope.manualIssues?.length === 1 && c.requiredManualIssue === scope.manualIssues[0] &&
      (c.entryType === '机型资料' || c.entryType === '资料核验') &&
      hasIndexedReference(c) && referenceVerification(c.status) === 'verified' && printedFieldRequest(query, c.text);
    const score = requestedIds.size ? 100 : scoreChunk(indexed, qTokens, groups, symptomPhrases) +
      termMatch + (figureMatch || namedBox || reviewedDocumentLookup || exactSpec ||
        indexed.manualTopic && applicability === 'matched' && referenceVerification(c.status) === 'verified' ? 30 : 0);
    if (!learning && c.entryId && applicability && namedScope && !requestedIds.size && componentIds.size &&
      score === 0 && componentsForEvidence(organization, c).some(component => componentIds.has(component)) &&
      !NON_DIAGNOSTIC_TYPES.has(c.entryType ?? '')) {
      // Structural recall is a reference, not a fabricated symptom match score.
      componentCandidates.push({ ...c, applicability,
        retrieval: { tier: 'component', referenceOnly: true, recall: 'keyword',
          basis: [`本机适用资料中的关联组件：${componentsForEvidence(organization, c).filter(id => componentIds.has(id)).join('、')}`,
            `运行表现关联：${symptomMatches.map(symptom => symptom.id).join('、')}`] },
        relevance: { score: scoreChunk(indexed, qTokens, []), method: 'keyword-weighted-overlap', calibrated: false } });
      componentSources.add(c);
    }
    if (considerVectors && score > 0) keywordScoreByPosition.set(position, score);
    if (score > 0) {
      const entry: KnowledgeChunk = { ...c, applicability, ...(learning && scope.openArchive && c.learningKind !== 'terminology' ? { generalEvidence: true as const } : {}),
        retrieval: learning || !c.entryId
          ? { tier: 'general', basis: ['通用知识；无具体机型手册适用证明'], referenceOnly: true, recall: 'keyword' }
          : { tier: c.models && c.models.length > 1 ? 'series' : 'exact',
            basis: [applicability === 'pending' ? '机型专用资料可作为通用排查参考，尚未证明适用于当前设备' :
              c.models && c.models.length > 1 ? '来源明确列出的车型范围覆盖当前选择；未通过前缀推断' : '归档品牌与明确型号适用性筛选',
              ...(applicability === 'pending' ? [c.controllerCodeTable ? '需提供控制单元及完整报码才能引用码义' :
                c.spnFmiTable ? '需提供同一条报码的 SPN 和 FMI 才能选定表行' : '具体机型或配置仍待核对'] : [])], referenceOnly: applicability !== 'matched', recall: 'keyword' },
        relevance: { score, method: 'keyword-weighted-overlap', calibrated: false } };
      scored.push(entry);
      if (considerVectors) {
        scoredByPosition.set(position, entry);
        scoredSources.add(c);
      }
    }
  }
  // A scoped one-result query with an archived keyword hit cannot gain a result
  // from the supplemental tier. Avoid building the cold vector index for it.
  const hasSingleManualHit = namedScope && limit === 1 &&
    scored.some(chunk => chunk.entryId && chunk.entryType !== '通识学习');
  // A numeric column, label or exact identifier must never be replaced
  // by a similar value from another row when the requested one is absent.
  if (considerVectors && !hasSingleManualHit) {
    applyVectorRecall({ vectorQuery, scope, scored, eligiblePositions, keywordScoreByPosition,
      scoredByPosition, scoredSources, componentSources, selectedEditions });
  }
  // Manual-specific hits take precedence; sample parameters must not contradict their instructions.
  // Overlapping editions can share every query token. A complete matching heading
  // should win a tie before the Agent applies its response-size limit.
  const headingQuery = symptomText.toLowerCase();
  const completeHeadingLength = (chunk: KnowledgeChunk) => {
    const heading = headingWithoutId(chunk).toLowerCase();
    return headingQuery.includes(heading) ? heading.length : 0;
  };
  const byScore = (a: KnowledgeChunk, b: KnowledgeChunk) => b.relevance!.score - a.relevance!.score ||
    completeHeadingLength(b) - completeHeadingLength(a);
  // 关键词命中（分 > 0）与仅向量命中（分 = 0）分开：向量候选只补位，不改变
  // 主路的主题覆盖判定与 primary 选择，不挤掉无编号通用片段。
  const learning = scored.filter(chunk => chunk.entryType === '通识学习' && chunk.relevance!.score > 0).sort(byScore);
  const archived = scored.filter(chunk => chunk.entryId && chunk.entryType !== '通识学习' && chunk.relevance!.score > 0).sort(byScore);
  const preferredField = options.preferManualField;
  if (preferredField && archived.length > 1) {
    const preferred = new Set(archived.filter(row => row.applicability === 'matched' &&
      hasIndexedReference(row) && referenceVerification(row.status) === 'verified' && preferredField(materializeHandbook(row))));
    if (preferred.size) archived.sort((a, b) => Number(preferred.has(b)) - Number(preferred.has(a)));
  }
  const vectorArchived = scored.filter(chunk => chunk.retrieval?.recall === 'vector' && chunk.entryId && chunk.entryType !== '通识学习');
  const vectorLearning = scored.filter(chunk => chunk.retrieval?.recall === 'vector' && chunk.entryType === '通识学习');
  const archivedAll = [...archived, ...vectorArchived];
  const learningAll = [...learning, ...vectorLearning];
  const requiredCoverage = requestedIds.size ? [] : requiredDiagnosticCoverage(query);
  const topicCovered = !requestedIds.size && namedScope && archived.some(chunk => {
    if (NON_DIAGNOSTIC_TYPES.has(chunk.entryType ?? '') || chunk.applicability !== 'matched' ||
        referenceVerification(chunk.status) !== 'verified') return false;
    if (!requiredCoverage.length) return true;
    const { diagnosticMetadata } = materializeHandbook(chunk);
    return requiredCoverage.every(key => diagnosticMetadata?.coverage[key] === true);
  });
  // Supplement real content gaps, not just empty results. Structural references
  // preserve exact/declared-series order and can never cross a scope boundary.
  const trialLookup = /样机|试验|报告/.test(query) && archived.some(chunk => chunk.trialSample && chunk.applicability === 'matched');
  const needsSupplement = namedScope && !requestedIds.size && !topicCovered && !trialLookup;
  const scopedArchive = needsSupplement ? [...archived, ...componentCandidates.sort(byScore)] : archived;
  const primaryBase = scopedArchive.length ? scopedArchive : scored.filter(chunk => !chunk.entryId).sort(byScore);
  // 向量候选只补在主路结果之后：不改变 primary 的选择，不挤掉无编号通用片段。
  const primary = [...primaryBase, ...vectorArchived];
  let result: KnowledgeChunk[];
  if (scope.openArchive && !requestedIds.size && archived.length && learning.length) {
    // Open question: archive and 通识 compete in one ranking. The best hit of each kind always keeps a
    // slot, so neither the 6,000 通识 entries nor the higher-scoring book headings crowd the other out.
    const merged = [...archivedAll, ...learningAll].sort(byScore).slice(0, limit);
    if (limit > 1) {
      for (const best of [archivedAll[0], learningAll[0]]) {
        if (merged.includes(best)) continue;
        const other = best.entryType === '通识学习';
        const drop = merged.map((chunk, i) => ({ chunk, i })).reverse()
          .find(({ chunk }) => (chunk.entryType === '通识学习') !== other && chunk !== archivedAll[0] && chunk !== learningAll[0]);
        if (drop) merged[drop.i] = best;
      }
    }
    result = merged.sort(byScore);
  } else {
    // Keep manual references first and reserve context for relevant general principles.
    const supplemental = namedScope && !needsSupplement && !requestedIds.size ? [] : learningAll;
    if (needsSupplement) {
      const references = componentCandidates.sort(byScore);
      // 向量候选只补在主路结果之后：结果头用关键词归档 archived，不能用
      // archivedAll——归档关键词为空时，仅向量命中的条目会排到结构引用前面，
      // 改写 primary 判定（planner-integration “原故障恢复”回归：向量条目
      // KB2000-20261015-YTOLF1504-011 曾排到 010/005 之前，导致观察未记录）。
      const reserve = Number(references.length > 0) + Number(learning.length > 0);
      result = archived.slice(0, archived.length ? Math.max(1, limit - reserve) : 0);
      const componentLimit = Math.max(0, limit - result.length - Number(learning.length > 0 && limit > result.length + 1));
      result.push(...references.slice(0, Math.min(2, componentLimit)));
      result.push(...learning.slice(0, Math.min(1, Math.max(0, limit - result.length))));
      result.push(...vectorArchived.slice(0, Math.max(0, limit - result.length)));
      if (!learning.length && result.length < limit) result.push(...vectorLearning.slice(0, 1));
    } else {
      const primaryLimit = supplemental.length && limit > 1 ? limit - 1 : limit;
      result = [...primary.slice(0, primaryLimit), ...supplemental.slice(0, Math.max(0, limit - Math.min(primary.length, primaryLimit)))];
    }
  }
  // An uncoded title or symptom can locate a table, but cannot select any
  // circuit within it. Keep this reference within the Agent search budget.
  result = result.map(chunk => chunk.spnFmiTable && !requestedIds.size ? { ...chunk, applicability: 'pending', faultCodes: undefined,
    heading: chunk.heading.replace(/\bSPN \d+(?: FMI \d+)?\s*/g, ''),
    text: '- 查阅说明：请提供同一条报码的 SPN 和 FMI，以便定位原表行。\n- 证据：' + chunk.locator,
  } : chunk.controllerCodeTable ? { ...chunk,
    text: chunk.text.split('\n').filter(line => !/^- (?:故障码|诊断步骤|代码原页|报码释义)：/.test(line)).join('\n') +
      '\n- 查阅说明：提供仪表上的控制器前缀和完整报码后可查询对应的原表行。',
  } : chunk);
  // Opportunistic expiration bounds memory as well as reuse time.
  for (const [key, entry] of retrievalCache) {
    if (entry.expiresAt <= now) retrievalCache.delete(key);
  }
  while (retrievalCache.size >= CACHE_MAX_ENTRIES) {
    retrievalCache.delete(retrievalCache.keys().next().value!);
  }
  if (exactRimCell) {
    // Shared table readings retain every model/page association in the catalog.
    // Narrow only the returned view, without mutating any cached source object.
    result = result.flatMap(chunk => {
      const locator = rimTreadLocator(chunk.locator, scope.models[0]);
      if (!locator || !chunk.locator) return [];
      let text = chunk.text;
      if (fenderField === 'both' && chunk.entryId?.includes('-RIM-FND-') && fenderBook.test(chunk.requiredManualNumber ?? '')) {
        const matches = fenderPositions.filter(row => row.entryId === chunk.entryId + '-POS' &&
          row.sourceId === chunk.sourceId && row.locator === chunk.locator && row.scopeBoundary === chunk.scopeBoundary &&
          row.requiredManualNumber === chunk.requiredManualNumber && row.requiredManualIssue === chunk.requiredManualIssue &&
          row.requiredMarket === chunk.requiredMarket && JSON.stringify(row.models) === JSON.stringify(chunk.models) &&
          referenceVerification(row.status) === 'verified' && hasIndexedReference(row));
        const combined = matches.length === 1 && pairedFenderText(text, matches[0].text);
        if (!combined) return [];
        text = combined + '\n- 同行位置编号：' + matches[0].entryId;
      }
      return [{ ...chunk, locator, pages: parsePages(locator), text: text.replace(chunk.locator, locator) }];
    });
  }
  if (cacheKey) retrievalCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, chunks: result.map(cloneChunk) });
  return result.map(cloneChunk);
}

/** 当前知识条目数（供 /api/health 或前端展示） */
export function stats() {
  const snapshot = peekRetrievalData();
  const archivedEntries = snapshot?.archivedEntries ?? 0;
  const learningEntries = snapshot?.learningEntries ?? 0;
  return { chunks: snapshot?.chunks.length ?? 0, archivedEntries, learningEntries, totalEntries: archivedEntries + learningEntries };
}

/** Content-free counters support single-retrieval checks and performance measurements. */
export function retrievalStats() {
  return { requests: retrievalRequests, cacheHits, scoringPasses, generation,
    cacheEntries: retrievalCache.size, cacheTtlMs: CACHE_TTL_MS, cacheMaxEntries: CACHE_MAX_ENTRIES };
}

/** 向量索引规模与构建耗时（第 3 步）；未建过索引时返回 0 值，不触发构建。 */
export function vectorRecallStats() {
  return vectorIndex
    ? { ...vectorIndex.stats, generation: vectorIndexGeneration }
    : { documents: 0, features: 0, buildMs: 0, generation: vectorIndexGeneration };
}

/** Operational invalidation also permits measuring cold retrieval without reloading manuals. */
export function clearRetrievalCache(): void {
  publicCitations.clear();
  retrievalCache.clear();
}

/** Source facts remain outside body truncation so applicability limits cannot be lost. */
export function describeSource(chunk: KnowledgeChunk): string {
  if (chunk.entryType === '通识学习') return [
    `通识条目：${chunk.entryId}｜主题：${chunk.locator}｜标题：${chunk.heading}`,
    `整理批次：${chunk.version}｜核验状态：${chunk.status}`,
    `正文定位：${chunk.source}#${chunk.entryId?.toLowerCase()}`,
    `用途限制：${chunk.scopeBoundary}`,
    ...(chunk.guidance ? [`公开来源：${chunk.guidance.id}｜${chunk.guidance.title}｜${chunk.guidance.section}｜${chunk.guidance.url}`] : []),
    ...(chunk.learningKind === 'terminology' ? [`资料来源：FAO AGROVOC｜概念：${chunk.sourceUrl}`] : []),
    chunk.generalEvidence
      ? '证据性质：通识（无手册页码）。本问题未指定品牌／型号，按用户2026-10-22决定作为通识证据参与分析；不是任何具体手册的说法，不能冒充原厂步骤或专用参数。'
      : chunk.learningKind === 'terminology'
        ? '来源性质：FAO AGROVOC术语关系参考；不是原厂手册证据，也不作为故障诊断证据。'
        : '来源性质：原创／模型辅助整理的通识资料；不是原厂手册证据。',
  ].join('\n');
  if (!chunk.entryId) return `来源：${chunk.source}｜章节：${chunk.heading}`;
  return [
    `条目：${chunk.entryId}｜来源编号：${chunk.sourceId}｜章节：${chunk.heading}`,
    `知识文档：${chunk.source}`,
    `品牌／型号：${chunk.brand}／${chunk.model}｜资料版本：${chunk.version}`,
    ...(chunk.engineModel ? [`资料明确的发动机型号：${chunk.engineModel}`] : []),
    ...(chunk.faultCodes?.length ? [`资料明确的故障码：${chunk.faultCodes.join('、')}`] : []),
    `原始资料：${chunk.originalPath}｜来源网址：${chunk.sourceUrl}`,
    ...(chunk.sourceTitle ? [`资料标题：${chunk.sourceTitle}`] : []),
    `原文定位：${chunk.locator}`,
    ...(chunk.roles?.length ? [`内容角色：${chunk.roles.join('/')}（${chunk.roleBasis}）`] : []),
    `核验状态：${chunk.status}｜资料类别：${chunk.entryType}`,
    ...(chunk.retrieval ? [`检索层级：${chunk.retrieval.tier}；${chunk.retrieval.basis.join('；')}。${chunk.retrieval.referenceOnly ? '仅作参考，不证明当前症状的原因、操作许可或专用参数。' : ''}`] : []),
    `适用性：${chunk.applicability === 'matched' ? '品牌／型号匹配，市场、配置及手册版本仍需核对' : '具体机型适用性待核实，不直接套用操作或参数'}`,
    `适用限制：${chunk.scopeBoundary}`,
  ].join('\n');
}

function promptBlock(chunk: KnowledgeChunk, ordinal: number): string {
  return `【片段 ${ordinal}】\n${describeSource(chunk)}\n\n${chunk.text}`;
}

/** Keep complete evidence blocks, including their closing safety and configuration limits. */
export function selectPromptChunks(found: KnowledgeChunk[], maxChars = DEFAULT_PROMPT_CONTEXT_MAX_CHARS): KnowledgeChunk[] {
  const budget = Number.isFinite(maxChars) ? Math.max(0, Math.floor(maxChars)) : DEFAULT_PROMPT_CONTEXT_MAX_CHARS;
  const selected: KnowledgeChunk[] = [];
  let used = 0;
  for (const chunk of found) {
    const length = promptBlock(chunk, selected.length + 1).length + (selected.length ? '\n\n---\n\n'.length : 0);
    if (used + length > budget) continue;
    selected.push(chunk);
    used += length;
  }
  return selected;
}

/** 把预算内的完整片段格式化为 system prompt 文本，不截断操作边界。 */
export function formatForPrompt(found: KnowledgeChunk[], maxChars = DEFAULT_PROMPT_CONTEXT_MAX_CHARS): string {
  return selectPromptChunks(found, maxChars).map((chunk, i) => promptBlock(chunk, i + 1)).join('\n\n---\n\n');
}
