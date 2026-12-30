import { isGuidanceCitation } from '../../../shared/guidance';
import { parseIllustration } from '../../../shared/section-links';
import { isAnswerStyle } from '../../../shared/answer-preference';
import type { AnswerMode, ChatProvider, ChatRequest, ChatResponse, FallbackReason, MachineContext } from '../../../shared/chat';
import type { DiagnosticReply } from '../../../shared/diagnosis';
import { isDiagnosisMode } from '../../../shared/diagnosis';
import { KNOWLEDGE_ROLES } from '../../../shared/knowledge-catalog';
import { isRecord } from '../../lib/api-client';
import { MAX_QUESTION_LENGTH } from './limits';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error' | 'loading';
  content: string;
  /** Only set on a rejected turn. Never persist tool actions as diagnosis history. */
  needsDeviceSelection?: true;
  model?: string;
  provider?: ChatProvider;
  answerMode?: AnswerMode;
  fallbackReason?: FallbackReason;
  knowledgeChunks?: number;
  localSummary?: string;
  coordinationMessage?: string;
  diagnosticReply?: DiagnosticReply;
  knowledgeSources?: ChatResponse['knowledgeSources'];
  coordination?: ChatResponse['coordination'];
  diagnosisTrace?: ChatResponse['diagnosisTrace'];
  roleFlow?: ChatResponse['roleFlow'];
}

/** These are current diagnostic inputs, separate from the saved vehicle profile. */
export interface DiagnosticContext extends MachineContext { engineModel?: string; faultCodes?: string[] }

export interface ChatSession {
  messages: ChatMessage[];
  context: DiagnosticContext;
  draft: string;
}

export const STORAGE_KEY = '__app_srt27_chat_history';
export const META_KEY = '__app_srt27_chat_meta';
export { MAX_QUESTION_LENGTH };
export const MAX_ATTACHMENT_BYTES = 16_384;
export interface DiagnosticTextAttachment { name: string; text: string }
export const MACHINE_TYPES_ZH = ['拖拉机', '联合收割机', '插秧机', '植保机', '新能源农机', '无人农机', '其他'];
export const MACHINE_TYPES_EN = ['Tractor', 'Combine', 'Transplanter', 'Sprayer', 'New-energy', 'Autonomous', 'Other'];
type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function isChatProvider(value: unknown): value is ChatProvider {
  return value === 'gemini' || value === 'deepseek' || value === 'openai' || value === 'knowledge-base';
}

export function isAnswerMode(value: unknown): value is AnswerMode {
  return value === 'knowledge-grounded' || value === 'general-guidance' || value === 'local-evidence';
}

export function isFallbackReason(value: unknown): value is FallbackReason {
  return value === 'not_configured' || value === 'provider_unavailable';
}

