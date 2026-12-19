import { prepareCompiledTurn } from './compiled-retrieval';
import { relatedCardLinks } from '../../shared/card-reference';
import { previewTractorCards } from './reference-cards';
import { requestLiterature } from '../features/knowledge/literature-api';
import { createDiagnosticService } from '../../server/diagnosis/service';
import { renderDiagnosticReply } from '../../server/diagnosis/reply';
import type { ChatResponse } from '../../shared/chat';
import type { SessionDetail, PriorDeviceReport } from '../../shared/memory';
import { previewAiProvider, type PreviewAiStatus } from './ai-gateway';
import type { DiagnosticRequest } from '../../server/diagnosis/request';

export interface PreviewDiagnosis {
  request: DiagnosticRequest;
  memory?: { session: SessionDetail; priorReports: PriorDeviceReport[] };
  status: PreviewAiStatus;
}

/** Reuse canonical retrieval, coordination and output checks with a same-origin AI proxy. */
export async function runDiagnosis({ request, memory, status }: PreviewDiagnosis, signal?: AbortSignal): Promise<ChatResponse> {
  const service = createDiagnosticService(previewAiProvider(status, signal), {
    config: { logDecisions: false },
    cardArchive: previewTractorCards,
    prepareRetrieval: typeof __AGRIDX_RETRIEVAL__ === 'undefined' ? undefined : prepareCompiledTurn,
    literatureSearch: (params, signal) => requestLiterature(params, signal ?? new AbortController().signal),
  });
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
