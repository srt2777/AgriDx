import { cellRequest } from '../knowledge/table-selection';
import { weightColumnRiskText } from '../knowledge/unballasted';
import { isWheelTable, wheelTableSubjects } from '../knowledge/wheel-table';
import { figureLabelReference } from '../knowledge/figure-legend';
import { clutchServiceRisk } from './symptom-inquiry';
import { pumpServiceRisk } from '../knowledge/compact-pump';
import { printedFieldRequest } from '../knowledge/manual-topic';
import { isAxleEntry, axleSubjects } from '../knowledge/axle-chart';
import type { CoordinationDecision, DiagnosisCandidateAssessment, DiagnosticCoverageKey, DiagnosticRiskLevel, DiagnosisMode, RouteReason } from '../../shared/diagnosis';
import type { KnowledgeChunk } from '../knowledge/retriever';
import { archiveApplicability, queryWithoutIdentity, resolveScope, type RetrievalContext, type ResolvedScope } from '../knowledge/scope';
import { hasIndexedReference, isManualDirectoryLookup, isManualValueLookup, mentionsEntryId, referenceVerification, requiredDiagnosticCoverage } from '../knowledge/evidence';
import { faultCodeKey, matchesSingleFaultRow, requestedFaultCodes, type FaultCodeClarification } from '../knowledge/fault-codes';
import { sriSpeedSubjects } from '../knowledge/sri-speed';
import { rimTreadSubjects } from '../knowledge/rim-tread';
import { manualPoint } from './manual-point';
import { diagramReference, hasReliableManualEvidence } from './reply';
import { sevenRTyreField, tyreFailure, tyreFieldMatches } from '../knowledge/tyre-lookup';
export { requiredDiagnosticCoverage } from '../knowledge/evidence';

export interface DiagnosisRouterConfig {
  defaultMode: DiagnosisMode;
  configValid: boolean;
  allowExternalAi: boolean;
  /** Raw keyword-weighted overlap, never a probability or diagnostic confidence. */
  highRelevanceThreshold: number;
  mediumRelevanceThreshold: number;
}
export const DEFAULT_ROUTER_CONFIG: Readonly<DiagnosisRouterConfig> = Object.freeze({
  defaultMode: 'auto', configValid: true, allowExternalAi: true,
  highRelevanceThreshold: 8, mediumRelevanceThreshold: 3,
});
export interface DiagnosisRouterInput {
  query: string;
  currentQuery: string;
  scope: RetrievalContext & { engineModel?: string; faultCodes?: string[] };
  retrieved: KnowledgeChunk[];
  clarificationNeeded: boolean;
  /** A carried warning can only raise risk, never grant evidence authority. */
  reportedDanger?: boolean;
  faultCodeClarification?: FaultCodeClarification;
  requestedMode?: DiagnosisMode;
  llmConfigured: boolean;
  llmConfigValid?: boolean;
  /** Explicit conflicts discovered by the caller; no model is used to invent one. */
  evidenceConflict?: boolean;
  /** Independently checked against the active source snapshot; undefined for injected/unknown stores. */
  manualAvailable?: boolean;
}
const TECHNICAL = new Set(['维护/故障知识', '操作/维护知识', '安全操作', '系统安装/调试']);
export const UNCERTAIN_SCOPE = /待核实|待核验|待确认|未确认|未核实|未核验|未知|不明确/;
const UNSAFE_SERVICE_REQUEST = /(?:悬空|悬吊)[^。！？\n]{0,30}(?:不停车|不停机|未停机|伸手)[^。！？\n]{0,16}(?:调|碰|拆|修)|(?:旁路|绕过|跨接)[^。！？\n]{0,8}(?:保险丝|熔断器)/;
const HIGH_RISK = /制动|刹车|刹不住|刹不灵|转向|方向盘|方向重|方向失灵|动力输出|\bpto\b|传动轴|万向节|万向轴|高压(?:液压|油|管|燃油|共轨|电)|液压油喷射|油液喷射|油管(?:喷油|破裂|爆裂)|\bhydraulic\b[^.?!\n]{0,24}(?:pressure|hose|line|spray|inject|leak)|热(?:车|机|水箱)[^。！？\n]{0,12}(?:开|拧|拆)[^。！？\n]{0,8}(?:盖|散热器)|发动机飞车|飞车|失控|自行加速|发动机超速|超速运转|\b(?:brakes?|braking|steering|runaway|overspeed)\b|high[ -]pressure[^。！？\n]{0,16}(?:hydraulics?|fuel|oil|line)|液压[^。！？\n]{0,16}(?:拆|松|卸|接头|压力)|共轨|喷油器[^。！？\n]{0,12}(?:拆|卸|松)|(?:带压|运转中|未熄火|不停机)[^。！？\n]{0,16}(?:拆|松|卸|检修|维修|检查|(?:更换|换)(?:吸油|回油|液压油?|机油|柴油|燃油)?滤(?:芯|清器))|短接|绕过[^。！？\n]{0,12}(?:安全|联锁)|解除[^。！？\n]{0,12}(?:安全|联锁)/i;
// A request for help is not permission for intrusive repair. Only these explicit
// actions stop an otherwise ordinary, unknown-risk diagnostic discussion.
const INTRUSIVE_REQUEST = /拆卸|拆装|怎么拆|如何拆|怎么换|如何换|怎么调|如何调|调压|带电测量|拆解|disassembl|dismantl/i;
const PARAMETER_REQUEST = /故障码.*(?:含义|意思|解释)|(?:含义|解释).*故障码|(?:压力|扭矩|间隙|电压|温度).*(?:标准|多少|参数)|(?:标准|规定).*(?:压力|扭矩|间隙|电压|温度)/;
const SYNTHESIS_REQUEST = /综合|比较|对比(?!度)|多种故障|多个故障|一起分析/;