export function isKnowledgeChunkCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const text = (value: unknown, max = 2000): value is string => typeof value === 'string' && value.length <= max;
const texts = (value: unknown, max = 20, length = 100): value is string[] => Array.isArray(value) && value.length <= max && value.every(item => text(item, length));
const oneOf = <T extends string>(value: unknown, options: readonly T[]): value is T => typeof value === 'string' && options.includes(value as T);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function parseDiagnosticReply(value: unknown): DiagnosticReply | undefined {
  if (!isRecord(value) || !text(value.understanding, 2000) || !value.understanding.trim()
    || !oneOf(value.supportLevel, ['manual', 'general', 'reference_only', 'none']) || !text(value.sourceNote, 2000)
    || !Array.isArray(value.causes) || value.causes.length > 64 || !Array.isArray(value.suggestions) || value.suggestions.length > 64
    || !Array.isArray(value.questions) || value.questions.length > 6) return undefined;
  if (!value.causes.every(cause => isRecord(cause) && text(cause.text) && texts(cause.evidenceIds) && oneOf(cause.basis, ['source_candidate', 'general_hypothesis']))
    || !value.suggestions.every(item => isRecord(item) && text(item.text) && texts(item.evidenceIds) && finite(item.priority) && oneOf(item.kind, ['observe', 'record', 'professional']))
    || !value.questions.every(item => isRecord(item) && text(item.text) && (item.options === undefined || texts(item.options, 8, 300)))) return undefined;
  const background = value.background;
  const illustration = parseIllustration(value.illustration);
  const table = value.supportLevel === 'reference_only' && Array.isArray(background) && background.length > 2;
  return {
    ...(typeof value.feedbackKey === 'string' && /^turn_[a-f0-9]{32}$/.test(value.feedbackKey)
      ? { feedbackKey: value.feedbackKey } : {}),
    ...(isAnswerStyle(value.answerStyle) ? { answerStyle: value.answerStyle } : {}),
    ...(illustration ? { illustration } : {}),
    understanding: value.understanding, ...(text(value.topic, 220) ? { topic: value.topic } : {}), supportLevel: value.supportLevel, sourceNote: value.sourceNote,
    // A cited table can have more than two rows. Preserve the same bounded
    // list on first display, stream completion and history restoration.
    ...(Array.isArray(background) && background.length <= (table ? 18 : 2) &&
      background.every(item => isRecord(item) && text(item.text) && texts(item.evidenceIds) &&
        (!table || item.evidenceIds.length > 0 && item.evidenceIds.every(id => id.trim())))
      ? { background: background.map(item => ({ text: item.text, evidenceIds: [...item.evidenceIds] })) } : {}),
    causes: value.causes.map(item => ({ text: item.text, evidenceIds: [...item.evidenceIds], basis: item.basis })),
    suggestions: value.suggestions.map(item => ({ text: item.text, kind: item.kind, evidenceIds: [...item.evidenceIds], priority: item.priority })),
    questions: value.questions.map(item => ({ text: item.text, ...(item.options ? { options: [...item.options] } : {}) })),
    ...(text(value.aiSupplement, 16000) ? { aiSupplement: value.aiSupplement } : {}),
  };
}

