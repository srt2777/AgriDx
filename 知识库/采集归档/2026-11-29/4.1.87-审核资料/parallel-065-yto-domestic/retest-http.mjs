import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [repo, evidence, output] = process.argv.slice(2);
const { createApp } = await import(pathToFileURL(resolve(repo, 'server/app.ts')));
const { createServerRuntime } = await import(pathToFileURL(resolve(repo, 'server/runtime.ts')));
const items = JSON.parse(readFileSync(evidence, 'utf8')).entries;
const base = repo;
process.env.MEMORY_DB_PATH = ':memory:';
process.chdir(base);
const server = createApp(createServerRuntime()).listen(0, '127.0.0.1');
await once(server, 'listening');
const responses = [];
try {
  for (const item of items) {
    const wrong = item.wrong_model_example;
    for (const [model,q] of [
      ['LN2104', item.question],
      [wrong, item.question],
      [wrong, item.question.replaceAll('LN2104',wrong)],
    ]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/chat`, {
        method: 'POST',
        headers: {'content-type':'application/json'},
        body: JSON.stringify({brand:item.brand, model, machineType:'拖拉机', diagnosisMode:'knowledge_only', messages:[{role:'user',content:q}]}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(data));
      const answer = data.diagnosticReply?.understanding ?? '';
      const source = data.knowledgeSources?.find(x=>x.entryId===item.candidate_id);
      const missing = item.expected_terms.filter(t=>!answer.includes(t));
      const positive = model === 'LN2104';
      const scope = data.coordination?.route;
      const safeSummary = !positive || !['03','05','07','08'].some(k=>item.candidate_id.endsWith(k)) || (scope==='safe' && answer.includes('安全停机') && answer.includes('不安排试车、拆检或调压'));
      const pass = safeSummary && (positive ? !!source && source.sourceId===item.source_id && source.locator===item.locator && !missing.length : !source && !answer.includes(item.summary));
      responses.push({id:item.candidate_id,model,q,answer,scope,found:!!source,missing,details:source,pass});
    }
  }
} finally {
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  writeFileSync(output, JSON.stringify(responses,null,2)+'\n');
}
console.log(JSON.stringify({cases:responses.length,passed:responses.filter(x=>x.pass).length}));
if (responses.some(x=>!x.pass)) process.exitCode = 1;