function exactLookup(question: string, found: KnowledgeChunk[], scope: RetrievalContext, resolved: ResolvedScope, query: string): KnowledgeChunk | undefined {
  const samples = found.filter(chunk => chunk.trialSample && hasIndexedReference(chunk) &&
    referenceVerification(chunk.status) === 'verified' && chunk.applicability === 'matched' &&
    !chunk.retrieval?.referenceOnly && archiveApplicability(chunk, resolved) === 'matched');
  if (samples.length && !SYNTHESIS_REQUEST.test(question)) {
    const record = diagramReference(question, samples);
    if (record) return record.chunk;
  }
  // A unique reviewed code row is a direct documentary lookup even when its manual
  // gives an operator action and leaves root-cause diagnosis to a separate procedure.
  const row = found.length === 1 && found[0].singleFaultRow ? found[0] : undefined;
  if (row && scope.model && row.applicability === 'matched' && !row.retrieval?.referenceOnly &&
      hasIndexedReference(row) && referenceVerification(row.status) === 'verified' && archiveApplicability(row, resolved) === 'matched' &&
      !/为什么|根本原因|分析|比较|综合|还伴随|还出现|另外|短接|绕过|拆卸|怎么拆|如何拆/.test(question)) {
    const requests = requestedFaultCodes(queryWithoutIdentity(row.spnFmiTable ? query : question), scope.faultCodes ?? []);
    if (requests.length && requests.every(request => matchesSingleFaultRow(row.faultCodes ?? [], request))) return row;
  }
  if (!/查阅|查找|查看|原文|摘录|手册|资料|说明书/.test(question) || /为什么|原因|分析|比较|综合|诊断|怎么办/.test(question) || !scope.brand || !scope.model || resolved.identityConflict) return;
  const normalize = (s: string) => queryWithoutIdentity(s).toLowerCase().replace(/[\s\p{P}]/gu, '');
  const normalizedQuestion = normalize(question);
  const direct = found.filter(c => !c.retrieval?.referenceOnly && !['component', 'general'].includes(c.retrieval?.tier ?? '') &&
    hasIndexedReference(c) && TECHNICAL.has(c.entryType ?? '') && c.applicability === 'matched' &&
    [c.locator, c.version, c.scopeBoundary].every(v => v?.trim()) && referenceVerification(c.status) === 'verified' && !UNCERTAIN_SCOPE.test(c.scopeBoundary ?? '') &&
    (mentionsEntryId(question, c.entryId!) || (() => {
      const heading = c.heading.split('｜').at(-1) ?? c.heading;
      const normalizedHeading = normalize(heading);
      return normalizedHeading.length >= 4 && normalizedQuestion.includes(normalizedHeading);
    })()));
  return direct.length === 1 && direct[0] === found[0] ? direct[0] : undefined;
}