/** Keep bounded public response fields; raw server payloads never enter browser history. */
export function parseChatMetadata(value: unknown): Pick<ChatMessage, 'diagnosticReply' | 'knowledgeSources' | 'coordination' | 'diagnosisTrace' | 'roleFlow'> {
  if (!isRecord(value)) return {};
  const result: ReturnType<typeof parseChatMetadata> = {};
  const diagnosticReply = parseDiagnosticReply(value.diagnosticReply);
  if (diagnosticReply) result.diagnosticReply = diagnosticReply;
  if (Array.isArray(value.knowledgeSources) && value.knowledgeSources.length <= 40) {
    result.knowledgeSources = value.knowledgeSources.filter(source => isRecord(source) && text(source.source) && text(source.heading))
      .map(source => {
        const item: ChatResponse['knowledgeSources'][number] = { source: source.source, heading: source.heading };
        if (isGuidanceCitation(source.guidance) && source.entryType === '通识学习' && source.generalEvidence === true) {
          const { id, title, url, section, retrievedAt } = source.guidance;
          item.guidance = { id, title, url, section, retrievedAt };
        }
        for (const field of ['entryId', 'entryType', 'evidenceLabel', 'sourceId', 'locator', 'version', 'status', 'sourceTitle', 'scopeBoundary', 'answerScope', 'engineModel'] as const) {
          if (text(source[field])) item[field] = source[field];
        }
        if (source.diagnosticEvidence === false) item.diagnosticEvidence = false;
        if (source.generalEvidence === true) item.generalEvidence = true;
        if (oneOf(source.usage, ['answer-evidence', 'prompt-context', 'reference-only'])) item.usage = source.usage;
        if (texts(source.models, 100, 100)) item.models = [...source.models];
        if (texts(source.faultCodes, 20, 32)) item.faultCodes = [...source.faultCodes];
        if (oneOf(source.evidenceKind, ['archive', 'general-knowledge', 'prompt', 'literature'])) item.evidenceKind = source.evidenceKind;
        if (oneOf(source.applicability, ['matched', 'pending'])) item.applicability = source.applicability;
        if (oneOf(source.referenceVerification, ['verified', 'pending', 'unverified', 'unspecified', 'failed'])) item.referenceVerification = source.referenceVerification;
        if (typeof source.sourceIndexed === 'boolean') item.sourceIndexed = source.sourceIndexed;
        if (isRecord(source.pages)) item.pages = { ...(text(source.pages.pdf, 100) ? { pdf: source.pages.pdf } : {}), ...(text(source.pages.printed, 100) ? { printed: source.pages.printed } : {}) };
        if (Array.isArray(source.roles)) item.roles = source.roles.filter((role: unknown) => oneOf(role, KNOWLEDGE_ROLES));
        if (oneOf(source.roleBasis, ['原文标记', '人工核对'])) item.roleBasis = source.roleBasis;
        if (oneOf(source.riskLevel, ['high', 'medium', 'low'])) item.riskLevel = source.riskLevel;
        if (isRecord(source.retrieval) && oneOf(source.retrieval.tier, ['exact', 'series', 'component', 'general']) && texts(source.retrieval.basis, 12, 500) && typeof source.retrieval.referenceOnly === 'boolean') {
          item.retrieval = { tier: source.retrieval.tier, basis: [...source.retrieval.basis], referenceOnly: source.retrieval.referenceOnly };
        }
        return item;
      });
  }
  const coordination = value.coordination;
  if (isRecord(coordination) && isDiagnosisMode(coordination.requestedMode) && isDiagnosisMode(coordination.effectiveMode)
    && oneOf(coordination.route, ['local', 'clarify', 'ai', 'safe']) && text(coordination.reason, 100)
    && oneOf(coordination.evidenceLevel, ['none', 'partial', 'direct_reference']) && typeof coordination.llmConfigured === 'boolean') {
    const allowedReasons = ['identity_conflict', 'identity_required', 'server_local_only', 'invalid_config', 'local_requested', 'public_guidance', 'direct_reference', 'llm_not_configured', 'insufficient_evidence', 'synthesis_requested', 'ai_requested', 'provider_unavailable', 'llm_config_invalid', 'high_risk_insufficient_evidence', 'high_risk_restricted', 'unknown_operation_risk', 'knowledge_conflict', 'output_rejected'] as const;
    if (oneOf(coordination.reason, allowedReasons)) result.coordination = {
      requestedMode: coordination.requestedMode, effectiveMode: coordination.effectiveMode, route: coordination.route,
      reason: coordination.reason, evidenceLevel: coordination.evidenceLevel, llmConfigured: coordination.llmConfigured,
      ...(texts(coordination.knowledgeIds, 40) ? { knowledgeIds: [...coordination.knowledgeIds] } : {}),
      ...(typeof coordination.aiRequired === 'boolean' ? { aiRequired: coordination.aiRequired } : {}),
      ...(oneOf(coordination.riskLevel, ['low', 'high', 'unknown']) ? { riskLevel: coordination.riskLevel } : {}),
      ...(oneOf(coordination.retrievalOutcome, ['no_manual', 'no_results', 'insufficient_evidence', 'sufficient']) ? { retrievalOutcome: coordination.retrievalOutcome } : {}),
      ...(texts(coordination.outputIssues, 20, 300) ? { outputIssues: [...coordination.outputIssues] } : {}),
      ...(texts(coordination.directEligibleIds, 40) ? { directEligibleIds: [...coordination.directEligibleIds] } : {}),
      ...(texts(coordination.referenceOnlyIds, 40) ? { referenceOnlyIds: [...coordination.referenceOnlyIds] } : {}),
      ...(texts(coordination.excludedKnowledgeIds, 40) ? { excludedKnowledgeIds: [...coordination.excludedKnowledgeIds] } : {}),
    };
    if (result.coordination && Array.isArray(coordination.candidates) && coordination.candidates.length <= 40) {
      result.coordination.candidates = coordination.candidates.filter(candidate => isRecord(candidate) && isRecord(candidate.relevance)
        && (candidate.relevance.score === null || finite(candidate.relevance.score)) && oneOf(candidate.relevance.method, ['keyword-weighted-overlap', 'unavailable'])
        && candidate.relevance.calibrated === false && oneOf(candidate.relevance.level, ['high', 'medium', 'low', 'unknown'])
        && isRecord(candidate.coverage) && typeof candidate.coverageSufficient === 'boolean' && oneOf(candidate.modelMatch, ['exact', 'compatible', 'unknown', 'conflict'])
        && oneOf(candidate.referenceVerification, ['verified', 'pending', 'unverified', 'unspecified', 'failed']) && oneOf(candidate.verificationBasis, ['document-review', 'none'])
        && typeof candidate.sourceIndexed === 'boolean' && oneOf(candidate.riskLevel, ['low', 'high', 'unknown']) && typeof candidate.directEligible === 'boolean' && typeof candidate.excluded === 'boolean')
        .map(candidate => ({ ...(text(candidate.entryId, 100) ? { entryId: candidate.entryId } : {}), ...(text(candidate.sourceId, 100) ? { sourceId: candidate.sourceId } : {}),
          relevance: { score: candidate.relevance.score, method: candidate.relevance.method, calibrated: false as const, level: candidate.relevance.level },
          coverage: Object.fromEntries(['symptom', 'causes', 'checks', 'repair'].filter(key => typeof candidate.coverage[key] === 'boolean').map(key => [key, candidate.coverage[key]])),
          coverageSufficient: candidate.coverageSufficient, modelMatch: candidate.modelMatch, referenceVerification: candidate.referenceVerification,
          verificationBasis: candidate.verificationBasis, sourceIndexed: candidate.sourceIndexed, riskLevel: candidate.riskLevel, directEligible: candidate.directEligible, excluded: candidate.excluded,
          ...(isRecord(candidate.retrieval) && oneOf(candidate.retrieval.tier, ['exact', 'series', 'component', 'general']) && texts(candidate.retrieval.basis, 12, 500) && typeof candidate.retrieval.referenceOnly === 'boolean'
            ? { retrieval: { tier: candidate.retrieval.tier, basis: [...candidate.retrieval.basis], referenceOnly: candidate.retrieval.referenceOnly } } : {}) }));
    }
  }
  const trace = value.diagnosisTrace;
  const timings = isRecord(trace) ? trace.timings : undefined;
  if (isRecord(trace) && isRecord(timings) && finite(trace.retrievalCount) && finite(trace.aiAttempts) && finite(trace.aiSuccesses) && finite(trace.contextChars)
    && (trace.aiProvider === null || oneOf(trace.aiProvider, ['gemini', 'deepseek', 'openai'])) && trace.scoreMethod === 'keyword-weighted-overlap'
    && texts(trace.sentKnowledgeIds, 40) && finite(timings.retrievalMs) && finite(timings.decisionMs) && finite(timings.externalAiMs) && finite(timings.totalMs)) {
    result.diagnosisTrace = { retrievalCount: trace.retrievalCount, aiAttempts: trace.aiAttempts, aiSuccesses: trace.aiSuccesses, contextChars: trace.contextChars,
      aiProvider: trace.aiProvider, scoreMethod: trace.scoreMethod, sentKnowledgeIds: [...trace.sentKnowledgeIds],
      timings: { retrievalMs: timings.retrievalMs, decisionMs: timings.decisionMs, externalAiMs: timings.externalAiMs, totalMs: timings.totalMs } };
  }
  const flow = value.roleFlow;
  if (isRecord(flow) && texts(flow.untaggedEntryIds, 40) && KNOWLEDGE_ROLES.every(role => Array.isArray(flow[role]) && flow[role].length <= 40)) {
    const roleFlow = { untaggedEntryIds: [...flow.untaggedEntryIds], ...(texts(flow.generalKnowledgeIds, 40) ? { generalKnowledgeIds: [...flow.generalKnowledgeIds] } : {}) } as NonNullable<ChatResponse['roleFlow']>;
    for (const role of KNOWLEDGE_ROLES) roleFlow[role] = (flow[role] as Record<string, unknown>[]).filter((item: unknown) => isRecord(item) && text(item.entryId, 100) && text(item.heading))
      .map((item: Record<string, unknown>) => ({ entryId: item.entryId as string, heading: item.heading as string,
        ...(text(item.sourceId, 100) ? { sourceId: item.sourceId } : {}), ...(text(item.sourceTitle) ? { sourceTitle: item.sourceTitle } : {}),
        ...(text(item.locator) ? { locator: item.locator } : {}), ...(isRecord(item.pages) ? { pages: { ...(text(item.pages.pdf, 100) ? { pdf: item.pages.pdf } : {}), ...(text(item.pages.printed, 100) ? { printed: item.pages.printed } : {}) } } : {}) }));
    result.roleFlow = roleFlow;
  }
  return result;
}

