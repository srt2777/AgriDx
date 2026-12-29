/// <reference types="node" />
import { isResearchIdLookup } from '../../shared/research-knowledge';
import { changesMachine } from '../../shared/machine-change';
import { deviceChangeNotice } from '../../server/diagnosis/field-observations';
import { catalogResponse } from './catalog-response';
import { relationJsonChunks } from '../../shared/relation-json';
import { readPreviewAiStatus } from './ai-gateway';
import { recordQuestion } from './telemetry';
import { PreviewMemoryStore, previewMemoryRoute } from './memory';
import { MemoryError, summarizeReports } from '../../shared/memory-validation';
import { stats } from '../../server/knowledge/retriever';
import { loadKnowledgeSnapshot } from '../../server/knowledge/snapshot';
import { getKnowledgeCatalog } from '../../server/knowledge/catalog';
import { getCausalEdges } from '../../server/knowledge/causal';
import { readCatalogRelations } from '../../server/knowledge/relations';
import { knowledgePointsJson } from '../../server/knowledge/points';
import { DiagnosticInputError, parseDiagnosticRequest } from '../../server/diagnosis/request';
import { readCatalogFilters, type KnowledgeCatalog } from '../../shared/knowledge-catalog';
import { offlineViewIsCurrent, previewManifest, readPreviewPoints, publishedCatalog } from '../features/knowledge/view-assets';
import { runDiagnosis } from './diagnosis';
import { readCompiledCausal } from './compiled-retrieval';
import { prepareKnowledgeSnapshot } from './filesystem.mjs';

let initialization: Promise<void> | undefined;
function initialize() {
  initialization ??= prepareKnowledgeSnapshot().then(release => {
    // Retrieval prepares its search indexes on the first actual query.
    // A filtered catalog does not need to allocate the ranking index.
    loadKnowledgeSnapshot();
    release?.();
  }).catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}
const json = (payload: unknown, status = 200) => Response.json(payload, { status });
const refreshRequired = () => json({ error: '知识库已有新版本，请刷新页面后重新提问。', code: 'knowledge_version_changed' }, 409);