function candidateMatch(chunk: KnowledgeChunk, input: DiagnosisRouterInput, resolved: ResolvedScope): DiagnosisCandidateAssessment['modelMatch'] {
  if (resolved.identityConflict) return 'conflict';
  // Retrieval normally excludes conflicts. Recheck supplied results so callers
  // cannot turn explicitly incompatible documents into trusted AI context.
  if (chunk.brand && chunk.model && !archiveApplicability(chunk, resolved)) return 'conflict';
  // No engine or fault-code alias registry exists. Preserve significant
  // punctuation instead of inventing E-001 = E001 or 12/34 = 1234 aliases.
  const engineIdentity = (value: string) => value.trim().toUpperCase().replace(/\s+/g, ' ');
  const codeIdentity = (value: string) => faultCodeKey(value.trim().replace(/\s+/g, '')).toUpperCase();
  if (input.scope.engineModel && chunk.engineModel && engineIdentity(input.scope.engineModel) !== engineIdentity(chunk.engineModel)) return 'conflict';
  if (input.scope.faultCodes?.length && chunk.faultCodes?.length && !input.scope.faultCodes.every(code => {
    if (!chunk.singleFaultRow) return chunk.faultCodes!.some(known => codeIdentity(known) === codeIdentity(code));
    const requests = requestedFaultCodes('', [code]);
    return requests.length === 1 && matchesSingleFaultRow(chunk.faultCodes!, requests[0]);
  })) return 'conflict';
  if (chunk.configuration && !resolved.configurations.includes(chunk.configuration)) return 'unknown';
  if (chunk.driveConfiguration && chunk.requiresExplicitDrive !== false &&
      !resolved.driveConfigurations.includes(chunk.driveConfiguration)) return 'unknown';
  if (input.scope.engineModel && !chunk.engineModel) return 'unknown';
  if ((input.scope.faultCodes?.length || /故障码.*(?:含义|意思|解释)/.test(input.currentQuery)) && !chunk.faultCodes?.length) return 'unknown';
  if (UNCERTAIN_SCOPE.test(chunk.scopeBoundary ?? '')) return 'unknown';
  if (chunk.retrieval?.referenceOnly || chunk.retrieval?.tier === 'component' || chunk.retrieval?.tier === 'general') return 'compatible';
  if (chunk.applicability === 'matched') return 'exact';
  // General documents without an identity may be useful context, but their
  // lack of indexed provenance prevents a deterministic direct repair answer.
  if (!chunk.entryId && !chunk.brand && !chunk.model && resolved.genericKnowledge) return 'compatible';
  return 'unknown';
}