export function parseFaultCodes(value: string): string[] {
  const codes = value.match(/(?:[A-Z][A-Z0-9]{1,7}[ \t]+\d{1,7}\.\d{1,2}|\d[ \t]*[/／][ \t]*\d{3}[ \t]*[/／][ \t]*\d{2})(?=[\s,，;；、]|$)|[^\s,，;；、]+/gi) ?? [];
  if (codes.length > 20 || codes.some(code => code.length > 32)) throw new Error('故障码最多20个，每个不超过32字符');
  return [...new Set(codes)];
}

export function composeDiagnosticQuestion(question: string, attachment?: DiagnosticTextAttachment): string {
  return attachment ? `${question.trim()}\n\n用户提供的故障信息文本（${attachment.name}；未经核验）：\n${attachment.text}`.trim() : question.trim();
}

/** The file stays local until the user sends its visible text with the question. */
export async function readDiagnosticTextAttachment(
  file: Pick<File, 'name' | 'size' | 'arrayBuffer'>,
  lang: 'zh' | 'en' = 'zh',
): Promise<DiagnosticTextAttachment> {
  const zh = lang === 'zh';
  const tooLarge = zh ? '文件过大，请只保留与故障相关的几行。' : 'File too large. Keep just the lines about the fault.';
  if (!/\.(txt|log|csv|json)$/i.test(file.name)) throw new Error(zh
    ? '请添加 txt、log、csv 或 json 文本。暂不支持图片识别。'
    : 'Choose a txt, log, csv or json file. Images are not supported.');
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(tooLarge);
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error(tooLarge);
  let content: string;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '').trim();
  } catch {
    throw new Error(zh ? '请将文件另存为 UTF-8 文本后重试。' : 'Save the file as UTF-8 text and try again.');
  }
  if (!content || [...content].some(char => char.charCodeAt(0) < 32 && !'\t\r\n'.includes(char))) {
    throw new Error(zh ? '请添加非空文本，不支持二进制文件。' : 'Choose a non-empty text file. Binary files are not supported.');
  }
  const attachment = { name: file.name.replace(/[\r\n<>]/g, '').slice(0, 100), text: content };
  if (composeDiagnosticQuestion('', attachment).length > MAX_QUESTION_LENGTH) throw new Error(zh
    ? '请缩短故障文本，问题和附件合计最多 ' + MAX_QUESTION_LENGTH + ' 个字符。'
    : 'Shorten the text. The question and attachment can contain up to ' + MAX_QUESTION_LENGTH + ' characters in total.');
  return attachment;
}

