/// <reference types="node" />
import { catalogJsonParts } from '../../shared/catalog-json';
import { relationJsonChunks } from '../../shared/relation-json';
import { relatedCardLinks } from '../../shared/card-reference';
import { previewTractorCards } from './reference-cards';
import { requestLiterature } from '../features/knowledge/literature-api';
import { createDiagnosticService } from '../../server/diagnosis/service';
import { previewAiProvider, readPreviewAiStatus } from './ai-gateway';
import { recordQuestion } from './telemetry';
import { PreviewMemoryStore, previewMemoryRoute } from './memory';
import { MemoryError, summarizeReports } from '../../shared/memory-validation';
import { stats } from '../../server/knowledge/retriever';
import { loadKnowledgeSnapshot } from '../../server/knowledge/snapshot';
import { getKnowledgeCatalog } from '../../server/knowledge/catalog';
import { getCausalEdges } from '../../server/knowledge/causal';
import { readCatalogRelations } from '../../server/knowledge/relations';
import { knowledgePointsJson } from '../../server/knowledge/points';
import { renderDiagnosticReply } from '../../server/diagnosis/reply';
import { DiagnosticInputError, parseDiagnosticRequest, type DiagnosticRequest } from '../../server/diagnosis/request';
import type { ChatResponse } from '../../shared/chat';
import type { SessionDetail, PriorDeviceReport } from '../../shared/memory';
import { CATALOG_FILTER_KEYS, validCatalogCondition, type CatalogFilters, type KnowledgeCatalog } from '../../shared/knowledge-catalog';
import { previewManifest, readPreviewPoints, publishedCatalog } from '../features/knowledge/view-assets';
import { prepareKnowledgeSnapshot } from './filesystem.mjs';

let initialization: Promise<void> | undefined;
/** Reuse canonical retrieval, coordination and output checks with a same-origin AI proxy. */
async function diagnose(request: DiagnosticRequest, memory?: { session: SessionDetail; priorReports: PriorDeviceReport[] }, signal?: AbortSignal): Promise<ChatResponse> {
  const status = await readPreviewAiStatus(signal);
  const service = createDiagnosticService(previewAiProvider(status, signal), { config: { logDecisions: false }, cardArchive: previewTractorCards, literatureSearch: (params, signal) => requestLiterature(params, signal ?? new AbortController().signal) });
  const payload = await service(status.enabled ? request : { ...request, diagnosisMode: 'knowledge_only' }, memory, signal);
  signal?.throwIfAborted();
  if (!status.enabled && payload.diagnosticReply) {
    payload.diagnosticReply.understanding += '当前为仅本地检索的开发预览，本次没有调用外部 AI。';
    const content = renderDiagnosticReply(payload.diagnosticReply) + relatedCardLinks(payload.knowledgeSources);
    payload.choices[0].message.content = content;
    payload.localSummary = content;
  }
  return payload;
}

function initialize() {
  initialization ??= prepareKnowledgeSnapshot().then(() => {
    // Retrieval prepares its search indexes on the first actual query.
    // A filtered catalog does not need to allocate the ranking index.
    loadKnowledgeSnapshot();
  }).catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}
const json = (payload: unknown, status = 200) => Response.json(payload, { status });

// Every selection shares the immutable brand tree of its snapshot. Keep its UTF-8
// bytes once, keyed by that tree so a reloaded snapshot always gets fresh data.
const encodedBrandTrees = new WeakMap<KnowledgeCatalog['brands'], Blob>();

function catalogResponse(catalog: KnowledgeCatalog): Response {
  let tree = encodedBrandTrees.get(catalog.brands);
  if (!tree) {
    tree = new Blob([JSON.stringify(catalog.brands)]);
    encodedBrandTrees.set(catalog.brands, tree);
  }
  return new Response(new Blob(catalogJsonParts(catalog, tree), { type: 'application/json' }));
}