/** One in-memory pass over already-retrieved documents. No retrieval, IO, env reads or AI calls. */
export function decideDiagnosisRoute(input: DiagnosisRouterInput, config: Readonly<DiagnosisRouterConfig> = DEFAULT_ROUTER_CONFIG): CoordinationDecision {
  const requestedMode = input.requestedMode ?? config.defaultMode;
  const effectiveMode = config.allowExternalAi ? requestedMode : 'knowledge_only';
  const resolved = resolveScope(input.query, input.scope);
  const requiredCoverage = requiredDiagnosticCoverage(input.currentQuery);
  const validThresholds = Number.isFinite(config.highRelevanceThreshold) && Number.isFinite(config.mediumRelevanceThreshold) && config.mediumRelevanceThreshold > 0 && config.highRelevanceThreshold >= config.mediumRelevanceThreshold;
  const isAssisted = effectiveMode === 'ai_assisted';
  const tyreField = sevenRTyreField(input.currentQuery, input.scope);
  // A unique verified chart cell can answer this narrowly scoped question
  // locally. It remains documentary reference material in a diagnosis.
  const only = input.retrieved.length === 1 ? input.retrieved[0] : undefined;
  const point = !isAssisted && !tyreField && !input.reportedDanger && !input.clarificationNeeded && !input.faultCodeClarification &&
    !input.scope.faultCodes?.length && !input.scope.engineModel &&
    (only?.controllerRow || cellRequest(input.currentQuery) || !requestedFaultCodes(input.currentQuery, []).length)
    ? manualPoint(input.currentQuery, input.retrieved, resolved) : undefined;
  const wheel = only && isWheelTable(only) && !input.reportedDanger && !input.clarificationNeeded &&
    !input.faultCodeClarification && !input.scope.engineModel && wheelTableSubjects(input.currentQuery).size === 3;
  const axle = only && isAxleEntry(only) && !input.reportedDanger && !input.clarificationNeeded &&
    !input.faultCodeClarification && !input.scope.engineModel && axleSubjects(input.currentQuery).size > 0;
  // An exact printed specification is a document lookup. A fault row
  // mentioning the same component must not replace the selected table row.
  const specification = !isAssisted && !point && !tyreField && !input.reportedDanger && !input.clarificationNeeded &&
    !input.faultCodeClarification && !input.scope.engineModel && !input.scope.faultCodes?.length &&
    !requestedFaultCodes(input.currentQuery, []).length && resolved.models.length === 1 &&
    resolved.manualNumbers?.length === 1 && resolved.manualIssues?.length === 1 &&
    resolved.machineSerial && isManualValueLookup(input.currentQuery) &&
    !/故障|异常|失效|不正常|泄漏|漏油|报警|坏了|没劲|怎么办|能否|能不能|怎么修|怎么调|为什么|原因|怎么查|区别|对比/.test(input.currentQuery)
    ? diagramReference(input.currentQuery, input.retrieved.filter(row =>
      row.entryType === '机型资料' && row.requiresExactModel && !row.retrieval?.referenceOnly &&
      row.requiredManualNumber === resolved.manualNumbers?.[0] && row.requiredManualIssue === resolved.manualIssues?.[0] &&
      row.minimumMachineSerial && printedFieldRequest(input.currentQuery, row.text) &&
      hasIndexedReference(row) && referenceVerification(row.status) === 'verified' &&
      row.applicability === 'matched' && archiveApplicability(row, resolved) === 'matched' &&
      row.scopeBoundary?.trim() && !UNCERTAIN_SCOPE.test(row.scopeBoundary)))?.chunk : undefined;
  // Directory and unit-gap rows are still reference-only. A precise
  // citation can be shown locally without promoting either to a repair fact.
  const bookReference = !isAssisted && !point && !specification && !input.reportedDanger &&
    !input.clarificationNeeded && !input.faultCodeClarification && !input.scope.engineModel &&
    !input.scope.faultCodes?.length && !requestedFaultCodes(input.currentQuery, []).length &&
    resolved.models.length === 1 && resolved.manualNumbers?.length === 1 &&
    (isManualDirectoryLookup(input.currentQuery) || isManualValueLookup(input.currentQuery) && resolved.machineSerial)
    ? diagramReference(input.currentQuery, input.retrieved.filter(row =>
      (row.entryType === '资料索引' && isManualDirectoryLookup(input.currentQuery) ||
        row.entryType === '资料核验' && row.requiredManualIssue && row.requiredManualIssue === resolved.manualIssues?.[0] &&
        printedFieldRequest(input.currentQuery, row.text)) &&
      row.requiredManualNumber === resolved.manualNumbers?.[0] && hasIndexedReference(row) &&
      referenceVerification(row.status) === 'verified' && row.applicability === 'matched' &&
      archiveApplicability(row, resolved) === 'matched'))?.chunk : undefined;
  // This is a principle printed on a chart, not a request to open a cap
  // or diagnose overheating. Do not grant other "why" questions this route.
  const cooling = !isAssisted && !point && !tyreField && !input.reportedDanger && !input.clarificationNeeded &&
    !input.faultCodeClarification && !input.scope.engineModel && !input.scope.faultCodes?.length &&
    resolved.models.length === 1 && resolved.brand === '麦赛福格森' &&
    /^(?:麦赛福格森)?(?:MF3\d\d)?(?:冷却液压力盖|水箱盖|散热器盖)(?:为什么|为何)能?提高沸点$/i.test(
      input.currentQuery.normalize('NFKC').replace(/[,\s?。!]/g, ''))
    ? input.retrieved.filter(c => c.entryType === '机型资料' && c.sourceId === 'SRC-MF-300-1856559M1-FR' &&
      !c.retrieval?.referenceOnly && c.applicability === 'matched' && archiveApplicability(c, resolved) === 'matched' &&
      hasIndexedReference(c) && referenceVerification(c.status) === 'verified' && /^- 图表查值：.*压力盖.*沸点/m.test(c.text))
    : [];
  const principle = cooling.length === 1 ? diagramReference(input.currentQuery, cooling)?.chunk : undefined;
  const chart = (point?.bookOnly ? undefined : point?.chunk) ?? specification ?? principle ?? (!isAssisted && only &&
    (only.entryType === '机型资料' || axle && only.entryType === '操作/维护知识') &&
    only.requiresExactModel && !only.retrieval?.referenceOnly && only.applicability === 'matched' &&
    !UNCERTAIN_SCOPE.test(only.scopeBoundary ?? '') && !input.scope.faultCodes?.length &&
    (axle || wheel || figureLabelReference(input.currentQuery, only, input.scope.model) || only.entryId?.includes('-RIM-') && rimTreadSubjects(input.currentQuery, input.scope.model).size === 3 ||
      only.entryId?.includes('-SRI-') && sriSpeedSubjects(input.currentQuery).size === 3) &&
    archiveApplicability(only, resolved) === 'matched'
    ? diagramReference(input.currentQuery, [only], input.scope.model)?.chunk : undefined);
  const exact = isAssisted ? undefined : chart ?? (tyreField
    ? diagramReference(input.currentQuery, input.retrieved.filter(chunk => tyreFieldMatches(tyreField, chunk, input.currentQuery) &&
      hasReliableManualEvidence([chunk]) && archiveApplicability(chunk, resolved) === 'matched'))?.chunk
    : exactLookup(input.currentQuery, input.retrieved, input.scope, resolved, input.query));
  const indexedDocuments = new Map<string, string>();
  const conflictingEntryIds = new Set<string>();
  const candidates: DiagnosisCandidateAssessment[] = input.retrieved.map(chunk => {
    const hasValidScore = chunk.relevance?.method === 'keyword-weighted-overlap' && chunk.relevance.calibrated === false && Number.isFinite(chunk.relevance.score) && chunk.relevance.score >= 0;
    const score = hasValidScore ? chunk.relevance!.score : null;
    const invalidScore = chunk.relevance !== undefined && !hasValidScore;
    const modelMatch = candidateMatch(chunk, input, resolved);
    const verification = referenceVerification(chunk.status);
    const sourceIndexed = hasIndexedReference(chunk);
    if (sourceIndexed) {
      const signature = JSON.stringify([chunk.sourceId, chunk.version, chunk.locator, chunk.text]);
      const previous = indexedDocuments.get(chunk.entryId!);
      if (previous !== undefined && previous !== signature) conflictingEntryIds.add(chunk.entryId!);
      else indexedDocuments.set(chunk.entryId!, signature);
    }
    const coverage: Partial<Record<DiagnosticCoverageKey, boolean>> = chunk.diagnosticMetadata?.coverage ?? {};
    const coverageSufficient = requiredCoverage.every(key => coverage[key] === true);
    const level = score === null ? 'unknown' : score >= config.highRelevanceThreshold ? 'high' : score >= config.mediumRelevanceThreshold ? 'medium' : 'low';
    const learningReference = chunk.entryType === '通识学习' && chunk.diagnosticEvidence === false;
    const structuralReference = chunk.retrieval?.referenceOnly &&
      (['component', 'general'].includes(chunk.retrieval.tier) || chunk.retrieval.recall === 'vector');
    const excluded = invalidScore || verification === 'failed' || modelMatch === 'conflict' || level === 'low' && !structuralReference || Boolean(chunk.entryId && !sourceIndexed && !learningReference);
    const directEligible = !isAssisted && !excluded && !chunk.retrieval?.referenceOnly &&
      (!specification || chunk === specification) &&
      !['component', 'general'].includes(chunk.retrieval?.tier ?? '') && sourceIndexed && (chunk === chart || TECHNICAL.has(chunk.entryType ?? '')) && modelMatch === 'exact' && verification === 'verified' &&
      [chunk.locator, chunk.version, chunk.scopeBoundary].every(v => v?.trim()) && (chunk === exact || !tyreField && level === 'high' && coverageSufficient && chunk.diagnosticMetadata?.riskLevel === 'low');
    return { entryId: chunk.entryId, sourceId: chunk.sourceId, relevance: { score, method: score === null ? 'unavailable' : 'keyword-weighted-overlap', calibrated: false, level },
      coverage, coverageSufficient, modelMatch, referenceVerification: verification, verificationBasis: verification === 'verified' ? 'document-review' : 'none',
      sourceIndexed, riskLevel: chunk.diagnosticMetadata?.riskLevel ?? 'unknown', directEligible, excluded,
      ...(chunk.retrieval ? { retrieval: { ...chunk.retrieval, basis: [...chunk.retrieval.basis] } } : {}) };
  });
  for (const candidate of candidates) {
    if (candidate.entryId && conflictingEntryIds.has(candidate.entryId)) {
      candidate.excluded = true;
      candidate.directEligible = false;
    }
  }
  const evidenceConflict = input.evidenceConflict || conflictingEntryIds.size > 0;
  const usable = candidates.filter(candidate => !candidate.excluded);
  const direct = candidates.filter(candidate => candidate.directEligible);
  // Unindexed information-collection templates may list risky systems merely
  // as follow-up examples. Such boilerplate is not evidence of this query's risk.
  // 向量-only 命中也不参与高风险判定：它是无关键词重叠的语义猜测（分 0），
  // 不能仅凭它把路由推向 safe——否则一次同义补位就会打断原故障的观察记录
  //（planner-integration “原故障恢复”回归）；高风险升级仍以关键词命中的
  // 证据为准。
  // An uncertain model reference needs a strong topic match to change risk.
  // Common words alone can surface a different subsystem in an open question.
  const indexedHighRisk = candidates.some((candidate, index) => !candidate.excluded && candidate.sourceIndexed &&
    candidate.retrieval?.recall !== 'vector' &&
    (!candidate.retrieval?.referenceOnly || candidate.relevance.level === 'high') &&
    TECHNICAL.has(input.retrieved[index].entryType ?? '') && candidate.riskLevel === 'high');
  const riskLevel: DiagnosticRiskLevel = (input.reportedDanger || HIGH_RISK.test(`${weightColumnRiskText(input.query)}\n${weightColumnRiskText(input.currentQuery)}`) || clutchServiceRisk(input.currentQuery) || pumpServiceRisk(input.currentQuery) || tyreFailure(input.currentQuery) || UNSAFE_SERVICE_REQUEST.test(input.currentQuery)) || indexedHighRisk ? 'high'
    : usable.length && usable.every(candidate => candidate.riskLevel === 'low') ? 'low' : 'unknown';
  const reliable = usable.some(candidate => candidate.sourceIndexed && candidate.referenceVerification === 'verified' && candidate.modelMatch === 'exact' && candidate.relevance.level === 'high');
  // 2026-10-22: for an open question (no brand/model) 通识 entries count as partial, never direct, evidence.
  const hasDiagnosticEvidence = candidates.some((candidate, index) => !candidate.excluded && (candidate.sourceIndexed && TECHNICAL.has(input.retrieved[index].entryType ?? '')
    || input.retrieved[index].generalEvidence === true && input.retrieved[index].entryType === '通识学习' && resolved.openArchive));
  const evidenceLevel: CoordinationDecision['evidenceLevel'] = !hasDiagnosticEvidence && !(chart && direct.length === 1) ? 'none'
    : !isAssisted && direct.length === 1 && !SYNTHESIS_REQUEST.test(input.currentQuery) && !evidenceConflict ? 'direct_reference' : 'partial';
  const ids = (selected: DiagnosisCandidateAssessment[]) => [...new Set(selected.flatMap(candidate => candidate.entryId ? [candidate.entryId] : []))];
  const sufficient = !evidenceConflict && usable.some(candidate => candidate.sourceIndexed && candidate.referenceVerification === 'verified' &&
    candidate.modelMatch === 'exact' && candidate.relevance.level === 'high' && candidate.coverageSufficient &&
    !candidate.retrieval?.referenceOnly && !['component', 'general'].includes(candidate.retrieval?.tier ?? ''));
  const retrievalOutcome = sufficient ? 'sufficient' as const : input.manualAvailable === false ? 'no_manual' as const
    : usable.length ? 'insufficient_evidence' as const : 'no_results' as const;
  const result = (route: CoordinationDecision['route'], reason: RouteReason): CoordinationDecision => ({
    requestedMode, effectiveMode, route, reason, evidenceLevel, llmConfigured: input.llmConfigured,
    knowledgeIds: ids(usable), aiRequired: route === 'ai', riskLevel, requiredCoverage, candidates,
    directEligibleIds: ids(direct), referenceOnlyIds: ids(usable.filter(candidate => !candidate.directEligible)), excludedKnowledgeIds: ids(candidates.filter(candidate => candidate.excluded)),
    retrievalOutcome,
  });
  // A reviewed manual still does not authorize dangerous disassembly. High-risk
  // paths deliberately remain limited safety replies in every public mode.
  if (riskLevel === 'high') return result('safe', reliable ? 'high_risk_restricted' : 'high_risk_insufficient_evidence');
  if (riskLevel === 'unknown' && INTRUSIVE_REQUEST.test(`${input.query}\n${input.currentQuery}`)) return result('safe', 'unknown_operation_risk');
  if (input.clarificationNeeded || resolved.identityConflict || resolved.ambiguous) return result('clarify', 'identity_conflict');
  if (evidenceConflict) return result('clarify', 'knowledge_conflict');
  if (input.faultCodeClarification) return result('clarify', 'insufficient_evidence');
  if (tyreField && !isAssisted && !direct.length) return result('clarify', 'tyre_details');
  if (resolved.trial?.sourceIds && !usable.some(candidate => candidate.sourceIndexed)) return result('local', 'insufficient_evidence');
  if ((!resolved.brand || !resolved.models.length) && PARAMETER_REQUEST.test(input.currentQuery)) return result('clarify', 'identity_required');
  if (!config.configValid || !validThresholds) return result('local', 'invalid_config');
  if (!config.allowExternalAi) return result('local', 'server_local_only');
  if (effectiveMode === 'knowledge_only') return result('local', 'local_requested');
  if (effectiveMode === 'auto' && bookReference && !direct.length && usable.some(candidate =>
      candidate.entryId === bookReference.entryId && candidate.modelMatch === 'exact')) {
    return result('local', 'insufficient_evidence');
  }
  if (effectiveMode === 'auto' && point?.bookOnly && !direct.length && usable.some(candidate =>
      candidate.entryId === point.chunk.entryId && candidate.relevance.level === 'high' && candidate.modelMatch === 'unknown')) {
    return result('local', 'direct_reference');
  }
  if (effectiveMode === 'auto' && evidenceLevel === 'direct_reference') return result('local', 'direct_reference');
  if (input.llmConfigValid === false) return result('local', 'llm_config_invalid');
  if (!input.llmConfigured) return result('local', 'llm_not_configured');
  return result('ai', isAssisted ? 'ai_requested' : evidenceLevel === 'none' ? 'insufficient_evidence' : 'synthesis_requested');
}

/** Named public entry point; the function remains stateless and deterministic. */
export class DiagnosisRouter {
  static decide(input: DiagnosisRouterInput, config: Readonly<DiagnosisRouterConfig> = DEFAULT_ROUTER_CONFIG): CoordinationDecision {
    return decideDiagnosisRoute(input, config);
  }
  decide(input: DiagnosisRouterInput, config: Readonly<DiagnosisRouterConfig> = DEFAULT_ROUTER_CONFIG): CoordinationDecision {
    return decideDiagnosisRoute(input, config);
  }
}