export function parseHistory(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.filter((message, i) => {
    if (!isRecord(message) || typeof message.id !== 'string' || typeof message.content !== 'string') return false;
    if (message.role === 'assistant') return true;
    // The question is a draft about another machine, not a fact about this one.
    const next = value[i + 1];
    return message.role === 'user' && !(isRecord(next) && next.role === 'error' && next.needsDeviceSelection === true);
  })
    .slice(-100).map((message) => ({
      ...parseChatMetadata(message),
      id: message.id as string,
      role: message.role as 'user' | 'assistant',
      content: message.content as string,
      localSummary: typeof message.localSummary === 'string' && message.localSummary.length <= 4000 ? message.localSummary : undefined,
      coordinationMessage: typeof message.coordinationMessage === 'string' && message.coordinationMessage.length <= 500 ? message.coordinationMessage : undefined,
      model: typeof message.model === 'string' ? message.model : undefined,
      provider: isChatProvider(message.provider) ? message.provider : undefined,
      answerMode: isAnswerMode(message.answerMode) ? message.answerMode : undefined,
      fallbackReason: isFallbackReason(message.fallbackReason) ? message.fallbackReason : undefined,
      knowledgeChunks: isKnowledgeChunkCount(message.knowledgeChunks) ? message.knowledgeChunks : undefined,
    }));
}

export function parseMachineContext(value: unknown): DiagnosticContext {
  const context = isRecord(value) ? value : {};
  const type = typeof context.machineType === 'string' ? context.machineType : '';
  // Previously saved English labels must still match the Chinese option values.
  const machineType = MACHINE_TYPES_ZH[MACHINE_TYPES_EN.indexOf(type)] || type;
  return {
    machineType: MACHINE_TYPES_ZH.includes(machineType) ? machineType : '',
    brand: typeof context.brand === 'string' ? context.brand.slice(0, 100) : '',
    model: typeof context.model === 'string' ? context.model.slice(0, 100) : '',
    ...(text(context.engineModel, 100) ? { engineModel: context.engineModel } : {}),
    ...(texts(context.faultCodes, 20, 32) ? { faultCodes: [...context.faultCodes] } : {}),
  };
}

