import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const app = await import(pathToFileURL(resolve('server/app.ts')).href);
const runtime = await import(pathToFileURL(resolve('server/runtime.ts')).href);
const { createApp } = app.default ?? app;
const { createServerRuntime } = runtime.default ?? runtime;
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';

process.env.MEMORY_DB_PATH = ':memory:';
const server = createApp(createServerRuntime()).listen(0, '127.0.0.1');
await once(server, 'listening');
const cases = [
  ['NEUTRAL-HOLD', '提升分配器中位，悬挂机具逐渐下沉，手册图上闭锁油路怎么核对？', ['下降口 M','油缸进油单向阀']],
  ['RAISE-BYPASS', '主阀已在提升位但农具不升，提升分配器的回油和进缸路径怎么核对？', ['回油阀','油缸进油单向阀']],
  ['LOWER-PATH', '提升分配器的主控制阀在下降位，但悬挂机具仍然不下降，手册图上下降油路怎么核对？', ['下降速度控制阀','E 和 F']],
  ['PUMP-IDENTITY', '原厂的提升泵和低压控制泵分别是什么型号？', ['CBT-F430-AFXR','CBT-F410-AFXL']],
];
const prefix = 'KB-YTO-HYD2015-';
const normalized = s => s.normalize('NFKC').replace(/\s/g, '');
const logs = [];
try {
  for (const [tag, question, must] of cases) {
    const id = prefix + tag;
    const variants = [['东方红','1604',true], ['东方红','1804',tag === 'PUMP-IDENTITY'], ['东方红','LF1504',false], ['潍柴雷沃','1604',false]];
    for (const [brand, model, expect] of variants) {
      const input = {brand, model, machineType:'拖拉机', diagnosisMode:'knowledge_only',
        messages:[{role:'user',content:question}]};
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/chat',
        {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      const reply = await response.json();
      const diagnosticReply = reply.diagnosticReply;
      const answer = [diagnosticReply?.understanding, ...((diagnosticReply?.suggestions ?? []).map(x => x.text)), ...((diagnosticReply?.causes ?? []).map(x => x.text))].filter(Boolean).join('\n');
      const references = (reply.knowledgeSources ?? []).filter(r => r.entryId?.startsWith(prefix));
      const has = references.some(r => r.entryId === id);
      const missing = expect ? must.filter(term => !normalized(answer).includes(normalized(term))) : [];
      logs.push({id,input,status:response.status,expect,references,allReferences:reply.knowledgeSources?.map(r=>r.entryId),answer,missing,must:expect?must:[],
        pass:response.ok && (expect ? has && !missing.length : !has && (brand === '东方红' && model === '1804' ? references.every(r => r.entryId === prefix + 'PUMP-IDENTITY') : !references.length))});
    }
  }
} finally {
  server.closeAllConnections();
  server.close();
}
writeFileSync(new URL('./93-yto-hyd-http.json',import.meta.url),JSON.stringify(logs,null,2)+'\n');
for (const r of logs.filter(r => !r.pass)) console.log(r.id,r.input.brand,r.input.model,r.missing,r.allReferences?.slice(0,5));
console.log(JSON.stringify({cases:logs.length,failures:logs.filter(r=>!r.pass).length}));
if (logs.some(r => !r.pass)) process.exitCode = 1;