/** Reuse the actual catalog and local RAG without sending preview traffic to production. */
async function dispatchPreviewFetch(input: string, options: RequestInit = {}): Promise<Response> {
  options.signal?.throwIfAborted();
  const url = new URL(input, 'https://dev-preview.invalid');
  const method = options.method?.toUpperCase() ?? 'GET';
  const view = previewManifest();
  const read = method === 'GET';
  const signal = options.signal ?? AbortSignal.timeout(45_000);
  try {
    // The development site stores private memory locally. Neither a session list
    // nor the connection badge should initialize the full offline diagnosis engine.
    if (read && view && url.pathname === '/api/knowledge/graph-version') {
      const { kbVersion, snapshotSha256, archivedEntries, learningEntries } = view;
      return json({ kbVersion, snapshotSha256, archivedEntries, learningEntries });
    }
    if (read && view && url.pathname === '/api/knowledge/graph-points') return json(await readPreviewPoints(view, signal));
    if (read && view && url.pathname === '/api/knowledge/catalog') {
      const compact = await publishedCatalog(url.search, signal);
      if (compact) return catalogResponse(compact);
    }
    const lightweight = url.pathname.startsWith('/api/memory') || (read && view && url.pathname === '/api/health');
    if (!lightweight) await initialize();
    options.signal?.throwIfAborted();
    let response: Response;
    if (url.pathname === '/api/health' && method === 'GET') {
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
      response = new Response(knowledgePointsJson(), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    } else if (url.pathname === '/api/knowledge/relations' && method === 'GET') {
      try {
        const chunks = relationJsonChunks(readCatalogRelations(getKnowledgeCatalog(), url.searchParams));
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
      response = json(getCausalEdges());
    } else if (url.pathname === '/api/knowledge/catalog' && method === 'GET') {
      const filters: CatalogFilters = {};
      for (const key of CATALOG_FILTER_KEYS) {
        const values = url.searchParams.getAll(key);
        if (values.length > 1 || (values.length && (!values[0].trim() || values[0].length > 100))) {
          return json({ error: '目录筛选须为非空文本（各上限100字符）', code: 'bad_request' }, 400);
        }
        if (values.length) {
          if (!validCatalogCondition(key, values[0].trim())) return json({ error: '配置或排放筛选值无效', code: 'bad_request' }, 400);
          Object.assign(filters, { [key]: values[0].trim() });
        }
      }
      if ((filters.model && !filters.brand) || (filters.component && !filters.model) || (filters.part && !filters.component)) {
        return json({ error: '请依次选择品牌、完整型号、组件和零部件', code: 'bad_request' }, 400);
      }
      response = catalogResponse(getKnowledgeCatalog(filters));
    } else if (url.pathname.startsWith('/api/memory')) {
      const body = options.body ? JSON.parse(String(options.body)) : {};
      response = json(previewMemoryRoute(new PreviewMemoryStore(), url.pathname, method, body));
    } else if (url.pathname === '/api/chat' && method === 'POST') {
      let body: unknown;
      try { body = JSON.parse(String(options.body ?? '')); }
      catch { return json({ error: '请求体必须为有效的 JSON 对象', code: 'bad_request' }, 400); }
      const request = parseDiagnosticRequest(body);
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
          if (request[field] !== undefined && request[field] !== session.device[field]) throw new MemoryError(409, 'memory_device_changed', '请先保存设备档案或新建诊断');
          request[field] = session.device[field];
        }
        if (session.messages.length && /换一台|另一台|另外一台|现在换成/.test(user.content)) throw new MemoryError(409, 'memory_device_changed', '请为另一台设备新建诊断');
        if (session.messages.length) request.history = [...session.messages.map(({ role, content }) => ({ role, content })), user];
      }
      const priorReports = session ? store!.priorReports(session.deviceId, session.id, user.content) : [];
      const payload = await diagnose(request, session ? { session: { ...session, summary: summarizeReports(request.history) }, priorReports } : undefined, options.signal ?? undefined);
      options.signal?.throwIfAborted();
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
