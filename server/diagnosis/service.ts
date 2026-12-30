import { lostStop } from './operator-risk';
import { SAFE_STOP } from '../../shared/diagnostic-presentation';
import { observationDetail, observationEvidence, observationField, observationFollowUp, rankOperatorEvidence } from './observation-ranking';
import { dimensionConflict, dimensionInquiry, measurementTurn } from './dimension-inquiry';
import { sixMInquiry, sixMReadout } from './six-m-service';
import { englishIntake, serviceLanguage } from './service-language';
import { serviceReference } from './service-reference';
import { freshObservation } from './field-conditions';
import { plainStartReply } from './spoken-field';
import { electricIntake, electricReference } from './electric-intake';
import { drawingRequest } from './drawing-request';
import { exhibitInquiry } from './exhibit-inquiry';
import { asksForSameTable, hitchObservation, loadComparison, slowLinkage, slowerHitchDirection, spokenNameplate } from '../knowledge/operator-language';
import { cellRequest, isIndexedCell } from '../knowledge/table-selection';
import { engineGroup, engineInquiry } from './engine-inquiry';
import { isEngineRow, TROUBLE_LIMIT } from '../knowledge/engine-trouble';
import { wheelInquiry } from './wheel-inquiry';
import { isWheelTable } from '../knowledge/wheel-table';
import { figureLabelQuery, isFigureLabel } from '../knowledge/figure-legend';
import { parkedSubject } from './parked-reference';
import { asksForStartPage, asksServiceInterval, coldSmokeExplanation, coldSmokeFollowUp, coldSmokeId, compatibleStart, isStartPage, serviceIntervalPrompt, startPageReply } from './operator-principles';
import { guidanceReply, smallTractorTarget } from './small-tractor';
import { parseManualReference } from '../../shared/manual-reference';
import { manualReferenceReply, printedManualRequest } from './manual-reference';
import { pneumaticDiagram, publicationReply, publicationTurn } from './publication-reply';
import { axleInquiry } from './axle-inquiry';
import { isAxleEntry, axleReference } from '../knowledge/axle-chart';
import { sha256Hex } from '../../shared/sha256';
import { chooseCompleteAnswer } from '../../agent/learning/answer-rewards';
import { isAnswerStyle, type AnswerStyle } from '../../shared/answer-preference';
import { cardLookupReply, relatedCardLinks, type CardArchive } from '../../shared/card-reference';
import { researchKnowledgeReply } from '../../shared/research-knowledge';
import { literatureChatReply, type LiteratureSearch } from '../../shared/literature-archive';
import type { ChatResponse, DiagnosisTrace } from '../../shared/chat';
import type { DiagnosisCandidateAssessment, DiagnosticReply } from '../../shared/diagnosis';
import type { LongTermEntry, SessionDetail, PriorDeviceReport } from '../../shared/memory';
import { spokenEntryId, queryWithoutIdentity, withoutReportedSpeedChange, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { requestedFaultCodes } from '../knowledge/fault-codes';
import { detailLead } from '../knowledge/controller-details';
import { clutchServiceRisk, symptomInquiry } from './symptom-inquiry';
import { symptomRequest, symptomGroup, matchesSymptom, admissibleGroup, symptomReadout, listPosition, selectShownItem, SYMPTOM_LIMIT } from './symptom-table';
import { manualPoint, citedPoint, faultRowPoint, citeFaultRow, gradeFollowUp, missingFastener } from './manual-point';
import { nonstandardPartQuestion, pumpServiceRisk, smallTractorOilInquiry } from '../knowledge/compact-pump';
import { editionField, editionInquiry } from './edition-lookup';
import { smallTyreInquiry } from './small-tyres';
import { fenderInquiry, fenderMiss } from './fender-inquiry';
import { rimInquiry } from './rim-inquiry';
import { standaloneCluster } from './cluster-inquiry';
import { sriInquiry, unlistedSriLookup } from './sri-inquiry';
import { sriMissReason } from '../knowledge/sri-availability';
import { sriConflictingRow, sriSpeedReference } from '../knowledge/sri-speed';
import { rimTreadReference } from '../knowledge/rim-tread';
import { locatedLeak, driveObservation, fieldDanger, fieldReply, observedTerms } from './field-observations';
import { controllerReport, isBareControllerQuestion, resolveDiagnosticContext } from '../knowledge/conversation';
import { buildSystemPrompt } from '../knowledge/systemPrompt';
import { buildDiagnosticReply, renderDiagnosticReply } from './reply';
import { sevenRTyreField, tyreFailure } from '../knowledge/tyre-lookup';
import { filterDiagnosticAnswer } from './answerGuard';
import { decideCoordination, coordinationConfig, ROUTE_MESSAGES } from '../knowledge/coordination';
import { planDiagnosticTurn, plannerConversationHints } from './plannerIntegration';
import { identifyPlannerTopic, isPlannerTopic, plannerStepAliases } from './plannerPlans';
import type { PlannerCheckpoint, PlannerCheckpointCommit } from '../memory/store';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { causeRequest, matchesCause, printedGroup } from './printed-causes';
import { manualEntryViews, printedCauseRows, readPublication, retrieve, selectPromptChunks, formatForPrompt, hasApplicableManual, getFaultCodeDiagnostics, nextControllerQuestion, unmatchedControllerReading, type KnowledgeChunk } from '../knowledge/retriever';
import { buildRoleFlow } from '../knowledge/roles';
import { memoryPrompt, recentMessages } from '../memory/context';
import type { LlmRouter } from '../llm/router';
import { ProviderError, type ChatMessage } from '../llm/types';
import type { DiagnosticRequest } from './request';
import { diagnosticRuntimeConfig, type DiagnosticRuntimeConfig } from './config';
import { runAgent, type AgentRunResult, type AgentToolEvent } from '../../agent/runner';
import { buildDiagnosticTrajectory, type DiagnosticTrajectory, type TrajectoryOutcome } from '../../agent/learning/trajectory';
import { buildContextRegistry } from '../../agent/context-tools';

export interface DiagnosticMemory {
  session: SessionDetail;
  priorReports: PriorDeviceReport[];
  /** Promoted long-term entries only reach the prompt via memoryPrompt (R11). */
  longTerm?: LongTermEntry[];
  plannerCheckpoint?: PlannerCheckpoint;
  /** Only an owner-bound host with atomic checkpoint persistence enables Planner. */
  plannerSessionSeed?: string;
}
export type DiagnosticProvider = Pick<LlmRouter, 'hasAnyConfigured' | 'chat'> & Partial<Pick<LlmRouter, 'getStatus' | 'toolProvider' | 'chatStream'>>;
export const PLANNER_COMMIT = Symbol('server-only-planner-commit');
export type DiagnosticResult = ChatResponse & { [PLANNER_COMMIT]?: PlannerCheckpointCommit };
/**
 * Streaming callers receive the accepted AI supplement after the complete
 * answer passes the source, action and length checks. Local replies use only
 * the final envelope.
 */
export type DiagnosticService = (request: DiagnosticRequest, memory?: DiagnosticMemory, signal?: AbortSignal, onDelta?: (text: string) => void) => Promise<DiagnosticResult>;
export interface DiagnosticDecisionLog {
  mode: string;
  requestedMode: string;
  route: string;
  reason: string;
  riskLevel?: string;
  /** Guard rule codes that rejected or trimmed the AI supplement; null when nothing was rejected. */
  outputIssues?: string[] | null;
  knowledgeIds: string[];
  provider: string;
  trace: DiagnosisTrace;
  candidates: DiagnosisCandidateAssessment[];
}
export interface DiagnosticDependencies {
  literatureSearch?: LiteratureSearch;
  cardArchive?: CardArchive;
  retrieve?: typeof retrieve;
  manualEntries?: typeof manualEntryViews;
  /** Preview can open a verified record without initializing model-wide retrieval. */
  readManual?: (id: string, signal?: AbortSignal) => Promise<ReturnType<typeof manualEntryViews> | undefined>;
  /** Static previews can fetch evidence after identity and history resolution.
   * The regular server already has its complete immutable snapshot in memory. */
  /** Optional small read for the two closed, numbered symptom tables. */
  prepareFaultTables?: (signal?: AbortSignal) => Promise<boolean>;
  prepareRetrieval?: (query: string, context: RetrievalContext, signal?: AbortSignal,
    lookup?: ReturnType<typeof publicationTurn>) => Promise<void>;
  now?: () => number;
  config?: Partial<DiagnosticRuntimeConfig>;
  onDecision?: (event: DiagnosticDecisionLog) => void | Promise<void>;
  /** Receives each built diagnosis trajectory; recording is on by default (see trajectoryRecording) but nothing is persisted unless a callback is supplied. */
  onTrajectory?: (trajectory: DiagnosticTrajectory) => void | Promise<void>;
  /** Build (and emit, when onTrajectory is set) a trajectory for each turn. Default true. Set false to disable. Does not change the diagnosis answer. */
  trajectoryRecording?: boolean;
  /** Receives the redacted outcome of each background shadow run; defaults to a one-line server log. */
  onShadowResult?: (report: ShadowLoopReport) => void;
  /** Test hook for the shadow wall-clock deadline; production uses 8 s. */
  shadowTimeoutMs?: number;
}

/** Redacted shadow outcome: tool names, timings and status only; never arguments, content or credentials. */
export interface ShadowLoopReport {
  status: AgentRunResult['status'] | 'error';
  reason: string | null;
  provider: string;
  durationMs: number;
  toolEvents: AgentToolEvent[];
}

/**
 * The read-only allowlist for the (background, never awaited) shadow loop.
 * The loop is bound by the host-supplied device scope, limited to read-only
 * tools, and may never write, execute repairs or choose a device.
 * The shadow loop keeps its old name as an alias below so its existing
 * callsite reads unchanged.
 *
 * There used to be a second, awaited copy of this loop (AGENT_LOOP=main)
 * in front of the single llm.chat() call. It was removed 2026-11-10 for
 * latency: answering needs at least two sequential LLM generations
 * (tool-call round + answer round, ~8-9 s together) but its wall-clock
 * budget was 8 s, so it hit the deadline in 5 of 6 measured production
 * turns, burned ~8 s, and the service then paid for a second full
 * generation anyway (server total ~16 s instead of ~8 s). The single-call
 * path below already serves the same answer; tool use continues only as
 * the post-answer shadow loop (AGENT_LOOP=shadow).
 */
const TOOL_LOOP_TOOLS = ['resolve_machine_scope', 'search_knowledge', 'browse_knowledge', 'knowledge_stats', 'calculator', 'get_current_time',
  'get_knowledge_entry', 'get_session_state', 'list_prior_reports', 'explore_relations', 'ask_user_for_info',
  'fault_chain', 'model_fault_index', 'maintenance_schedule', 'search_literature', 'search_research_knowledge', 'search_reference_cards'] as const;
const SHADOW_TOOLS = TOOL_LOOP_TOOLS;
const SHADOW_TIMEOUT_MS = 8_000;
const SHADOW_MAX_IN_FLIGHT = 4;

function logShadowResult(report: ShadowLoopReport) {
  const tools = report.toolEvents.map(event => `${event.tool}:${event.ok ? 'ok' : event.error_type ?? 'error'}`).join(',') || 'none';
  console.info(`[agent-shadow] provider=${report.provider} status=${report.status}${report.reason ? ` reason=${report.reason}` : ''} ms=${Math.round(report.durationMs)} tools=${tools}`);
}

/** One retrieval feeds the local decision and the generation prompt. No model classifies requests. */
function evidenceLabel(chunk: KnowledgeChunk): string {
  if (chunk.learningKind === 'terminology') return 'FAO AGROVOC术语参考（无手册页码）';
  if (chunk.entryType === '通识学习') return '通识（无手册页码）';
  if (!chunk.entryId) return '信息收集提示（非手册）';

  const title = chunk.sourceTitle ?? chunk.sourceId ?? '来源待核实';
  const documentType = chunk.sourceDocumentType ?? '';
  const type = /案例|报告|培训教程/.test(documentType) ? '资料' : '手册';
  const pdf = chunk.pages?.pdf ? `，PDF第${chunk.pages.pdf}页` : '';
  const printed = chunk.pages?.printed ? `，印刷第${chunk.pages.printed}页` : '';
  if (/视频/.test(documentType) && !pdf && !printed) {
    return `视频资料：${title}${chunk.locator ? `，${chunk.locator}` : ''}`;
  }
  return `${type}：${title}${pdf}${printed}`;
}

export function createDiagnosticService(llm: DiagnosticProvider, dependencies: DiagnosticDependencies = {}): DiagnosticService {
  const search = dependencies.retrieve ?? retrieve;
  const now = dependencies.now ?? (() => performance.now());
  const reportShadow = dependencies.onShadowResult ?? logShadowResult;
  let shadowInFlight = 0;
  let warnedNoToolProvider = false;
  /** Fire-and-forget: errors are caught and logged; the caller signal and an 8 s deadline still bound the run. */
  const startShadow = (input: { messages: ChatMessage[]; query: string; context: Record<string, unknown>; memory?: DiagnosticMemory;
    signal?: AbortSignal; allowExternal: boolean; guard: (content: string) => string | null }) => {
    const provider = llm.toolProvider?.() ?? null;
    if (!provider) {
      if (!warnedNoToolProvider) {
        warnedNoToolProvider = true;
        console.warn('[agent-shadow] AGENT_LOOP=shadow is set but no configured provider supports tool calls (Gemini does not; configure DEEPSEEK_API_KEY); shadow loop skipped.');
      }
      return;
    }
    if (shadowInFlight >= SHADOW_MAX_IN_FLIGHT) {
      console.warn(`[agent-shadow] skipped: ${SHADOW_MAX_IN_FLIGHT} shadow runs already in flight`);
      return;
    }
    shadowInFlight++;
    const started = now();
    void (async (): Promise<ShadowLoopReport> => {
      const result = await runAgent({ provider, registry: buildContextRegistry(input.memory, dependencies.literatureSearch, dependencies.cardArchive), messages: input.messages, query: input.query, context: input.context,
        allowedTools: SHADOW_TOOLS, allowExternal: input.allowExternal, timeoutMs: dependencies.shadowTimeoutMs ?? SHADOW_TIMEOUT_MS, signal: input.signal, guard: input.guard });
      return { status: result.status, reason: 'reason' in result ? result.reason : null, provider: provider.name, durationMs: now() - started, toolEvents: result.toolEvents };
    })().catch((error: unknown): ShadowLoopReport => {
      console.warn(`[agent-shadow] failed: ${error instanceof Error ? error.name : 'unknown error'}`);
      return { status: 'error', reason: 'unexpected_error', provider: provider.name, durationMs: now() - started, toolEvents: [] };
    }).then(report => {
      try { reportShadow(report); } catch { /* Reporting must never surface to the request. */ }
    }).finally(() => { shadowInFlight--; });
  };
  const styleGuidance: Record<AnswerStyle, string> = {
    balanced: '',
    conditions: '将结论的适用条件和例外紧接在结论后，区分各配置。',
    focused: '先答当前问题，然后给必要依据，不复述问题或重复结论。',
    evidence: '将手册事实与推断分开。同一出处集中标注一次，保留参数与限制。',
    steps: '先提示立即需要避免的风险，再按安全顺序列出允许的观察和记录。',
  };
  return async ({ history: original, machineType, brand, model, engineModel, faultCodes, diagnosisMode, telemetrySummary, answerStyle }, memory, signal, onDelta) => {
    const { history, english } = serviceLanguage(original);
    const style = isAnswerStyle(answerStyle) ? answerStyle : 'balanced';
    const question = history.at(-1)!.content;
    let safetyPublication: ReturnType<typeof publicationTurn>;
    const printedLookup = !memory?.plannerCheckpoint && !telemetrySummary && (!dependencies.retrieve || dependencies.manualEntries)
      ? printedManualRequest(history, { machineType, brand, model, engineModel, faultCodes }) : undefined;
    if (printedLookup && 'choices' in printedLookup) return printedLookup;
    const manual = printedLookup ?? parseManualReference(question);
    if (manual) {
      // Resolve a stable ID in the active snapshot, independently of any
      // edition or model names printed in the directory title.
      const selection = printedLookup ? { brand: '约翰迪尔', model: printedLookup.model } : { brand, model };
      const direct = await dependencies.readManual?.(manual.entryId, signal);
      signal?.throwIfAborted();
      if (direct) return manualReferenceReply(manual, direct, selection);
      const query = '查阅 ' + manual.entryId;
      await dependencies.prepareRetrieval?.(query, selection, signal,
        { kind: 'id', id: manual.entryId, keys: [], question: query, identity: '' });
      signal?.throwIfAborted();
      return manualReferenceReply(manual, (dependencies.manualEntries ?? manualEntryViews)(manual.entryId), selection);
    }
    if (!memory?.plannerCheckpoint && !telemetrySummary && !dependencies.retrieve && !dependencies.manualEntries) {
      const selected = { machineType, brand, model, engineModel, faultCodes };
      const lookup = publicationTurn(history, selected);
      if (lookup) {
        const gate = decideCoordination({ query: lookup.question, currentQuery: question, scope: selected,
          retrieved: [], clarificationNeeded: false, requestedMode: diagnosisMode, llmConfigured: false });
        if (gate.route !== 'safe') {
          await dependencies.prepareRetrieval?.(lookup.question, selected, signal, lookup);
          signal?.throwIfAborted();
          const matches = readPublication(lookup, selected);
          if (matches) return publicationReply(lookup, matches);
        } else if (history.length === 1 && brand && model && lookup.kind === 'passage' &&
            /压缩空气/.test(question) && /制动阀|刹车阀/.test(question)) {
          // Do not initiate any extra download or return ahead of safety triage.
          safetyPublication = lookup;
        }
      }
    }
    if (dependencies.cardArchive) {
      const cards = await cardLookupReply(question, dependencies.cardArchive, signal);
      if (cards) return cards;
    }
    const research = /KB-[a-z0-9-]+/i.test(question) ? undefined : researchKnowledgeReply(question);
    if (research) { signal?.throwIfAborted(); return research; }
    if (dependencies.literatureSearch) {
      const reference = await literatureChatReply(history.at(-1)!.content, dependencies.literatureSearch, signal);
      if (reference) return reference;
    }
    const started = now();
    const config = { ...diagnosticRuntimeConfig(), ...dependencies.config };
    let context = resolveDiagnosticContext(history, { machineType, brand, model },
      memory?.plannerCheckpoint ? plannerConversationHints(memory.plannerCheckpoint) : undefined);
    const currentQuery = context.currentQuery;
    const prior = memory?.plannerCheckpoint;
    const sameMachine = prior && !context.switchedMachine && (['machineType', 'brand', 'model'] as const).every(field => (prior.state.scope[field] ?? '') === (context.scope[field] ?? ''));
    const pendingReturn = prior?.topicPending && (
      /^(?:继续|恢复)(?:(?:刚才|之前|原来|原)(?:的)?)?(?:故障|诊断|问题)[。！!]*$/.test(currentQuery) ||
      /^(?:取消诊断|停止诊断|结束诊断|暂停诊断|先暂停|暂时暂停|故障已解决|问题已解决|已经修好|已修好)[。！!]*$/.test(currentQuery) ||
      prior.topicPending === 'step' && prior.state.steps.filter(step => plannerStepAliases(step.key).some(alias => currentQuery.includes(alias))).length === 1);
    // After explicit confirmation of the old episode, discard the unrelated
    // ambiguous topic from the retrieval query; still include the current text
    // so the existing Router sees every current safety restriction.
    if (pendingReturn && prior?.topicRoot) {
      context = { ...context, topicRoot: prior.topicRoot, symptomQuery: [prior.topicRoot, currentQuery].join(' '),
        query: [context.scope.brand, context.scope.model, context.scope.machineType, ...context.conditions, prior.topicRoot, currentQuery].filter(Boolean).join(' ') };
    }
    const { symptomQuery, clarificationNeeded } = context;
    // A model-specific temperature complaint already has a cooling-system
    // path with safety guidance and scoped evidence. A rising gauge alone still
    // needs a safety check even with a known model. Red-zone or steam reports always win.
    const scopedCooling = context.fieldReport?.family === 'hot' && !context.fieldReport.risingGauge &&
      !!context.scope.model && !/(?:水温|冷却液温度)(?:也|还|同时|跟着)/.test(currentQuery);
    // Do not start a combustion-engine checklist for an electric tractor.
    // Existing emergency triage (including fire, crushing, injury and brakes)
    // wins over symptom intake. A confirmed electrical or navigation hazard
    // may only raise the router's risk level, including in assisted mode.
    const proposal = electricIntake(history, context);
    const electric = proposal && (!fieldDanger(context.fieldReport) || proposal.risk &&
        (context.fieldReport?.family === 'drift' || context.fieldReport?.family === 'startUnsafe' ||
          context.fieldReport?.family === 'steering' && proposal.motionAlert &&
            !history.slice(context.vehicleStart ?? 0).some(turn => turn.role === 'user' && /方向盘|转向失|转向沉|打方向|拐不|转不动/.test(turn.content)))) &&
      (proposal.risk || !prior && !telemetrySummary && !engineModel && !faultCodes?.length) ? proposal : undefined;
    const report = pendingReturn || scopedCooling || electric ? undefined : context.fieldReport;
    const activeTopic = pendingReturn ? prior!.topicKey : identifyPlannerTopic(context.topicRoot) ?? (prior && !prior.topicPending && plannerConversationHints(prior).isFeedback(currentQuery) ? prior.topicKey : undefined);
    const sameTopic = prior && activeTopic === prior.topicKey && !/(?:换(?:个|一个)|另(?:一个|外一个|一)?|新的?)(?:故障|问题)/.test(currentQuery);
    const carry = sameMachine && sameTopic ? prior!.state.scope : undefined;
    // Apply retained scope before retrieval and every Router evaluation so the
    // Planner cannot disagree with the evidence or AI prompt about applicability.
    const scope = context.switchedMachine ? { ...context.scope } : { ...context.scope, engineModel: engineModel === undefined ? carry?.engineModel : engineModel || undefined,
      faultCodes: faultCodes === undefined ? carry?.faultCodes : faultCodes };
    const tyreField = sevenRTyreField(currentQuery, scope);
    const retrievalStart = now();
    // With no machine, code or lookup target there is no admissible model
    // evidence yet. A bounded observation question needs neither the global
    // text shards nor an external generation. The safety router still runs.
    const canReadTable = !prior && !scope.engineModel && !scope.faultCodes?.length &&
      !telemetrySummary && !clarificationNeeded;
    const directCell = canReadTable && history.length === 1 && !!cellRequest(currentQuery);
    const measurement = canReadTable && !directCell && !report && !context.switchedMachine &&
      (diagnosisMode ?? coordinationConfig().defaultMode) !== 'ai_assisted'
      ? measurementTurn(history, scope) : undefined;
    const exactCellRequest = directCell || !!measurement?.question;
    const localIntake = !prior && !tyreField && !exactCellRequest &&
      !scope.faultCodes?.length && !telemetrySummary && !clarificationNeeded &&
      (diagnosisMode ?? coordinationConfig().defaultMode) !== 'ai_assisted';
    const canIntake = localIntake && !scope.engineModel;
    // A chart question uses only confirmed user fields. Keep a new danger,
    // a changed machine and any explicit request for AI on the ordinary path.
    const canReadChart = canIntake && !report && !context.completedLookup;
    const fender = canReadChart && !context.switchedMachine ? fenderInquiry(history, scope) : undefined;
    const sri = canReadChart && !fender ? sriInquiry(history, scope) ??
      (history.length === 1 && !context.switchedMachine ? unlistedSriLookup(currentQuery, scope) : undefined) : undefined;
    const axle = canReadChart && !fender && !context.switchedMachine ? axleInquiry(history, scope) : undefined;
    // An explicitly supplied engine is an additional constraint for a full
    // wheel-chart lookup. Never use it to fill gaps in the dialogue.
    const wheel = canReadChart && !context.switchedMachine ? wheelInquiry(history, scope) : undefined;
    const chart = wheel ?? fender ?? axle ?? sri ?? (canReadChart ? rimInquiry(history, scope) : undefined) ??
      (localIntake && !report && !context.completedLookup && !context.switchedMachine && history.length === 1
        ? standaloneCluster(currentQuery, scope) : undefined);
    const chartTopic = wheel ? '整机轮胎表核对' : fender ? '前挡泥板与转向限位查表' : axle ? '轮胎查表' : sri ? '挡位车速查表' : '轮距查表';
    // A tyre marking next to the repeated model can look like a second
    // vehicle. While gathering fields, route the current observation alone.
    // The safety router always receives the original current turn as well.
    const boltQuery = canReadChart && !chart && !context.switchedMachine ? gradeFollowUp(history) : undefined;
    // A specialist chart knows which value was requested. For example,
    // “不清楚” after a tyre-size prompt is about the tyre, not the tractor.
    const measure = chart || boltQuery ? undefined : measurement;
    const clutchRisk = clutchServiceRisk(currentQuery);
    const pumpRisk = pumpServiceRisk(currentQuery);
    // Keep the existing multi-turn quantity check for an unspecified oil
    // compartment. A named front axle needs its own drive-type question.
    const oilAmount = report?.family === 'oilAmount' && !/前桥/.test(currentQuery);
    const customPart = canIntake && !oilAmount && !pumpRisk && !tyreFailure(currentQuery) && !fieldDanger(report) && !context.switchedMachine && !chart && !boltQuery
      ? (!scope.brand && !scope.model && !context.completedLookup ? smallTractorOilInquiry(history) : undefined) ??
        nonstandardPartQuestion(currentQuery, scope.model) : undefined;
    const unknownLoad = report?.family === 'lift' && report.observed.motion === '挂上农具后提不起来' &&
      hitchObservation(currentQuery, report.turns > 1) === 'unknown-load';
    const faultBook = !customPart && !unknownLoad && canIntake && !clutchRisk && !pumpRisk && !tyreFailure(currentQuery) && !fieldDanger(report) &&
      !context.switchedMachine && !chart && !boltQuery ? symptomInquiry(history, scope) : undefined;
    const engine = !customPart && !faultBook && canIntake && !clutchRisk && !pumpRisk && !fieldDanger(report) &&
      !context.switchedMachine && !chart && !boltQuery ? engineInquiry(history, scope) : undefined;
    const exhibit = canIntake && !fieldDanger(report) && !electric?.risk && !chart && !boltQuery && !clutchRisk && !pumpRisk
      ? exhibitInquiry(currentQuery) ?? drawingRequest(history, scope, electric?.reply.illustration, context.vehicleStart) : undefined;
    const dimensions = canReadChart && !chart && !boltQuery && !customPart && !context.switchedMachine &&
      !clutchRisk && !pumpRisk ? dimensionInquiry(history, scope) : undefined;
    const referencePrompt = exhibit ?? dimensions ?? measure?.reply ?? customPart;
    const sixM = canIntake && !referencePrompt && !fieldDanger(report) && !chart && !boltQuery &&
      !context.completedLookup && !pumpRisk && !clutchRisk && !!scope.model && /^6m/i.test(scope.model) &&
      !resolveScope(context.query, scope).identityConflict ? sixMInquiry(history, scope, context.vehicleStart) : undefined;
    const edition = referencePrompt ? { reply: referencePrompt } : sixM ?? faultBook ?? engine ?? (canReadChart && !chart && !boltQuery && !context.switchedMachine ?
      smallTyreInquiry(history, scope) ?? editionInquiry(history, scope) : undefined);
    // Diagnostic context may repeat the same page and slot as a topic.
    // Preserve the original standalone wording and its identity gates.
    const labelRequest = canReadChart && !context.switchedMachine && !chart && !edition && !boltQuery &&
      history.filter(turn => turn.role === 'user').length === 1 && figureLabelQuery(currentQuery, scope.model);
    const query = labelRequest ? currentQuery : measure?.question ?? boltQuery ?? edition?.query ?? (chart?.reply ? chartTopic : chart?.question ?? [context.query, report && observedTerms(report)].filter(Boolean).join(' '));
    const lookupQuestion = measure?.question ?? boltQuery ?? edition?.question ?? chart?.question ?? (context.completedLookup && !pendingReturn ? context.completedLookup : currentQuery);
    const controller = exactCellRequest ? undefined : controllerReport(lookupQuestion);
    const unidentified = canIntake && !scope.brand && !scope.model;
    // Resolve the original words before redirecting a very specific question
    // to an entry. The ID lookup must not erase a model or old session scope.
    // A reported tyre failure must keep the stop-first response even when the words match a public card.
    const target = unidentified && !fieldDanger(report) && !tyreFailure(currentQuery) && !pumpRisk && !controller && !chart && !edition && !context.switchedMachine &&
      !context.completedLookup ? smallTractorTarget(currentQuery) : undefined;
    const coldSmoke = unidentified && !context.switchedMachine && !context.completedLookup && !target &&
      !controller && !chart && !edition && !pumpRisk && !clutchRisk && coldSmokeFollowUp(currentQuery, report);
    const lookupScope = target || coldSmoke ? resolveScope(query, scope) : undefined;
    const useGuidance = !!target && (!report || report.family === 'unidentified' ||
      report.family === 'start' && ['TK-6893', 'TK-6894', 'TK-6950'].includes(target)) && lookupScope?.openArchive && !lookupScope.models.length &&
      !lookupScope.manualNumbers?.length && !requestedFaultCodes(query, []).length;
    const explainSmoke = coldSmoke && lookupScope?.openArchive && !lookupScope.models.length &&
      !lookupScope.manualNumbers?.length && !requestedFaultCodes(query, []).length;
    const locateStart = canIntake && scope.model && !context.switchedMachine && !context.completedLookup && !prior &&
      !edition && !chart && !controller && !scope.faultCodes?.length && !telemetrySummary && asksForStartPage(currentQuery, report);
    const evidenceQuery = useGuidance ? `查阅 ${target}` : explainSmoke ? `查阅 ${coldSmokeId}` :
      locateStart ? query + ' 柴油机起动 发动机启动' : query;
    const askModel = unidentified && !!controller && /^\d{6}\.\d{2}$/.test(controller.number) && !report &&
      (isBareControllerQuestion(currentQuery) || !!context.unavailableLookupTurns);
    // A bare question about an unread display or an unquoted word has no
    // lookup key yet. Ask for one usable observation before searching.
    const tyreDescription = canIntake && report?.family === 'tyreSize' && (unidentified || report.turns > 1);
    const missingReading = !controller && !context.completedLookup && (tyreDescription || unidentified &&
      (report?.family === 'unreadCode' || report?.family === 'steeringCode' || report?.family === 'smokeTerm'));
    // A model alone cannot turn “后面有点问题” into a retrievable
    // symptom. Ask about observations first, including in a saved machine.
    // Keep codes, explicit manual lookups and requests for AI on their routes.
    const locationOnly = canIntake && !controller && !context.completedLookup &&
      (report?.family === 'unclear' || report?.family === 'wheelIssue' ||
        report?.family === 'power' && report.observed.motion === '行驶速度下降' && report.turns <= 5) &&
      !/查阅|对比|手册|资料|说明书|参数|原理|步骤|排查|维修|代码|故障码|报码|[a-z0-9]/i.test(queryWithoutIdentity(currentQuery));
    // An answer like “没看见有报码” is an observation, not a fault
    // code lookup. Keep the raw turn for safety, actual IDs and new topics.
    const noCodeSeen = unidentified && !!report && report.turns > 1 && report.observed.warning === '没看到报警' &&
      /^(?:我|刚才|也|当时|还|仪表盘?|上面|都){0,5}没(?:有)?(?:看到|看见|见到|听到)?(?:什么|有)?(?:报警|报码|故障码|亮灯)(?:啊|呀|的)?[。！!]*$/
        .test(currentQuery.replace(/^补充[：:]/, '').replace(/\s/g, ''));
    // A driver may answer a speed question with two gauge readings, or ask
    // for the current summary after saying no code was shown. Never strip
    // the input to the safety router, evidence lookup or code parser.
    const fieldWords = report?.family === 'power' && report.turns > 1
      ? withoutReportedSpeedChange(query).replace(/没(?:有)?(?:看到|看见|见到)?(?:故障码|报码)(?![a-z0-9])/gi, '')
      : query;
    const summarize = unidentified && report?.purpose === 'summary' && report.turns > 1 &&
      !/查阅|对比|手册|资料|说明书|参数|原理|步骤|代码|故障码|报码|[a-z0-9]/i.test(fieldWords);
    // A named vehicle does not supply an unreported comparison. A manual
    // request is accepted here only for a closed, single-load report.
    const narrowObservation = canIntake && !controller && !context.completedLookup && !chart && !edition &&
      (unknownLoad || freshObservation(report, currentQuery) || report?.brakeCorrection || report?.noiseTableRequest ||
        report?.family === 'start' && !scope.model && !/[a-z0-9]/i.test(currentQuery) &&
          plainStartReply(queryWithoutIdentity(currentQuery), report.turns === 1) ||
        report?.family === 'start' && !report.observed.crank &&
          (report.observed.engineSound === '起动时听到一声响' || report.observed.engineSound === '打火时没有动静') &&
          !/参数|原理|查阅|手册|说明书|维修|原因|代码|[a-z0-9]/i.test(queryWithoutIdentity(currentQuery)) ||
        report?.family === 'lift' && report.observed.motion === '升起后自行下沉' &&
          !observationField(report, currentQuery) &&
          !/手册|说明书|查阅|原因|根据|资料|检查|维修|故障表|[a-z0-9]/i.test(queryWithoutIdentity(currentQuery)) ||
        report?.family === 'unclear' && report.observed.motion === '车起不来' ||
        report?.family === 'power' && !clutchRisk && !pumpRisk && driveObservation(report, queryWithoutIdentity(currentQuery)) ||
        report?.family === 'lift' && (report.observed.motion === '空载可以提升' ||
        report.observed.motion === '悬挂动作慢' ||
        report.observed.when === '冷车能提升，热车时抬不动' && !/查阅|手册|说明书|参数|代码|故障码|[a-z0-9]/i.test(queryWithoutIdentity(currentQuery))) || !context.switchedMachine && !!scope.model && observationFollowUp(report,
        history.filter(turn => turn.role === 'user').map(turn => turn.content)) ||
        report?.family === 'start' && report.observed.crank === '起动机未转' && report.observed.gauge === '灯也不亮' ||
        report?.family === 'power' && report.observed.when === '带农具时没劲，卸下后能走' && report.turns > 1 ||
        report?.family === 'power' && report.turns > 1 && spokenNameplate(currentQuery) !== currentQuery ||
      !/手册|说明书|查阅|参数|原理|代码|故障码|[a-z0-9]/i.test(queryWithoutIdentity(currentQuery)) &&
        (report?.family === 'rear' && report.turns > 1 ||
          report?.family === 'vibration' && (report.observed.when?.includes('怠速') ||
            report.observed.when === '起步时抖动' && !symptomRequest(currentQuery, scope)?.fold) ||
          report?.family === 'unidentified' && !!report.observed.assembly && context.switchedMachine ||
          report?.family === 'power' && /丢转速|转速.{0,5}掉.{0,5}说错/.test(currentQuery) && report.observed.speed === '转速下降'));
    const askFirst = !useGuidance && !explainSmoke && (narrowObservation || !!chart?.reply || !!edition?.reply || askModel || (locationOnly || missingReading || noCodeSeen || summarize || unidentified && !!report &&
      !/查阅|对比|手册|资料|说明书|参数|原因|原理|步骤|排查|维修|故障码|报码|[a-z0-9]/i.test(fieldWords)) &&
      !requestedFaultCodes(currentQuery, []).length);
    // A bare size question contains no tyre, manual or axle selector. Ask
    // for the wheel first, without fetching every shard for the whole family.
    // Keep any extra words (including symptoms) on the normal safety path.
    const plainSize = tyreField === 'outerSize' && history.length === 1 &&
      /^(?:请问)?(?:我这台|我这辆|这台|我的|咱这台)?(?:约翰迪尔|迪尔|JD)?(?:7(?:210|230|250|270|290|310)?R)?(?:拖拉机)?的?(?:前轮|后轮)?外侧的?(?:轮胎|车胎|双胎|胎)的?(?:(?:规格|尺寸|型号)(?:是?多少|是?什么)?|多大)[?。!]*$/i
        .test(currentQuery.normalize('NFKC').replace(/\s/g, ''));
    const missingTyreModel = (plainSize || context.switchedMachine && tyreField === 'outerSize' && !scope.model) &&
      !fieldDanger(report) && !prior && !telemetrySummary && (diagnosisMode ?? coordinationConfig().defaultMode) !== 'ai_assisted';
    // A user asking for local-only retrieval with a known model still
    // gets a scoped lookup, even if the useful next step is a question.
    const requestedModelSearch = locationOnly && !!scope.model && !fieldDanger(report) &&
      (diagnosisMode ?? coordinationConfig().defaultMode) === 'knowledge_only';
    // A driver who cannot stop the vehicle must not wait for a manual
    // lookup. Require a recognized safety report and a current loss of
    // braking, not a chart topic or an assistant's earlier warning.
    const brakeEmergency = report?.family === 'brakes' && report.observed.parked !== '已停稳' &&
      (lostStop.test(currentQuery) || /刹不住|停不住车|(?:现在|正在|突然|一下子|完全|彻底).{0,6}(?:没(?:有)?刹车|(?:刹车|制动)(?:失灵|失效))/.test(currentQuery));
    // Keep the router, planner and session ownership checks in all cases.
    // A live wheel hazard can accompany a fully specified chart lookup.
    // Give the stop instruction before any table download. Denied or
    // hypothetical signs do not produce a wheelIssue observation.
    const wheelEmergency = report?.family === 'wheelIssue' && report.observed.parked !== '已停稳' &&
      /轮距/.test(currentQuery) && fieldDanger(report);
    // A live smoke/fire report has an immediate evacuation path, even
    // inside a publication query. Do not fetch shards or wait for ranking.
    // A live red gauge or an oil-can warning has an immediate stop
    // response. Do not delay that first instruction behind a cold index.
    const warningNow = !scope.faultCodes?.length && !controller && !chart && !edition &&
      report?.observed.parked !== '已停稳' &&
      (report?.family === 'redWarning' && /升温|温度/.test(currentQuery) ||
        report?.family === 'oilLight' && history.at(-3)?.role === 'user' && /油壶|机油灯/.test(currentQuery)) &&
      !/手册|说明书|怎么换|怎么修|[A-Za-z0-9]/.test(currentQuery);
    const mechanicalStop = (report?.family === 'steering' && (report.observed.motion === '转向费力' ||
      report.observed.motion === '转向沉重' || /拐不动|拐不过去|转不过弯|没法拐弯/.test(currentQuery)) ||
      report?.family === 'rotation' && /转的东西(?:突然)?停了/.test(currentQuery) ||
      report?.family === 'stall' && (report.observed.assembly || report.observed.when === '犁作业时熄火' ||
        /带负荷.{0,6}熄火/.test(currentQuery))) &&
      report.observed.parked !== '已停稳' && !/手册|资料|[A-Za-z0-9]/.test(currentQuery);
    // An unsafe start request calls for a warning even if phrased as a manual lookup.
    const immediateRisk = locatedLeak(report) || report?.family === 'slope' || report?.family === 'shock' || report?.family === 'parkingLever' || report?.family === 'startUnsafe' || report?.family === 'brakeNoise' || !!report?.precaution || report?.family === 'suspended' && !!report.observed.other ||
      report?.family === 'heat' && !/查阅|手册|说明书|参数/.test(currentQuery) ||
      report?.family === 'oilLight' && /滴油|油滴|滴着油/.test(currentQuery);
    const rescue = immediateRisk || report?.family === 'starterRunOn' || warningNow || mechanicalStop || wheelEmergency || report?.family === 'fireRisk' || report?.family === 'crush' || report?.family === 'entrapment' || report?.family === 'injury' || report?.family === 'casualty' || report?.family === 'acid' || brakeEmergency;
    // A bare vehicle switch contains no symptom or identity worth searching.
    // Restrict this to the current turn. A new hazard still enters the router.
    const newNameplate = canIntake && context.vehicleStart === history.length - 1 &&
      !!scope.model && !context.symptomQuery && !report && !electric && !context.completedLookup &&
      !resolveScope(context.query, scope).identityConflict;
    const newVehicle = newNameplate || unidentified && context.switchedMachine &&
      /^(?:那|现在|再问|我问)?(?:另(?:外)?一?[台辆个]|换一?[台辆个]|换车|现在换成)(?:车|拖拉机|机器|设备)?(?:了|呢|啊|呀|呢怎么办)?$/.test(currentQuery.replace(/[\s，,。？?!！]/g, ''));
    // Never infer an ordinal from the most popular item for a machine.
    const position = listPosition(currentQuery);
    const priorList = position && !context.switchedMachine && !context.completedLookup &&
      history.at(-3)?.role === 'user' && history.at(-2)?.role === 'assistant'
      ? symptomRequest(history.at(-3)!.content, scope) : undefined;
    // An interval varies by model, part and duty cycle. A driver asking
    // about routine servicing has not reported a fault. No arbitrary row
    // from a different book can supply the missing selector.
    const missingSchedule = canIntake && !report && !scope.faultCodes?.length && !controller &&
      !context.switchedMachine && !context.completedLookup && !telemetrySummary && !edition && !chart && !boltQuery &&
      (asksServiceInterval(currentQuery) || !!scope.model && !queryWithoutIdentity(currentQuery).trim() &&
        history.at(-3)?.role === 'user' && asksServiceInterval(history.at(-3)!.content));
    const intervalPrompt = canIntake && !missingSchedule && !scope.faultCodes?.length && !report && !controller &&
      !context.switchedMachine && !context.completedLookup && !telemetrySummary && !edition && !chart && !boltQuery &&
      !/手册|说明书|[A-Za-z]{2,}[-_]\d{3,}|国[三四]|改装|[Kk][Bb]-/.test(currentQuery)
      ? serviceIntervalPrompt(queryWithoutIdentity(currentQuery),
        history.slice(-5, -1).filter(turn => turn.role === 'user').map(turn => turn.content), scope.model) : undefined;
    const missingList = !!position && history.length === 1 && !memory?.session.progress;
    const instantElectric = !!electric && (electric.risk || !electric.lookup &&
      (diagnosisMode ?? coordinationConfig().defaultMode) !== 'ai_assisted');
    const skipRetrieval = instantElectric || !!exhibit || !!dimensions || !!measure?.reply || newVehicle || missingList || missingSchedule || clutchRisk || rescue || !!pumpRisk || clarificationNeeded || (askFirst && !requestedModelSearch) || missingTyreModel || !!context.unavailableLookupTurns && !!controller;
    // Expand only a complete request for an indexed symptom table. The
    // additional matching rows never enlarge the external prompt or a search
    // that cannot be resolved as one complete, verified symptom group.
    // A short nameplate reply can finish the immediately preceding report.
    // Never take a symptom from assistant suggestions, a different vehicle,
    // an unrelated topic or an identity correction.
    const plate = spokenNameplate(currentQuery);
    const previous = history.at(-3);
    const liftReport = !context.switchedMachine && !edition && !context.completedLookup &&
      report?.family === 'lift' && report.observed.load && plate !== currentQuery &&
      plate === '约翰迪尔 ' + scope.model?.toUpperCase() && history.at(-2)?.role === 'assistant' &&
      previous?.role === 'user' ? previous.content : undefined;
    // Only combine consecutive user observations of this machine. The
    // assistant's suggestions are never a source for load, scope or cause.
    const sameVehicle = !context.switchedMachine && !edition && !context.completedLookup &&
      previous?.role === 'user' && history.at(-2)?.role === 'assistant';
    const secondLoad = sameVehicle && report?.family === 'lift' && report.turns > 1 &&
      report.observed.implement !== '前装载机' ? loadComparison(previous.content, currentQuery) : undefined;
    // “说明书怎么说” may immediately follow a correction. Only the
    // driver's two complete, adjacent reports can supply the missing topic.
    const earlier = history.at(-5);
    const follow = sameVehicle && !report && asksForSameTable(currentQuery) &&
      history.at(-4)?.role === 'assistant' && earlier?.role === 'user';
    const comparison = secondLoad ?? (follow ? loadComparison(earlier.content, previous.content) : undefined);
    const direction = follow && (slowLinkage(earlier.content) || slowerHitchDirection(earlier.content))
      ? slowerHitchDirection(previous.content, true) : undefined;
    const loadText = comparison === 'loaded' ? '空着能升挂上农具就提不起来' :
      comparison === 'both' ? '带不带农具都不升' :
      direction === 'lower' ? '悬挂架下降缓慢' : direction === 'raise' ? '悬挂架不升或升得慢' : undefined;
    const stopped = canIntake && !skipRetrieval && !context.switchedMachine && !context.completedLookup &&
      !edition && !chart && !engine?.question && !controller && !boltQuery && !askFirst && !position && !dependencies.retrieve
      ? parkedSubject(report, scope.brand, history.filter(turn => turn.role === 'user').map(turn => turn.content)) : undefined;
    const comparisonQuestion = stopped && '手册里' + stopped + '有哪些可能原因？';
    const request = !skipRetrieval && canIntake && (!edition || !!faultBook?.question) && !chart && !controller &&
      (!fieldDanger(report) || comparisonQuestion) && !boltQuery && !askFirst
      ? priorList ?? symptomRequest(context.switchedMachine ? currentQuery : comparisonQuestion ?? loadText ?? liftReport ?? lookupQuestion, scope,
        !context.switchedMachine && report?.family === 'lift' && report.turns > 1) : undefined;
    // The operator can pause between "空着能抬" and "挂上农具就不行".
    // Keep the full original report for the router and applicability checks.
    // The normalized subject belongs to a fault table even if the user's
    // last words are “看看手册怎么说”. Preserve their original clauses.
    // The assembled query starts with machine and condition fields. Keep
    // them intact when making the operator's literal reference explicit.
    const recordId = spokenEntryId(currentQuery);
    const printed = canIntake && !skipRetrieval && !dependencies.retrieve && !request && !recordId &&
      !engine?.question && !edition && !chart && !controller && !askFirst && !boltQuery && (!fieldDanger(report) || comparisonQuestion)
      ? causeRequest(comparisonQuestion ?? currentQuery, scope) : undefined;
    const searchQuery = electric?.lookup ? evidenceQuery + (electric.lookup === 'profile' ? ' 机型及资料状态' : ' 无人作业与维修资料缺口') :
      comparisonQuestion && (request || printed) ? evidenceQuery + ' ' + comparisonQuestion :
      request?.fold || request && follow && loadText ? evidenceQuery + ' 故障表 ' + request.subject :
      recordId ? evidenceQuery + ' 查阅 ' + recordId : evidenceQuery;
    const focusedField = report && scope.model && canIntake && !request && !edition && !chart &&
      !controller && !boltQuery && !context.switchedMachine && !askFirst && !skipRetrieval
      ? observationField(report, currentQuery) : undefined;
    // A denied identity is an explicit exception: do not query or cite the old machine.
    // Do not cite a weak keyword match to an unrelated public card.
    // The catalogue still supports exploratory and explicit ID search.
    const limit = engine?.question ? Math.max(config.topK, TROUBLE_LIMIT) : request ? Math.max(config.topK, SYMPTOM_LIMIT) : config.topK;
    // The reader already knows how to validate a single printed field
    // against the selected book. Use the same predicate before the result
    // limit so a new subheading cannot displace the original data row.
    const field = edition?.question && !skipRetrieval && !useGuidance
      ? editionField(lookupQuestion, resolveScope(query, scope)) : undefined;
    // A closed colloquial request can contain many unrelated manual
    // keywords. Reserve space for all verified rows of the requested
    // subject before taking top-k. The whole set must still pass below.
    const prefer = sixM?.question ? (row: KnowledgeChunk) => row.entryId === sixM.entryId :
      field ? (row: KnowledgeChunk) => !!field(row) :
      request?.fold ? (row: KnowledgeChunk) => !!matchesSymptom(request, row) : locateStart ? isStartPage : focusedField;
    // Only a complete, independently verified set may answer without
    // semantic recall. A vector-only hit is never admissible in that set.
    // In particular, do not reuse a partial browser read in open retrieval.
    let reads = 0;
    const lookup = (exact = false) => {
      reads++;
      if (printed && exact) return search(searchQuery, Math.max(limit, SYMPTOM_LIMIT), scope,
        { preferManualField: row => !!matchesCause(printed, row), vectorRecall: false });
      return search(searchQuery, limit, scope, exact ? { preferManualField: prefer, vectorRecall: false } :
        prefer ? { preferManualField: prefer } : undefined);
    };
    // A verified single-field lookup is independent of the active search
    // snapshot. Never let a previous browser search supply its code checks.
    const serviceRow = canIntake && !skipRetrieval && !request && !printed && !recordId && !controller &&
      !dependencies.retrieve && !dependencies.manualEntries && (sixM?.question || electric?.lookup) &&
      !requestedFaultCodes(query, []).length && !requestedFaultCodes(currentQuery, []).length &&
      (!dependencies.prepareRetrieval || dependencies.readManual)
      ? await serviceReference(sixM?.question ? sixM : undefined, electric, query, scope,
        dependencies.readManual ?? (async id => manualEntryViews(id)), signal) : undefined;
    let tableHits: KnowledgeChunk[] | undefined;
    let printedSection: ReturnType<typeof printedGroup>;
    if ((request || printed) && !engine?.question && !dependencies.retrieve &&
        !scope.engineModel && !scope.faultCodes?.length && !requestedFaultCodes(query, []).length &&
        (!dependencies.prepareRetrieval || await dependencies.prepareFaultTables?.(signal))) {
      signal?.throwIfAborted();
      const keywords = lookup(true);
      const resolved = resolveScope(query, scope);
      if (printed) printedSection = printedGroup(printed, keywords, resolved, printedCauseRows());
      if (printedSection || request && symptomGroup(request, keywords, resolved)?.items.length) tableHits = keywords;
    }
    if (dependencies.prepareRetrieval && !skipRetrieval && !tableHits && !serviceRow) {
      await dependencies.prepareRetrieval(searchQuery, scope, signal);
      signal?.throwIfAborted();
    }
    const found = skipRetrieval ? [] : serviceRow ? [serviceRow] : (tableHits ?? lookup()).filter(row =>
      !row.guidance || (useGuidance && row.entryId === target) || /(?:^|[^\w-])TK-\d{4}(?![\w-])/i.test(currentQuery) &&
        !!row.entryId && currentQuery.toUpperCase().includes(row.entryId));
    const engineSet = engine?.question && !controller && !skipRetrieval
      ? engineGroup(lookupQuestion, found, resolveScope(query, scope)) : undefined;
    const group = request ? symptomGroup(request, found, resolveScope(query, scope)) : undefined;
    const set = engineSet ?? printedSection ?? (group && priorList ? selectShownItem(group, history.at(-2)!.content, position) : group);
    // A top hit from a partial or conflicting set cannot represent a whole table or its nth item.
    const incomplete = engine?.question && !engineSet || request && !set && (!!priorList || !!request.ordinal || found.some(c => matchesSymptom(request, c)));
    const checkStart = report?.family === 'start' && !request && !printed && !controller && !recordId && !edition &&
      !scope.faultCodes?.length && !/手册|说明书|查阅|故障表|电瓶|蓄电池|参数|原理|故障码|报码/.test(query);
    const retrieved = incomplete ? [] : set ? set.items.map(item => item.chunk) : found.filter(c =>
      (!isEngineRow(c) || /KB-JD-OM[A-Z]+\d+-/i.test(currentQuery)) && (!checkStart || compatibleStart(report, c))).slice(0, config.topK);
    const { ambiguity: faultCodeAmbiguity, clarification: faultCodeClarification } = dependencies.retrieve || skipRetrieval || exactCellRequest || serviceRow
      ? { ambiguity: [], clarification: undefined } : getFaultCodeDiagnostics(query, scope);
    const retrievalMs = now() - retrievalStart;
    const decisionStart = now();
    const routerInput = { query, currentQuery: lookupQuestion, scope, retrieved, clarificationNeeded, faultCodeClarification, reportedDanger: fieldDanger(report) || !!electric?.risk,
      requestedMode: diagnosisMode, llmConfigured: llm.hasAnyConfigured(), llmConfigValid: llm.getStatus?.().configValid,
      manualAvailable: dependencies.retrieve || skipRetrieval ? undefined : serviceRow ? !!sixM : hasApplicableManual(query, scope) };
    let coordination = decideCoordination(routerInput);
    if (report && canIntake && !request && !edition && !chart && !controller && !boltQuery && !context.switchedMachine) {
      coordination = rankOperatorEvidence(routerInput, coordination, report);
    }
    const plannerScope = { ...scope, conditions: context.conditions };
    // A new informal intake has not issued a formal checklist step. Preserve
    // existing checkpoints and all stop, safety and clarification decisions.
    const askReading = askFirst && missingReading && coordination.reason === 'identity_required';
    const lifting = report?.family === 'lift' && report.observed.motion === '提升过程中抖动';
    const intake = rescue ? report : report && (report.family !== 'tyreSize' || tyreDescription) && !tyreField && !scope.faultCodes?.length && !faultCodeAmbiguity.length && !faultCodeClarification &&
      (fieldDanger(report) || askReading || !clarificationNeeded && coordination.route !== 'clarify' && coordination.route !== 'safe' && (lifting || !coordination.directEligibleIds?.length)) ? report : undefined;
    const planner = memory?.plannerSessionSeed && !chart && !edition && (!(intake || electric) || prior) ? planDiagnosticTurn({ sessionId: memory.session.id, sessionSeed: memory.plannerSessionSeed, deviceId: memory.session.deviceId,
      revision: memory.session.revision, topicRoot: context.topicRoot, currentQuery, scope: plannerScope,
      checkpoint: memory.plannerCheckpoint, engineSpecified: engineModel !== undefined, faultCodesSpecified: faultCodes !== undefined, routing: coordination,
      context: { routerInput: { ...routerInput, scope: plannerScope }, routerConfig: coordinationConfig() } }) : undefined;
    if (planner?.restriction && (coordination.route !== 'safe' || planner.restriction.route === 'safe')) coordination = planner.restriction;
    const plannerState = planner?.commit.checkpoint?.state;
    const stopReason = plannerState?.status === 'cancelled' ? 'planner_cancelled' as const
      : plannerState?.status === 'resolved_reported' ? 'planner_resolved' as const
      : plannerState?.status === 'escalated' ? 'planner_escalated' as const
      : plannerState?.status === 'exhausted' ? 'planner_exhausted' as const
      : plannerState?.status === 'paused' && plannerState.stopReason === 'user_paused' ? 'planner_paused' as const
      : planner?.commit.checkpoint?.topicPending ? 'planner_clarify' as const
      : plannerState?.status === 'paused' && plannerState.stopReason === 'no_progress' ? 'planner_paused' as const : undefined;
    // A user stop never causes a new provider call. Existing high-risk responses
    // retain priority so that safety guidance is not hidden.
    if (stopReason && coordination.route !== 'safe') coordination = { ...coordination, route: 'local', reason: stopReason, aiRequired: false };
    const guided = intake && (fieldDanger(intake) || !stopReason && !planner?.questions?.length &&
      (askReading || coordination.route === 'local' || coordination.route === 'ai')) ? fieldReply(intake) : undefined;
    if ((rescue || askFirst || instantElectric) && skipRetrieval) delete coordination.retrievalOutcome;
    const needsCodeDetail = !!controller && !stopReason && !faultCodeAmbiguity.length && !faultCodeClarification &&
      !clarificationNeeded && !retrieved.some(chunk => chunk.singleFaultRow);
    const codeDetail = needsCodeDetail && !skipRetrieval && !dependencies.retrieve
      ? nextControllerQuestion(controller, query, scope) : undefined;
    const readingMiss = canIntake && !stopReason && !skipRetrieval && !serviceRow && !dependencies.retrieve &&
      !faultCodeAmbiguity.length && !faultCodeClarification && !retrieved.some(chunk => chunk.faultCodes?.length) &&
      !planner?.questions?.length ? unmatchedControllerReading(lookupQuestion, scope) : undefined;
    const missingCodeScope = !!readingMiss || needsCodeDetail &&
      (askModel || !!context.completedLookup || isBareControllerQuestion(currentQuery) ||
        !!scope.model && isBareControllerQuestion(queryWithoutIdentity(currentQuery)) || !!codeDetail);
    const canClarify = coordination.route === 'local' || coordination.route === 'ai' && coordination.effectiveMode === 'auto';
    const section = set && !stopReason && !planner?.questions?.length && !faultCodeAmbiguity.length &&
      !faultCodeClarification && (!stopped || coordination.route === 'safe' && set.title === stopped) &&
      admissibleGroup(set, coordination) ? set : undefined;
    if (section && coordination.route === 'ai' && canClarify) {
      coordination = { ...coordination, route: 'local', reason: section.items.length ? 'direct_reference' : 'planner_clarify', aiRequired: false };
    }
    const wheelMiss = !!wheel?.question && !stopReason && !planner?.questions?.length &&
      !retrieved.some(row => isWheelTable(row) && row.applicability === 'matched' &&
        referenceVerification(row.status) === 'verified' && hasIndexedReference(row));
    const chartMiss = !wheel && !!chart?.question && !retrieved.some(row => row.applicability === 'matched' &&
      (fender ? row.entryId?.includes('-RIM-FND-') : axle ? isAxleEntry(row) : row.entryId?.includes(sri ? '-SRI-' : '-RIM-')) && referenceVerification(row.status) === 'verified' && hasIndexedReference(row));
    const labelMiss = labelRequest && !stopReason && !planner?.questions?.length &&
      !retrieved.some(row => isFigureLabel(row) && row.applicability === 'matched' &&
        referenceVerification(row.status) === 'verified' && hasIndexedReference(row));
    if (canClarify && (newVehicle || missingList || missingSchedule || incomplete || labelMiss || wheelMiss || chartMiss || chart?.reply || edition?.reply || missingCodeScope || guided && !fieldDanger(intake) && askFirst)) {
      coordination = { ...coordination, route: 'local', reason: 'planner_clarify', aiRequired: false };
    }
    const boltClarification = canIntake && canClarify && !chart && !controller && !stopReason && !fieldDanger(report) &&
      !planner?.questions?.length && !coordination.directEligibleIds?.length && !faultCodeAmbiguity.length &&
      !faultCodeClarification && !coordination.candidates?.some(row => row.modelMatch === 'exact' && !row.excluded &&
        row.sourceIndexed && row.relevance.level === 'high') ? missingFastener(lookupQuestion) : undefined;
    const missingMeasurement = canClarify && !edition && !chart && !controller && !stopReason && !planner?.questions?.length &&
      !coordination.directEligibleIds?.length && !faultCodeAmbiguity.length && !faultCodeClarification &&
      !coordination.candidates?.some(row => row.modelMatch === 'exact' && !row.excluded && row.sourceIndexed &&
        row.relevance.level === 'high') ? measure?.missing : undefined;
    if (boltClarification || missingMeasurement) coordination = { ...coordination, route: 'local', reason: 'planner_clarify', aiRequired: false };
    const decisionMs = now() - decisionStart;
    const excluded = new Set(coordination.excludedKnowledgeIds ?? []);
    const admissible = retrieved.filter(chunk => referenceVerification(chunk.status) !== 'failed' &&
      (!chunk.entryId || !excluded.has(chunk.entryId)));
    const sixMPoint = sixM && !sixM.reply && !stopReason && !planner?.questions?.length && !section &&
      !faultCodeClarification && !faultCodeAmbiguity.length &&
      (canClarify || coordination.reason === 'high_risk_restricted' && sixM.key === 'slow') &&
      !coordination.directEligibleIds?.some(id => id !== sixM.entryId) ? sixMReadout(sixM, admissible, scope, english) : undefined;
    if (sixMPoint && coordination.route === 'ai') {
      coordination = { ...coordination, route: 'local', reason: 'local_requested', aiRequired: false };
    }
    const useElectric = electric && (electric.risk || !stopReason && !planner?.questions?.length &&
      !faultCodeClarification && !faultCodeAmbiguity.length && !section && !edition && !chart &&
      !coordination.directEligibleIds?.length && canClarify) ? electric : undefined;
    const electricSource = useElectric && electricReference(useElectric, admissible);
    const electricReply = electricSource?.reply ?? useElectric?.reply;
    if (electricReply && coordination.route === 'ai') {
      coordination = { ...coordination, route: 'local', reason: electricSource ? 'public_guidance' : 'planner_clarify', aiRequired: false };
    }
    const publicCard = useGuidance && !telemetrySummary && !stopReason &&
      (coordination.route !== 'safe' || coordination.reason === 'high_risk_insufficient_evidence') && !planner?.questions?.length && !faultCodeClarification &&
      !faultCodeAmbiguity.length && admissible.length === 1 && admissible[0].entryId === target && coordination.route !== 'clarify'
      ? guidanceReply(admissible[0]) : undefined;
    const displayLookup = history.length === 1 && !scope.engineModel && !scope.faultCodes?.length &&
      admissible.length === 1 && admissible[0].controllerRow && admissible[0].entryId?.includes('-OMV-DC-');
    const point = !prior && !chart && (!controller || displayLookup) && !telemetrySummary && !stopReason && !faultCodeAmbiguity.length &&
      !faultCodeClarification && !clarificationNeeded && !fieldDanger(report) && !askFirst && !planner?.questions?.length &&
      (displayLookup || edition?.question || exactCellRequest && admissible.some(isIndexedCell) || admissible.some(row => row.text.includes('- 检索主题：'))) && coordination.effectiveMode !== 'ai_assisted' &&
      (coordination.route === 'local' || coordination.route === 'safe' && coordination.reason !== 'unknown_operation_risk')
      ? manualPoint(lookupQuestion, admissible, resolveScope(query, scope)) : undefined;
    const selectedPoint = point && (point.bookOnly ? !coordination.directEligibleIds?.length &&
      coordination.candidates?.some(row => row.entryId === point.chunk.entryId && row.modelMatch === 'unknown' && row.relevance.level === 'high') :
      coordination.directEligibleIds?.length === 1 && coordination.directEligibleIds[0] === point.chunk.entryId) ? point : undefined;
    // A single reviewed public card answers its precise generic question.
    // Do not label it direct manual evidence, promote eligibility or pass
    // it to a provider. Clarifications and safety decisions retain priority.
    if (publicCard && coordination.effectiveMode === 'auto' &&
        (coordination.route === 'local' || coordination.route === 'ai')) {
      coordination = { ...coordination, route: 'local', reason: 'public_guidance', aiRequired: false };
    }
    let displayed = admissible;
    let focusedObservation: ReturnType<typeof observationDetail>;
    let tableReply: DiagnosticReply | undefined;
    const trace: DiagnosisTrace = { retrievalCount: reads, aiAttempts: 0, aiSuccesses: 0, aiProvider: null,
      scoreMethod: 'keyword-weighted-overlap', contextChars: 0, sentKnowledgeIds: [],
      timings: { retrievalMs, decisionMs, externalAiMs: 0, totalMs: 0 },
      mainLoop: { enabled: false, ran: false, status: null, reason: null, toolSteps: 0, toolEvents: [] } };
    const metadata = () => ({ knowledgeChunks: displayed.length, knowledgeSources: displayed.map(chunk => ({
      entryId: chunk.entryId, sourceId: chunk.sourceId, source: chunk.source, heading: chunk.heading,
      entryType: chunk.entryType, diagnosticEvidence: chunk.diagnosticEvidence,
      ...(chunk.generalEvidence ? { generalEvidence: true as const } : {}),
      evidenceKind: chunk.entryType === '通识学习' ? 'general-knowledge' as const : chunk.entryId ? 'archive' as const : 'prompt' as const,
      evidenceLabel: evidenceLabel(chunk),
      ...(chunk.guidance ? { guidance: { ...chunk.guidance } } : {}),
      locator: chunk.locator, version: chunk.version, applicability: chunk.applicability, status: chunk.status,
      ...(chunk.retrieval ? { retrieval: { ...chunk.retrieval, basis: [...chunk.retrieval.basis] } } : {}),
      referenceVerification: referenceVerification(chunk.status), sourceIndexed: hasIndexedReference(chunk),
      ...(chunk.sourceTitle ? { sourceTitle: chunk.sourceTitle } : {}),
      ...(chunk.scopeBoundary ? { scopeBoundary: chunk.scopeBoundary } : {}),
      ...(chunk.models ? { models: [...chunk.models] } : chunk.model ? { models: [chunk.model] } : {}),
      ...(chunk.engineModel ? { engineModel: chunk.engineModel } : {}),
      ...(chunk.faultCodes ? { faultCodes: [...chunk.faultCodes] } : {}),
      ...(chunk.pages ? { pages: { ...chunk.pages } } : {}),
      ...(chunk.roles ? { roles: [...chunk.roles], roleBasis: chunk.roleBasis } : {}),
      ...(chunk.riskLevel ? { riskLevel: chunk.riskLevel } : {}),
    })), roleFlow: buildRoleFlow(displayed) });
    const finish = async (payload: DiagnosticResult): Promise<DiagnosticResult> => {
      if (planner) {
        const aiAlreadyAsked = Boolean(payload.diagnosticReply?.aiSupplement && /[？?]|请.{0,12}(?:补充|确认)/.test(payload.diagnosticReply.aiSupplement));
        // Never record a proposal as issued when an existing AI question prevents
        // us displaying it. The next turn can then propose it normally.
        payload[PLANNER_COMMIT] = aiAlreadyAsked && planner.withoutProposal
          ? { ...planner.commit, checkpoint: planner.withoutProposal } : planner.commit;
        // The existing Router owns high-risk and identity clarification replies.
        if (planner.questions && payload.diagnosticReply && !faultCodeAmbiguity.length && coordination.route !== 'safe' && coordination.route !== 'clarify') {
          payload.diagnosticReply.questions = aiAlreadyAsked ? [] : planner.questions;
        }
      }
      if (payload.diagnosticReply) {
        const checked = chooseCompleteAnswer(payload.diagnosticReply);
        // The local loading ID changes when the same turn is restored from
        // memory. Bind the vote to its session revision without exposing IDs.
        payload.diagnosticReply = { ...checked, ...(style === 'balanced' ? {} : { answerStyle: style }),
          ...(memory ? { feedbackKey: 'turn_' + sha256Hex(JSON.stringify([
            'answer-feedback-v1', memory.session.id, memory.session.revision,
          ])).slice(0, 32) } : {}) };
        payload.choices[0].message.content = renderDiagnosticReply(payload.diagnosticReply);
        if (payload.provider === 'knowledge-base') payload.localSummary = payload.choices[0].message.content;
      }
      trace.timings.totalMs = now() - started;
      payload.diagnosisTrace = trace;
      const usedIds = new Set([...(payload.diagnosticReply?.background ?? []), ...(payload.diagnosticReply?.causes ?? []), ...(payload.diagnosticReply?.suggestions ?? [])]
        .flatMap(item => item.evidenceIds));
      // A compact citation points to the whole checked section. Count only
      // the rows actually printed, with their original per-item locators.
      if (tableReply && section && payload.provider === 'knowledge-base' &&
          payload.diagnosticReply?.sourceNote === tableReply.sourceNote &&
          payload.diagnosticReply.understanding === tableReply.understanding) {
        for (const item of section.items) if (tableReply.understanding.includes(item.value)) usedIds.add(item.chunk.entryId!);
      }
      // A value in the lead paragraph has no cause or suggestion slot. Only
      // count its checked, explicit citation, never every retrieved source.
      for (const row of displayed) {
        if (!row.entryId || !row.locator || !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified') continue;
        const note = payload.diagnosticReply?.sourceNote.split('\n仿真演示数据')[0];
        if (note?.endsWith(' ' + row.entryId) && note.includes(row.locator)) usedIds.add(row.entryId);
      }
      // Only a fully cited local readout gets the compact scope. Preserve
      // the original source boundary in the evidence panel and in history.
      if (displayed.length === 1 && payload.provider === 'knowledge-base' && payload.knowledgeSources.length === 1) {
        const row = displayed[0];
        if (isFigureLabel(row) && row.applicability === 'matched' && row.entryId && usedIds.has(row.entryId)) {
          const boundary = /^- 适用范围：([^\r\n]+)$/m.exec(row.text)?.[1];
          if (boundary && row.scopeBoundary?.split('\n').includes(boundary)) payload.knowledgeSources[0].answerScope = boundary;
        }
        const axle = axleReference(row, scope.model);
        const fenderRow = row.entryId?.includes('-RIM-FND-') ? rimTreadReference(row, scope.model) : undefined;
        // Only these exact citations may abbreviate supporting pages. The
        // evidence panel and saved sources still carry the full locator.
        if ((axle || fenderRow) && row.entryId && row.applicability === 'matched' && hasIndexedReference(row) &&
            referenceVerification(row.status) === 'verified' && payload.diagnosticReply?.sourceNote === (axle ?? fenderRow)?.citation) {
          usedIds.add(row.entryId);
        }
        const reference = rimTreadReference(row, scope.model) ?? sriSpeedReference(row, scope.model) ?? axle;
        if (reference && row.applicability === 'matched' && row.entryId && usedIds.has(row.entryId) &&
            payload.diagnosticReply?.sourceNote === reference.citation) {
          payload.knowledgeSources[0].answerScope = reference.conditions;
        }
      }
      // A general answer can quote only the selected, validated guidance.
      // Keep its non-manual status even when the entire lead is grounded.
      if (publicCard && displayed.length === 1 && displayed[0].entryId && displayed[0].guidance &&
          payload.provider === 'knowledge-base' && payload.diagnosticReply?.supportLevel === 'general' &&
          payload.diagnosticReply.understanding.startsWith(displayed[0].text.trim()) &&
          payload.diagnosticReply.sourceNote === publicCard.sourceNote) usedIds.add(displayed[0].entryId);
      const promptIds = new Set(trace.sentKnowledgeIds);
      for (const source of payload.knowledgeSources) source.usage = source.entryId && usedIds.has(source.entryId)
        ? 'answer-evidence' : source.entryId && promptIds.has(source.entryId) && payload.provider !== 'knowledge-base'
          ? 'prompt-context' : 'reference-only';
      payload.coordination!.knowledgeIds = displayed.flatMap(chunk => chunk.entryId ? [chunk.entryId] : []);
      // No raw question, history, device identifiers or credentials enter routing logs.
      const event: DiagnosticDecisionLog = { mode: coordination.effectiveMode, requestedMode: coordination.requestedMode, route: payload.coordination!.route,
        reason: payload.coordination!.reason, riskLevel: coordination.riskLevel,
        outputIssues: payload.coordination?.outputIssues ?? null,
        knowledgeIds: displayed.flatMap(chunk => chunk.entryId ? [chunk.entryId] : []), provider: payload.provider, trace,
        candidates: coordination.candidates ?? [] };
      const defer = typeof setImmediate === 'function' ? setImmediate : (callback: () => void) => setTimeout(callback, 0);
      if (dependencies.onDecision || config.logDecisions) defer(() => {
        try {
          if (dependencies.onDecision) Promise.resolve(dependencies.onDecision(event)).catch(() => {});
          else console.info(`[diagnosis] ${JSON.stringify(event)}`);
        } catch { /* Logging failure must not change a diagnosis response. */ }
      });
      // Trajectory recording (CMU 11-768 Lecture 8): one trajectory per
      // turn, built from the same data as the decision log. On by default,
      // but nothing is persisted unless the host supplied onTrajectory;
      // recording never changes the diagnosis answer.
      if (dependencies.trajectoryRecording !== false) {
        const mainLoopEvents = trace.mainLoop?.toolEvents ?? [];
        const mainLoopSteps = trace.mainLoop?.toolSteps ?? 0;
        const outcome: TrajectoryOutcome = payload.provider === 'knowledge-base' ? 'local'
          : payload.diagnosticReply?.aiSupplement ? 'answered'
          : (payload.diagnosticReply?.questions?.length ? 'question' : 'fallback');
        const trajectory = buildDiagnosticTrajectory({
          source: 'live-diagnosis',
          question: currentQuery,
          machine: { machineType: scope.machineType, brand: scope.brand, model: scope.model },
          plannerTopic: isPlannerTopic(activeTopic) ? activeTopic : null,
          plannerUsed: Boolean(planner),
          toolCalls: mainLoopEvents.map(event => ({
            step: event.step, tool: event.tool, ok: event.ok, errorType: event.error_type,
            durationMs: event.duration_ms, source: event.source, evidenceIds: [],
          })),
          // Live tool outputs are never recorded: the main-loop trace is
          // desensitised by design. Only offline fixtures supply them.
          toolOutputs: [],
          evidenceIds: displayed.flatMap(chunk => chunk.entryId ? [chunk.entryId] : []),
          answer: payload.choices[0].message.content,
          outcome,
          route: payload.coordination!.route,
          reason: payload.coordination!.reason,
          usage: { rounds: mainLoopSteps, promptTokens: null, completionTokens: null, totalTokens: null, costUsd: null },
          correctness: 'unknown',
        });
        if (dependencies.onTrajectory) defer(() => {
          try { Promise.resolve(dependencies.onTrajectory!(trajectory)).catch(() => {}); }
          catch { /* Reporting must never surface to the request. */ }
        });
      }
      // Related cards stay out of the model prompt, diagnostic decisions and planner evidence.
      const scopedModel = scope.model || currentQuery.match(/(?<![a-z0-9-])(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d)[a-z0-9]+(?:-[a-z0-9]+)*(?![a-z0-9-])/i)?.[0];
      if (!section && !incomplete && !boltClarification && !selectedPoint && !edition && !chart && dependencies.cardArchive && scopedModel && !signal?.aborted && !stopReason && !clarificationNeeded &&
          (coordination.route === 'local' || coordination.route === 'ai') && coordination.riskLevel !== 'high') {
        try {
          const related = await dependencies.cardArchive.search(currentQuery, signal, { brand: scope.brand, model: scopedModel });
          if (related.length) {
            payload.knowledgeSources.push(...related.map(card => card.citation));
            payload.knowledgeChunks = payload.knowledgeSources.length;
            payload.choices[0].message.content += relatedCardLinks(payload.knowledgeSources);
            if (payload.localSummary) payload.localSummary = payload.choices[0].message.content;
          }
        } catch { signal?.throwIfAborted(); }
      }
      return payload;
    };
    const replyPlan = (route = coordination) => {
      if (dimensions && route.route === 'clarify' && route.reason === 'identity_conflict') {
        return dimensionConflict(scope.model);
      }
      if (newVehicle && route.route === 'local' && !stopReason && !planner?.questions?.length) return {
        topic: '另一台拖拉机', understanding: newNameplate ? '按刚才更正的 ' + scope.model + ' 判断，上一台车的报码和配置不沿用。' :
          '这台车单独判断，上一台的型号、报码和配置不沿用。',
        questions: [{ text: '这台车有什么表现？说看到或听到的现象就行。' }],
        supportLevel: 'none' as const, suggestions: [], causes: [], sourceNote: '',
      };
      if (missingSchedule && route.route === 'local' && !stopReason && !planner?.questions?.length) return {
        topic: '核对保养周期', understanding: '保养间隔要按这台车的保养表核对，首次保养和后续保养的时间可能不同。',
        questions: [{ text: scope.model ? '想先核对哪一项？比如发动机机油、滤芯或液压油。'
          : scope.brand ? '铭牌上的完整机型是什么？' : '铭牌上写的品牌和完整机型是什么？' }],
        supportLevel: 'none' as const, suggestions: [], causes: [], sourceNote: '',
      };
      if (missingList && route.route === 'local' && !stopReason && !planner?.questions?.length) return {
        topic: '确认所指条目', understanding: '我还不知道你说的是哪份列表。',
        questions: [{ text: '能说一下那一项的几个字，或者车上出现的现象吗？' }],
        supportLevel: 'none' as const, suggestions: [], causes: [], sourceNote: '',
      };
      if (incomplete && route.route === 'local' && !stopReason && !planner?.questions?.length) return {
        topic: '核对故障表', understanding: '当前资料没有完整匹配这一组故障表，不能用其他行推断。',
        questions: [{ text: '随车手册上这一项的故障现象是怎么写的？' }],
        supportLevel: 'none' as const, suggestions: [], causes: [], sourceNote: '',
      };
      if (fender && route.route === 'safe' && (fender.reply || chartMiss) && !stopReason &&
          !fieldDanger(intake) && !route.directEligibleIds?.length) {
        const note = fender.reply?.understanding ?? fenderMiss(query, scope.model);
        return {
          topic: chartTopic, understanding: note + '如有转向异常，立即停止危险作业并按本机规程安全停机，勿自行调整或试车。',
          questions: fender.reply?.questions ?? [], causes: [], suggestions: [], supportLevel: 'none' as const,
          sourceNote: '仅核对已有资料，暂不引用其他配置的数值。',
        };
      }
      if (labelMiss && route.route === 'local') {
        const book = resolveScope(query, scope);
        const question = !scope.model || !scope.brand ? '铭牌上的品牌和完整机型是什么？'
          : !book.manualNumbers?.length || !book.manualIssues?.length ? '随车手册封面的册号和版次分别是什么？'
          : labelRequest.startsWith('n:') ? '这个名称见于哪一页？请注明印刷页或 PDF 页。'
          : !book.machineSerial ? '请核对版本和页码。若封面限定序列号，整机号的后六位是多少？'
          : '请核对手册版次和图中标号，你看的是页脚印刷页还是 PDF 页？';
        return {
          topic: '图注核对', understanding: '还没有唯一匹配的图注，同一标号在别页可能表示不同部件。',
          questions: [{ text: question }], causes: [], suggestions: [], supportLevel: 'none' as const, sourceNote: '',
        };
      }
      if (wheelMiss && route.route === 'local' && wheel?.question?.includes('配重')) return {
        topic: '未加配重表核对',
        understanding: '未匹配到这台车在该手册配置下的重量栏。表中重量仅供参考，实际重量需称量。',
        questions: [{ text: '请先确认完整机型和随车手册的编号、印次。' }],
        causes: [], suggestions: [], supportLevel: 'none' as const, sourceNote: '',
      };
      if (wheelMiss && route.route === 'local') return {
        topic: '整机轮胎表核对',
        understanding: '没有完全匹配的已核验表值。相近的轮胎规格或相邻栏位不能代用。',
        questions: [{ text: '请核对拖拉机型号、随车手册编号、版次和市场。封面有没有整机序列号范围？' }],
        causes: [], suggestions: [], supportLevel: 'none' as const, sourceNote: '',
      };
      if (chart?.reply && route.route === 'local') return chart.reply;
      if (chartMiss && sri && route.route === 'local' && retrieved.some(row =>
        referenceVerification(row.status) === 'pending' && hasIndexedReference(row) && sriConflictingRow(row, query))) {
        return {
          topic: chartTopic,
          understanding: '该挡位的表速与同册传动规格范围不一致，速度待核实。请按随车手册的变速箱和轮胎配置，向经销商核对。',
          questions: [], suggestions: [], causes: [], supportLevel: 'none' as const,
          sourceNote: '不要按邻近挡位估算车速。',
        };
      }
      if (chartMiss && route.route === 'local') return {
        topic: chartTopic,
        understanding: fender ? fenderMiss(query, scope.model) : axle ? '没有与这些条件完全吻合的已核验表值。请核对随车手册印次、序列号范围和胎侧标记，不要按邻近档位估算。' :
          sri ? sriMissReason(query, scope.model) ?? '这组条件没有可核验的表速。先看挡号有没有 R，再核对变速箱的型号和 SRI 栏。' :
          '没有找到与这组轮胎、轮辋和手册版次同时吻合的轮距。请核对胎侧有没有 VF、IF 或其他后缀，以及图上的位置号。',
        questions: [], suggestions: [], causes: [], supportLevel: 'none' as const, sourceNote: '暂不引用其他配置的数值。',
      };
      if (guided && (askFirst || fieldDanger(intake))) return guided;
      if (locateStart && scope.model && route.route === 'local' && !stopReason && !planner?.questions?.length &&
          !clarificationNeeded && !faultCodeAmbiguity.length && !faultCodeClarification && !route.directEligibleIds?.length) {
        const pages = displayed.filter(row => isStartPage(row) && row.applicability === 'matched' &&
          route.candidates?.some(c => !c.excluded && c.modelMatch === 'exact' && c.relevance.level === 'high' && c.entryId === row.entryId));
        const page = pages.length === 1 && startPageReply(pages[0], scope.model);
        if (page) {
          displayed = pages;
          return page;
        }
      }
      if (explainSmoke && route.route === 'local' && !stopReason && !planner?.questions?.length &&
          !faultCodeAmbiguity.length && !faultCodeClarification && !route.directEligibleIds?.length &&
          displayed.length === 1) {
        const explanation = coldSmokeExplanation(displayed[0]);
        if (explanation) return explanation;
      }
      // A standalone safety or reference question is not a report of a
      // breakdown. Keep the restrictive route and provide no operation.
      if (route.route === 'safe' && unidentified && history.length === 1 && !report && !controller &&
          !route.directEligibleIds?.length && !stopReason && !planner?.questions?.length) {
        const text = currentQuery.replace(/[，。！？、\s?!]/g, '');
        const reference = /^(?:不是|没有)(?:方向盘沉|转向异常|刹不住)(?:(?:是|我|想|要|只想|请)?(?:想|要)?查|我要的是|我问的是)(?:方向盘|转向|刹车|制动)(?:的)?(?:螺母|螺栓)(?:的)?(?:拧紧)?扭矩$/.test(text)
          ? '你要核对的是紧固扭矩。机型、紧固位置和版本不同，不能套用其他车型的数值。请先保持停机，由专业人员按对应手册核对。'
          : /^(?:说明书|手册)(?:说|上|里面|写着|要|请){0,4}(?:防止|避免|禁止)(?:衣服|人员|衣物|人)(?:被)?(?:卷入|缠入)(?:传动轴|动力输出轴)(?:的警示|的说明)?在(?:哪|第几)(?:一)?[章节页]$/.test(text)
            ? '你问的是防卷入警示的位置。不同版本的页码可能不同。保持停机，人员和衣物远离传动部件。' : undefined;
        if (reference) return {
          topic: '安全资料核对', understanding: reference, supportLevel: 'none' as const, suggestions: [], causes: [],
          questions: [{ text: '这台拖拉机的品牌和完整型号是什么？只说已有信息就可以。' }],
          sourceNote: '待核对随车手册。',
        };
      }
      const reply = buildDiagnosticReply({
        query, currentQuery: lookupQuestion, reportedQuestion: history.at(-1)?.content, symptomQuery, chunks: displayed,
        focusedObservation, scope, coordination: route, faultCodeClarification,
        intervalPrompt: !stopReason && !planner?.questions?.length && !faultCodeAmbiguity.length && !faultCodeClarification
          ? intervalPrompt : undefined,
        // User observations guide follow-up selection; they are not verified repair evidence.
        progress: [memory?.session.progress, ...history.filter(message => message.role === 'user').map(message => message.content)].filter(Boolean).join('\n'),
        priorReports: memory?.priorReports,
      });
      if (axle?.question && reply.supportLevel === 'reference_only' && isAxleEntry(displayed[0])) {
        reply.topic = scope.model + ' 轮胎查表';
      }
      if (sri?.question && reply.supportLevel === 'reference_only' && displayed[0]?.entryId?.includes('-SRI-')) {
        reply.topic = scope.model + ' 挡位车速';
      }
      if (readingMiss && (!controller || readingMiss.kind !== 'unmatched') &&
          route.route === 'local' && !reply.causes.length && !reply.suggestions.some(item => item.kind === 'professional')) {
        return { ...reply, topic: readingMiss.code, supportLevel: 'none' as const, suggestions: [], background: undefined,
          understanding: readingMiss.code + '。' + readingMiss.lead,
          questions: [{ text: readingMiss.prompt }], sourceNote: '只看已经记录的提示，不用重新开机。' };
      }
      if (controller && missingCodeScope &&
          (route.route === 'local' || route.route === 'clarify' && route.reason === 'identity_required') &&
          !reply.causes.length && reply.questions.length && !reply.suggestions.some(item => item.kind === 'professional')) {
        const code = controller.controller + ' ' + controller.number;
        const publication = scope.model && resolveScope(lookupQuestion, scope);
        const hasBook = !!publication && !!publication.manualNumbers?.length;
        const hasIssue = !!publication && !!publication.manualIssues?.length;
        if (context.unavailableLookupTurns) {
          return {
            ...reply, topic: code, supportLevel: 'none' as const, background: undefined, suggestions: [],
            understanding: '先保留你看到的 ' + code + '，不用专门找说明书，也不用开机重现。' +
              (context.unavailableLookupTurns > 1 ? '先不追问了，之后有仪表文字或当时的表现可以接着说。' : '可以先按当时的表现判断下一步。'),
            questions: context.unavailableLookupTurns > 1 ? [] : [{ text: '当时除了这个码，车有什么变化？比如没劲、抬不动，或者只是仪表提示。' }],
            sourceNote: '报码是你提供的线索，具体含义仍要结合机型和版本核对。',
          };
        }
        if (codeDetail) {
          return {
            ...reply, topic: code, supportLevel: 'none' as const, background: undefined, suggestions: [],
            understanding: detailLead(code),
            questions: [codeDetail],
            sourceNote: '报码来自你的描述。设备条件未确认，暂不引用具体释义。',
          };
        }
        const lastTurn = history.at(-2);
        const changeQuestion = '报码那会儿车有什么变化，还是只有仪表提示？';
        const askedForChange = lastTurn?.role === 'assistant' && lastTurn.content.includes(code) && lastTurn.content.includes(changeQuestion);
        return {
          ...reply, topic: code, supportLevel: 'none' as const, background: undefined, suggestions: [],
          understanding: '已记下 ' + code + '。' + (hasBook && hasIssue
            ? '当前机型、版本或配置还没有匹配的已核验释义，先按车的表现缩小范围。'
            : '同一报码在不同机型或版本上的含义可能不同。'),
          questions: [{ text: !scope.model ? '这台车的品牌和完整型号是什么？说车身上标的就行，不用找章节。'
            : hasBook && hasIssue ? (askedForChange ? '当时还亮了什么灯，或者有什么提示文字？记不清也可以。' : changeQuestion)
              : hasBook ? '编号已经记下，封面上“版本”或“版次”旁边写的是什么？看不清也可以直接说。'
                : '能看到随车手册封面上的编号、语言或印次吗？只说已有信息就行。' }],
          sourceNote: '报码来自你的描述，尚未匹配到适用于这台车的已核验代码行。',
        };
      }
      // A hazard word inside an explicit correction still goes to the
      // original router. Do not import brake evidence into the clarified
      // symptom or change an existing safety instruction.
      if (askFirst && skipRetrieval && report?.brakeCorrection && !fieldDanger(report) && route.route === 'safe' &&
          !stopReason && !planner?.questions?.length && !reply.causes.length && reply.supportLevel === 'none') {
        const detail = fieldReply(report);
        return { ...reply, topic: detail.topic, questions: detail.questions,
          understanding: [SAFE_STOP, detail.understanding].join('\n'), sourceNote: detail.sourceNote };
      }
      // Mixed reports can include a safety keyword even when the operator
      // denies that symptom. Keep every restriction and the safe route.
      // Narrow the follow-up, never the safety decision or the evidence.
      if (askFirst && report && !fieldDanger(report) && route.route === 'safe' &&
          !stopReason && !planner?.questions?.length && !tyreFailure(currentQuery) &&
          !reply.causes.length && reply.supportLevel === 'none' && reply.questions.length > 1) {
        const observation = fieldReply(report);
        return { ...reply, questions: observation.questions,
          understanding: [reply.understanding, observation.understanding].join('\n') };
      }
      if (!guided || focusedObservation?.question && reply.causes.length && reply.supportLevel === 'manual' &&
          route.route === 'local' && !planner?.questions?.length) return reply;
      if (lifting && route.route === 'local' && reply.causes.length && reply.supportLevel === 'manual') {
        // A brake vibration card is not context for a shaking three-point
        // hitch. Only narrow the background after checking every citation.
        const row = displayed.find(chunk => chunk.entryType === '维护/故障知识' && chunk.applicability === 'matched' &&
          /提升(?:过程中|时)抖动/.test(chunk.heading) && /^- 原表可能原因：/m.test(chunk.text) &&
          referenceVerification(chunk.status) === 'verified' && hasIndexedReference(chunk));
        if (row?.entryId && reply.causes.every(cause => cause.basis === 'source_candidate' &&
            cause.evidenceIds.length === 1 && cause.evidenceIds[0] === row.entryId) &&
            reply.suggestions.every(item => item.evidenceIds.every(id => id === row.entryId))) {
          displayed = [row];
          return { ...reply, background: [], questions: guided.questions, understanding: guided.understanding,
            sourceNote: [row.version, row.locator, row.entryId].filter(Boolean).join(' · ') };
        }
      }
      // Keep a supported answer and any mandatory prohibitions. Avoid attaching
      // weakly related retrieval hits to a question about an observation.
      if (route.route === 'ai' || reply.causes.length || reply.suggestions.some(item => item.evidenceIds.length || item.kind === 'professional')) {
        return { ...reply, questions: guided.questions };
      }
      if (reply.supportLevel === 'manual' && !reply.questions.length) return reply;
      return guided;
    };
    const localResponse = (failed = false, outputIssues: string[] = [], failureKind?: string): Promise<DiagnosticResult> => {
      const rejected = outputIssues.length > 0;
      const route = failed || rejected ? { ...coordination, route: 'local' as const,
        reason: rejected ? 'output_rejected' as const : 'provider_unavailable' as const,
        aiRequired: false, ...(rejected ? { outputIssues } : {}) } : coordination;
      const fallbackReason = failed ? 'provider_unavailable' as const : route.reason === 'llm_not_configured' ? 'not_configured' as const : undefined;
      if (!section && !selectedPoint && (route.reason === 'direct_reference' || tyreField && route.effectiveMode !== 'ai_assisted')) {
        const directIds = new Set(route.directEligibleIds ?? []);
        displayed = admissible.filter(chunk => chunk.entryId && directIds.has(chunk.entryId));
      }
      const row = !section && !incomplete && !prior && !selectedPoint && !chart && !controller && !telemetrySummary && !stopReason &&
        !faultCodeAmbiguity.length && !faultCodeClarification && !clarificationNeeded && !planner?.questions?.length &&
        route.effectiveMode !== 'ai_assisted' && route.route === 'local' && !fieldDanger(intake) &&
        route.directEligibleIds?.length === 1 && admissible[0]?.entryId === route.directEligibleIds[0] &&
        admissible[0].entryType === '维护/故障知识' && /手册|说明书|故障表/.test(lookupQuestion)
        ? faultRowPoint(lookupQuestion, admissible[0], resolveScope(query, scope)) : undefined;
      if (section) displayed = section.items.map(item => item.chunk);
      else if (selectedPoint) displayed = [selectedPoint.chunk];
      if (row) displayed = [row.chunk];
      if (focusedField && !section && !row && !selectedPoint && !stopReason &&
          !planner?.questions?.length && !faultCodeAmbiguity.length && !faultCodeClarification) {
        const selected = observationEvidence(displayed, route, focusedField);
        if (selected && report) {
          displayed = selected;
          focusedObservation = observationDetail(report, selected);
        }
      }
      if (boltClarification || missingMeasurement || edition?.reply) displayed = [];
      const safety = route.route === 'safe' ? replyPlan(route) : undefined;
      // A keyword match on “slow” can also find an unrelated steering
      // warning. Keep the safety route intact. Only append the checked
      // non-invasive starter explanation if no separate evidence is lost.
      const sixMReply = !safety ? sixMPoint?.reply :
        sixMPoint && !safety.causes.length && !safety.background?.length && !safety.suggestions.some(s => s.evidenceIds.length)
          ? { ...sixMPoint.reply, understanding: safety.understanding + '\n' + sixMPoint.reply.understanding, suggestions: safety.suggestions }
          : undefined;
      const editionPrompt = edition?.reply && (route.route === 'local' || safety) ? edition.reply : undefined;
      const readBack = editionPrompt && safety ? { ...editionPrompt,
        understanding: editionPrompt.understanding + '\n' + safety.understanding,
        suggestions: safety.suggestions.filter(s => !s.evidenceIds.length) } : editionPrompt;
      // A public precaution may answer a generic question. Do not replace
      // emergency triage or drop any independent safety instructions.
      const caution = publicCard && safety ? { ...publicCard,
        suggestions: safety.suggestions.filter(item => !item.evidenceIds.length),
      } : publicCard;
      const faultReference = row ? citeFaultRow(row) : undefined;
      tableReply = section ? symptomReadout(section, safety, edition === faultBook && faultBook?.answeredHitch) : undefined;
      const diagnosticReply = electricReply ?? sixMReply ?? tableReply ?? readBack ?? boltClarification ?? missingMeasurement ?? caution ?? faultReference ?? (selectedPoint
        ? citedPoint(selectedPoint, scope.model ?? '', safety) : safety ?? replyPlan(route));
      if (safetyPublication && safety && diagnosticReply === safety && !skipRetrieval && !fieldDanger(intake) &&
          !stopReason && !planner?.questions?.length && !route.directEligibleIds?.length && !safety.causes.length &&
          !safety.background?.length && !safety.suggestions.some(item => item.evidenceIds.length)) {
        const diagram = pneumaticDiagram(safetyPublication, readPublication(safetyPublication, scope) ?? []);
        if (diagram) {
          // The figure is reference-only. Keep every stop and professional
          // precaution. Do not infer a failure from a documentary question.
          displayed = [diagram.entry];
          safety.understanding = diagram.text + '\n' + safety.understanding;
          safety.supportLevel = 'reference_only';
          safety.sourceNote = diagram.source;
          safety.questions = [];
        }
      }
      if (sixMPoint && diagnosticReply === sixMReply) displayed = [sixMPoint.row];
      else if (diagnosticReply === electricReply) displayed = electricSource ? [electricSource.entry] : [];
      else if (diagnosticReply === intervalPrompt || diagnosticReply === guided || labelMiss || wheelMiss || chartMiss || missingCodeScope && diagnosticReply.supportLevel === 'none' || tyreFailure(currentQuery) || tyreField && diagnosticReply.supportLevel === 'none') displayed = [];
      if (stopReason && coordination.route !== 'safe') {
        diagnosticReply.understanding = stopReason === 'planner_cancelled' ? '已取消本次诊断。'
          : stopReason === 'planner_paused' ? plannerState?.stopReason === 'no_progress' ? '暂时缺少明确结果，诊断已暂停。' : '已暂停本次诊断；需要时可以说“继续诊断”。'
          : stopReason === 'planner_clarify' ? '请先确认故障归属或检查项目，以便继续诊断。'
          : stopReason === 'planner_escalated' ? '诊断已安全停止，请由具备资质的维修人员进一步核对。'
          : stopReason === 'planner_exhausted' ? '本次诊断已达到步骤上限，建议整理已有记录后请专业人员核对。'
          : '你报告问题已解决；该结果尚未独立核验。';
        diagnosticReply.causes = []; diagnosticReply.suggestions = stopReason === 'planner_escalated'
          ? [{ text: '不要试车、拆检或接触高温、运动和带压部件，请合格人员处理。', kind: 'professional', evidenceIds: [], priority: 1 }] : []; diagnosticReply.questions = [];
      }
      if (faultCodeAmbiguity.length && !stopReason) {
        diagnosticReply.questions = faultCodeAmbiguity.map(({ number, controllers }) => ({
          text: `请核对仪表上 ${number} 前面的控制器前缀。`, options: controllers,
        }));
      }
      if (telemetrySummary) diagnosticReply.sourceNote += '\n仿真演示数据，不是真实设备读数，不得据此给出确定性故障结论。';
      const unavailable = failed ? failureKind === 'timeout' ? '已尝试外部 AI，但请求超时；本次先提供本地安全观察建议。' : '已尝试外部 AI，但服务暂不可用；本次先提供本地安全观察建议。'
        : rejected ? '外部 AI 已返回，但内容未通过来源或安全检查；本次保留本地安全建议。'
        : route.reason === 'llm_not_configured' ? '当前服务端未配置外部 AI 密钥，本次没有调用外部模型。'
        : route.reason === 'server_local_only' ? '当前环境只启用本地知识检索，本次没有调用外部模型。'
        : route.reason === 'llm_config_invalid' || route.reason === 'invalid_config' ? '当前 AI 配置无效，本次没有调用外部模型。' : '';
      // The route and provider metadata remain visible outside the answer.
      const localGuide = (diagnosticReply === caution || diagnosticReply === electricReply && route.effectiveMode !== 'ai_assisted' ||
        diagnosticReply === sixMPoint?.reply || diagnosticReply === sixM?.reply || lifting && !!guided &&
        diagnosticReply.understanding === guided.understanding) && !failed && !rejected &&
        (route.reason === 'llm_not_configured' || route.reason === 'server_local_only');
      if (unavailable && !localGuide) diagnosticReply.understanding += unavailable;
      const localized = english && (diagnosticReply === electricReply || diagnosticReply === sixM?.reply ||
        report?.family === 'fireRisk' && route.route === 'safe')
        ? englishIntake(diagnosticReply) : diagnosticReply;
      const content = renderDiagnosticReply(localized);
      return finish({
        choices: [{ message: { role: 'assistant', content } }], diagnosticReply: localized,
        model: failed || rejected ? 'kb-rag-fallback (本地备用引擎)' : 'kb-rag-engine (本地知识引擎)', provider: 'knowledge-base',
        fellBack: Boolean(fallbackReason) || rejected, ...(fallbackReason ? { fallbackReason } : {}), ...metadata(), answerMode: 'local-evidence',
        localSummary: content,
        coordination: route, coordinationMessage: faultCodeAmbiguity.length && !stopReason && route.route !== 'safe'
          ? '该数字报码对应多个控制器，请核对仪表显示的完整报码。' : ROUTE_MESSAGES[route.reason],
      });
    };
    if (coordination.route !== 'ai') return localResponse();
    if (faultCodeAmbiguity.length) {
      coordination = { ...coordination, route: 'local', reason: 'insufficient_evidence', aiRequired: false };
      return localResponse();
    }
    const promptChunks = selectPromptChunks(admissible, config.contextMaxChars);
    displayed = promptChunks;
    const { message: systemMessage, answerMode } = buildSystemPrompt({ query, currentQuery, clarificationNeeded,
      ...scope, retrieved: promptChunks, contextMaxChars: config.contextMaxChars, telemetrySummary: telemetrySummary?.text });
    const groundedPrompt = promptChunks.some(chunk => chunk.generalEvidence === true && !scope.brand && !scope.model) || promptChunks.some(chunk => !chunk.retrieval?.referenceOnly &&
      coordination.candidates?.some(candidate => candidate.entryId === chunk.entryId && !candidate.excluded &&
        candidate.modelMatch === 'exact' && candidate.sourceIndexed && candidate.referenceVerification === 'verified'));
    systemMessage.content += '\n本次回答路径为AI补充：来源核验仅指文献核对，未实车验证。待核验、适用性待确认或未提供发动机/故障码适配元数据的资料只能作参考；不能作为本机操作或故障码含义的依据。历史回答和用户检查报告也不是手册证据。';
    if (styleGuidance[style]) systemMessage.content += '\n表达偏好仅调整组织方式，须完整遵守证据与安全约束。' + styleGuidance[style];
    if (guided) systemMessage.content += '\n本轮先从用户已经描述的表现缩小范围。只解释有依据的区分点，必要追问由本地提供。不要重复追问、索要章节或要求试车。';
    if (planner?.questions?.length) systemMessage.content += '\n本轮追问由本地诊断计划提供，请专注解释和安全分析，不要再提出额外问题。';
    if (memory) systemMessage.content += memoryPrompt(memory.session, memory.priorReports, memory.longTerm);
    trace.contextChars = formatForPrompt(promptChunks, config.contextMaxChars).length;
    trace.sentKnowledgeIds = promptChunks.flatMap(chunk => chunk.entryId ? [chunk.entryId] : []);
    const trustedEvidenceIds = promptChunks.flatMap(chunk => chunk.entryId && !chunk.retrieval?.referenceOnly &&
      coordination.candidates?.some(candidate => candidate.entryId === chunk.entryId && !candidate.excluded &&
        candidate.modelMatch === 'exact' && candidate.sourceIndexed && candidate.referenceVerification === 'verified') ? [chunk.entryId] : []);
    // No awaited tool loop runs before the single call (see the note on
    // TOOL_LOOP_TOOLS above): the answer comes from the one llm.chat()
    // below. A request aborted while the answer is being prepared must
    // not start a new provider call; the route drops the response when
    // the client is gone, and the local fallback keeps the same shape
    // as the old cancelled-loop path.
    if (signal?.aborted) {
      displayed = admissible;
      return localResponse(true, [], 'timeout');
    }
    const externalStart = now();
    const messages = [systemMessage, ...(memory ? recentMessages(original) : original)];
    try {
      trace.aiAttempts = 1;
      // A later paragraph can invalidate an earlier one. The provider already
      // assembles the full reply, so raw chunks need no additional buffer here.
      const outcome = onDelta && llm.chatStream
        ? await llm.chatStream(messages, () => {}, { signal })
        : await llm.chat(messages);
      trace.timings.externalAiMs = now() - externalStart;
      trace.aiAttempts = outcome.attempts ?? 1;
      trace.aiSuccesses = 1;
      trace.aiProvider = outcome.result.provider;
      const filtered = filterDiagnosticAnswer(outcome.result.content, promptChunks, { trustedEvidenceIds, model: scope.model });
      if (!filtered.content) {
        displayed = admissible;
        return localResponse(false, [...new Set(filtered.removedIssues)]);
      }
      const diagnosticReply = { ...replyPlan(), aiSupplement: filtered.content };
      // The checked local answer can contain the only supported figure or
      // restriction. An AI supplement must never replace it with a query echo.
      if (/[？?]|请.{0,12}(?:补充|确认)/.test(filtered.content)) diagnosticReply.questions = [];
      if (filtered.removedIssues.length) {
        diagnosticReply.aiSupplement = '已移除未通过来源或安全检查的段落，以下保留通用分析：\n\n' + filtered.content;
        coordination.outputIssues = [...new Set(filtered.removedIssues)];
      }
      const content = renderDiagnosticReply(diagnosticReply);
      if (content.length > 16000) {
        displayed = admissible;
        return localResponse(false, ['answer_too_long']);
      }
      // Shadow is opt-in, runs after the ordinary answer is final and is never awaited, so it cannot
      // delay, replace or bypass the coordinated answer and answerGuard.
      if (config.agentLoop === 'shadow' && coordination.route === 'ai') {
        startShadow({ messages: [systemMessage, ...(memory ? recentMessages(original) : original)], query: currentQuery, context: scope, memory, signal, allowExternal: coordination.route === 'ai',
          guard: value => filterDiagnosticAnswer(value, promptChunks, { trustedEvidenceIds, model: scope.model }).content || null });
      }
      const response = finish({ choices: [{ message: { role: 'assistant', content } }], diagnosticReply,
        model: outcome.result.model, provider: outcome.result.provider, fellBack: outcome.fellBack,
        ...metadata(), answerMode: groundedPrompt ? answerMode : 'general-guidance', coordination, coordinationMessage: ROUTE_MESSAGES[coordination.reason] });
      if (onDelta && llm.chatStream && !signal?.aborted) onDelta(diagnosticReply.aiSupplement);
      return response;
    } catch (error) {
      trace.timings.externalAiMs = now() - externalStart;
      if (!(error instanceof ProviderError)) throw error;
      trace.aiAttempts = error.attempts || 1;
      console.warn(`[chat] provider error: ${error.provider}/${error.kind}`);
      displayed = admissible;
      return localResponse(true, [], error.kind);
    }
  };
}
