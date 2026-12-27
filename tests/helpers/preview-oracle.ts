// Compare with the normal offline service in a clean process. Release the
// full ranking index before loading both catalog implementations.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadKnowledgeBase } from '../../server/knowledge/retriever';
import { createDiagnosticService } from '../../server/diagnosis/service';
import { parseDiagnosticRequest } from '../../server/diagnosis/request';

const requests = JSON.parse(readFileSync(0, 'utf8'));
const provider = { hasAnyConfigured: () => false, chat: async () => { throw new Error('Must not call an external model'); } };
loadKnowledgeBase();
const diagnose = createDiagnosticService(provider);
const expected = [];
for (const body of requests) {
  expected.push(await diagnose({ ...parseDiagnosticRequest(body), diagnosisMode: 'knowledge_only' }));
}
writeFileSync(path.join(process.argv[2], 'server-answers.json'), JSON.stringify(expected), { flag: 'wx' });
