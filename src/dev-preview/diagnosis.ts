import { prepareCompiledTurn, prepareFaultTables, readCompiledManual } from './compiled-retrieval';
import { previewTractorCards } from './reference-cards';
import { requestLiterature } from '../features/knowledge/literature-api';
import { createDiagnosticService } from '../../server/diagnosis/service';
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
    readManual: typeof __AGRIDX_RETRIEVAL__ === 'undefined' ? undefined : readCompiledManual,
    prepareFaultTables: typeof __AGRIDX_RETRIEVAL__ === 'undefined' ? undefined : prepareFaultTables,
    prepareRetrieval: typeof __AGRIDX_RETRIEVAL__ === 'undefined' ? undefined : prepareCompiledTurn,
    literatureSearch: (params, signal) => requestLiterature(params, signal ?? new AbortController().signal),
  });
  const payload = await service(status.enabled ? request : { ...request, diagnosisMode: 'knowledge_only' }, memory, signal);
  signal?.throwIfAborted();
  // The local provider and coordination fields disclose the route in
  // the UI. Keep the actual answer identical to the server's local answer.
  return payload;
}