function readStored(key: string, storage?: SessionStorage): unknown {
  try {
    const saved = (storage ?? localStorage).getItem(key);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function loadChatSession(handoff: unknown, storage?: SessionStorage): ChatSession {
  const context = parseMachineContext(readStored(META_KEY, storage));
  const imported = isRecord(handoff) ? handoff : {};
  // Navigation supplies a draft only; it never sends a diagnostic request itself.
  const suppliedContext = parseMachineContext(imported);
  return {
    messages: parseHistory(readStored(STORAGE_KEY, storage)),
    context: {
      machineType: typeof imported.machineType === 'string' ? suppliedContext.machineType : context.machineType,
      brand: typeof imported.brand === 'string' ? suppliedContext.brand : context.brand,
      model: typeof imported.model === 'string' ? suppliedContext.model : context.model,
      ...((typeof imported.engineModel === 'string' ? suppliedContext.engineModel : context.engineModel) !== undefined ? { engineModel: typeof imported.engineModel === 'string' ? suppliedContext.engineModel : context.engineModel } : {}),
      ...((Array.isArray(imported.faultCodes) ? suppliedContext.faultCodes : context.faultCodes) !== undefined ? { faultCodes: Array.isArray(imported.faultCodes) ? suppliedContext.faultCodes : context.faultCodes } : {}),
    },
    draft: typeof imported.question === 'string' ? imported.question.slice(0, MAX_QUESTION_LENGTH) : '',
  };
}

export function saveHistory(messages: ChatMessage[], storage?: SessionStorage): void {
  try {
    const target = storage ?? localStorage;
    const history = parseHistory(messages);
    if (history.length) target.setItem(STORAGE_KEY, JSON.stringify(history));
    else target.removeItem(STORAGE_KEY);
  } catch { /* Storage may be disabled or full; active chat remains available. */ }
}

export function saveMachineContext(context: DiagnosticContext, storage?: SessionStorage): void {
  try {
    (storage ?? localStorage).setItem(META_KEY, JSON.stringify(context));
  } catch { /* Active chat does not depend on browser storage. */ }
}

export function createChatRequest(messages: ChatMessage[], question: string, context: DiagnosticContext, historyLimit = 20): ChatRequest {
  return {
    messages: [...parseHistory(messages).slice(-Math.min(38, Math.max(0, historyLimit))).map(({ role, content }) => ({
      role: role as 'user' | 'assistant', content,
    })), { role: 'user', content: question }],
    machineType: context.machineType || undefined,
    brand: context.brand || undefined,
    model: context.model || undefined,
    ...(context.engineModel?.trim() ? { engineModel: context.engineModel.trim() } : {}),
    ...(context.faultCodes?.length ? { faultCodes: [...context.faultCodes] } : {}),
  };
}

/**
 * Classify a failed chat send by its actual failure kind, so the UI can tell
 * the user what really happened instead of showing every failure as the same
 * generic retry message plus a raw browser error.
 *
 * Evidence: the production failure showed two different texts at once — the
 * inline "对话请求未完成，请稍后重试" row and a bottom "Failed to fetch"
 * toast. "Failed to fetch" is the browser's TypeError for a transport
 * failure (connection reset / network interruption): no code path in this
 * repo produces that string, and an HTTP error from the server would have
 * arrived as an ApiError and been rendered as a server error message
 * instead. So a transport failure is a different kind from a 60 s client
 * timeout (TimeoutError) and from a malformed server response, and it must
 * be reported as such. No automatic retry is added here on purpose: the
 * request is not idempotent — the server appends the turn to the session
 * before responding, so retrying automatically after a lost response could
 * silently duplicate the turn. The draft is already restored by the caller,
 * and the user retries explicitly, as happened in production.
 */
export type ChatSendFailureKind = 'aborted' | 'timeout' | 'transport' | 'invalid_response' | 'unknown';
export function classifyChatSendFailure(error: unknown): ChatSendFailureKind {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : '';
  if (name === 'AbortError') return 'aborted';
  if (name === 'TimeoutError' || message === 'Timeout') return 'timeout';
  if (name === 'TypeError' || /Failed to fetch|NetworkError|network request failed|ERR_NETWORK/i.test(message)) return 'transport';
  if (message === 'Empty chat response' || message === 'Invalid chat response') return 'invalid_response';
  return 'unknown';
}

export function generateMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