/** Reuse the actual catalog and local RAG without sending preview traffic to production. */
async function dispatchPreviewFetch(input: string, options: RequestInit = {}): Promise<Response> {
  options.signal?.throwIfAborted();
  const url = new URL(input, 'https://dev-preview.invalid');
  const method = options.method?.toUpperCase() ?? 'GET';
  const view = previewManifest();
  const read = method === 'GET';
  // A published lookup has one request budget. A raw offline import
  // instead has independently timed 40 s downloads, followed by local
  // validation. The cumulative time of all shards isn't a network stall.
  // An explicit caller deadline still applies to the entire operation.
  const signal = options.signal ?? (view || typeof __AGRIDX_RETRIEVAL__ !== 'undefined'
    ? AbortSignal.timeout(45_000) : new AbortController().signal);
  try {
    // The development site stores private memory locally. Neither a session list
    // nor the connection badge should initialize the full offline diagnosis engine.
    if (read && view && url.pathname === '/api/knowledge/graph-version') {
      const { kbVersion, snapshotSha256, archivedEntries, learningEntries } = view;
      return json({ kbVersion, snapshotSha256, archivedEntries, learningEntries });
    }
    if (read && view && url.pathname === '/api/knowledge/graph-points') return json(await readPreviewPoints(view, signal));
    if (read && url.pathname === '/api/knowledge/catalog') {
      let filters;
      try { filters = readCatalogFilters(url.searchParams); }
      catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return json({ error: error.message, code: 'bad_request' }, 400);
      }
      const compact = await publishedCatalog(filters, signal, view);
      if (compact) return catalogResponse(compact);
      await initialize();
      signal.throwIfAborted();
      return catalogResponse(getKnowledgeCatalog(filters));
    }
    let response: Response;
    if (url.pathname === '/api/health' && method === 'GET') {
      if (!view) await initialize();
      const aiStatus = await readPreviewAiStatus(options.signal ?? undefined);
      response = json({
        ok: true,
        ...(typeof __AGRIDX_PREVIEW_RELEASE__ === 'undefined' ? {} : __AGRIDX_PREVIEW_RELEASE__),
        environment: 'development-preview', timestamp: new Date().toISOString(),
        knowledge: view ? { chunks: view.chunks, archivedEntries: view.archivedEntries, learningEntries: view.learningEntries,
          totalEntries: view.archivedEntries + view.learningEntries } : stats(), llm: { configured: aiStatus.enabled, primary: aiStatus.provider },
        coordination: { defaultMode: aiStatus.enabled ? 'auto' : 'knowledge_only', allowExternalAi: aiStatus.enabled, configValid: true },
      });
    } else if (url.pathname === '/api/knowledge/graph-points' && method === 'GET') {
      await initialize();
      response = new Response(knowledgePointsJson(), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    } else if (url.pathname === '/api/knowledge/relations' && method === 'GET') {
      try {
        const compact = await publishedCatalog('', signal, view);
        if (!compact) await initialize();
        signal.throwIfAborted();
        const chunks = relationJsonChunks(readCatalogRelations(compact ?? getKnowledgeCatalog(), url.searchParams));
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            const chunk = chunks.next();
            if (chunk.done) controller.close();
            else controller.enqueue(encoder.encode(chunk.value));
          },
          cancel() { chunks.return(undefined); },
        });
        response = new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
      catch (error) { if (error instanceof RangeError) return json({ error: error.message, code: 'bad_request' }, 400); throw error; }
    } else if (url.pathname === '/api/knowledge/causal-edges' && method === 'GET') {
      if (!offlineViewIsCurrent()) return refreshRequired();
      const edges = typeof __AGRIDX_RETRIEVAL__ !== 'undefined'
        ? await readCompiledCausal(signal)
        : await initialize().then(() => getCausalEdges());
      signal.throwIfAborted();
      if (!offlineViewIsCurrent()) return refreshRequired();
      response = json(edges);
    } else if (url.pathname.startsWith('/api/memory')) {
      const body = options.body ? JSON.parse(String(options.body)) : {};
      response = json(previewMemoryRoute(new PreviewMemoryStore(), url.pathname, method, body));
    } else if (url.pathname === '/api/chat' && method === 'POST') {
      let body: unknown;
      try { body = JSON.parse(String(options.body ?? '')); }
      catch { return json({ error: '请求体必须为有效的 JSON 对象', code: 'bad_request' }, 400); }
      const request = parseDiagnosticRequest(body);
      if (!offlineViewIsCurrent()) return refreshRequired();
      // The raw offline preview needs no tractor archive for an isolated
      // RK lookup. Keep diagnosis, session ownership and the response on
      // the normal path. Never skip a manual load for a follow-up.
      if (typeof __AGRIDX_RETRIEVAL__ === 'undefined' && (
        request.history.length !== 1 || (body as Record<string, unknown>).sessionId !== undefined ||
        !isResearchIdLookup(request.history[0].content)
      )) await initialize();
      options.signal?.throwIfAborted();
      if (!offlineViewIsCurrent()) return refreshRequired();
      const started = performance.now();
      const question = { question: request.history.at(-1)!.content, machineType: request.machineType, brand: request.brand, model: request.model };
      try {
      const data = body as Record<string, unknown>;
      const store = data.sessionId === undefined ? undefined : new PreviewMemoryStore();
      const session = data.sessionId === undefined ? undefined : store!.session(String(data.sessionId));
      const user = request.history.at(-1)!;
      if (session) {
        if (session.revision !== data.revision) throw new MemoryError(409, 'memory_conflict', '诊断记录已更新，请重新载入后继续');
        for (const field of ['machineType', 'brand', 'model'] as const) {
          if (request[field] !== undefined && request[field] !== session.device[field]) throw new MemoryError(409, 'memory_device_changed', deviceChangeNotice(user.content, '如是同一台车，请先核对并保存档案。换车请另选或新建设备档案。'));
          request[field] = session.device[field];
        }
        if (session.messages.length && changesMachine(user.content)) throw new MemoryError(409, 'memory_device_changed', deviceChangeNotice(user.content, '这次说的是另一台车。请另选或新建设备档案，核对后再发送。'));
        if (session.messages.length) request.history = [...session.messages.map(({ role, content }) => ({ role, content })), user];
      }
      const priorReports = session ? store!.priorReports(session.deviceId, session.id, user.content) : [];
      const memory = session ? { session: { ...session, summary: summarizeReports(request.history) }, priorReports } : undefined;
      const status = await readPreviewAiStatus(options.signal ?? undefined);
      options.signal?.throwIfAborted();
      if (!offlineViewIsCurrent()) return refreshRequired();
      const payload = await runDiagnosis({ request, memory, status }, options.signal ?? undefined);
      options.signal?.throwIfAborted();
      if (!offlineViewIsCurrent()) return refreshRequired();
      if (session) {
        const { model, provider, localSummary, coordinationMessage, answerMode, fallbackReason, knowledgeChunks,
          diagnosticReply, knowledgeSources, coordination, diagnosisTrace, roleFlow } = payload;
        payload.relatedMemoryReports = priorReports;
        // Same degradation as the server route: the answer is already
        // generated, so a transient storage failure (quota, corrupt local
        // data) must not discard it. Retry once, then return the answer
        // flagged with memorySaveFailed; the client keeps its old revision
        // and runs the same recovery flow as the server path. Deterministic
        // MemoryErrors (revision conflict, record limit, device change)
        // still throw, so a cleared or deleted diagnosis is never silently
        // revived by a late answer.
        let saved = false;
        let lastAppendError: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            payload.memory = store!.appendTurn(session.id, session.revision, user.content,
              { content: payload.choices[0].message.content, model, provider, localSummary, coordinationMessage, answerMode, fallbackReason, knowledgeChunks,
                diagnosticReply, knowledgeSources, coordination, diagnosisTrace, roleFlow },
              session.messages.length ? [] : request.history.slice(0, -1));
            saved = true; break;
          } catch (error) {
            if (error instanceof MemoryError) throw error;
            lastAppendError = error;
          }
        }
        if (!saved) {
          console.error('[preview chat] memory append failed after diagnosis; returning answer without saving:', lastAppendError);
          payload.memorySaveFailed = true;
        }
      }
      response = json(payload);
        recordQuestion({ ...question, machineType: request.machineType, brand: request.brand, model: request.model,
          outcome: 'success', knowledgeChunks: payload.knowledgeChunks, latencyMs: performance.now() - started });
      } catch (error) {
        recordQuestion({ ...question, outcome: options.signal?.aborted ? 'cancelled' : 'error', knowledgeChunks: 0, latencyMs: performance.now() - started });
        throw error;
      }
    } else {
      return json({ error: '接口不存在', code: 'not_found' }, 404);
    }
    options.signal?.throwIfAborted();
    return response;
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof MemoryError) return json({ error: error.message, code: error.code }, error.status);
    if (error instanceof DiagnosticInputError) return json({ error: error.message, code: error.code }, 400);
    if (error instanceof RangeError) return json({ error: error.message, code: 'knowledge_not_found' }, 404);
    throw error;
  }
}

/** Serialize memory changes across tabs so late replies cannot revive a cleared record. */
export async function previewFetch(input: string, options: RequestInit = {}): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.locks && (input.startsWith('/api/memory') || input === '/api/chat')) {
    return navigator.locks.request('agridx-preview-memory', { signal: options.signal ?? undefined }, () => dispatchPreviewFetch(input, options));
  }
  return dispatchPreviewFetch(input, options);
}
