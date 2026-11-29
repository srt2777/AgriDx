import {createApp} from '../development-knowledge-wave9-20261129/server/app.ts';
import {createServerRuntime} from '../development-knowledge-wave9-20261129/server/runtime.ts';
import {once} from 'node:events';
import {readFileSync,writeFileSync} from 'node:fs';
process.env.MEMORY_DB_PATH=':memory:';
const server=createApp(createServerRuntime()).listen(0,'127.0.0.1');
await once(server,'listening');
const data=JSON.parse(readFileSync(new URL('./ta-maint-reviewed-candidates.json',import.meta.url))).candidates;
const normalize=s=>s.normalize('NFKC').replace(/\s/g,'');
const rows=[];
try {
  for (const e of data) {
    const valid=e.positive_question.match(/TA\d{3}/)?.[0];
    for (const model of [valid,e.negative_model]) {
      const q=e.positive_question.replace(valid,model);
      const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/chat',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({brand:e.brand,model,machineType:'拖拉机',diagnosisMode:'knowledge_only',messages:[{role:'user',content:q}]})
      });
      const d=await r.json();
      const answer=d.diagnosticReply?.understanding??'';
      const source=d.knowledgeSources?.find(x=>x.entryId===e.entry_id);
      const missing=e.expected_answer_terms.filter(t=>!normalize(answer).includes(normalize(t)));
      rows.push({id:e.entry_id,model,q,answer,source,missing,pass:r.ok&&(model===valid?source?.locator===e.locator&&!missing.length:!source)});
    }
  }
} finally {server.closeAllConnections();server.close()}
writeFileSync(new URL('./ta-live-http.json',import.meta.url),JSON.stringify(rows,null,2));
console.log(rows.map(x=>[x.id,x.model,x.pass,x.missing]));
