// The real Node service shares its published catalog snapshot. It never
// imports answers, data, storage or an index from the preview runtime.
import { loadKnowledgeBase } from '../../server/knowledge/retriever';
import { createDiagnosticService } from '../../server/diagnosis/service';
import { parseDiagnosticRequest } from '../../server/diagnosis/request';

export async function offlineAnswers(requests: readonly unknown[]) {
  const provider = { hasAnyConfigured: () => false, chat: async () => { throw new Error('Must not call an external model'); } };
  loadKnowledgeBase();
  const diagnose = createDiagnosticService(provider);
  const expected = [];
  for (const body of requests) {
    expected.push(await diagnose({ ...parseDiagnosticRequest(body), diagnosisMode: 'knowledge_only' }));
  }
  return expected;
}
