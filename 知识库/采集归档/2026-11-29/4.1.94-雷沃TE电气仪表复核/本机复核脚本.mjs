import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = await import(pathToFileURL(resolve('server/app.ts')).href);
const runtime = await import(pathToFileURL(resolve('server/runtime.ts')).href);
const { createApp } = app.default ?? app;
const { createServerRuntime } = runtime.default ?? runtime;
process.env.MEMORY_DB_PATH = ':memory:';
const appServers = Array.from({ length: 2 }, () => createApp(createServerRuntime()).listen(0, '127.0.0.1'));
await Promise.all(appServers.map(server => once(server, 'listening')));

const cases = [
  ['STARTER-WEAK','英文手册里起动机转动无力有哪些原因？',['碳刷','蓄电池']],
  ['STARTER-RUNS','发动机已起动，起动机还在转并有尖响，英文手册列了哪些原因？',['继电器','钥匙开关']],
  ['CHARGE-NO-OUTPUT','英文手册交流发电机完全不发电，有哪些原因？',['整流二极管','转子']],
  ['CHARGE-LOW','英文手册发电机充电不足要查哪些原因？',['滑环','皮带']],
  ['CHARGE-HIGH','手册里充电电流太高、灯泡反复烧坏是什么原因？',['调节器','电压过高']],
  ['BATTERY-DISCHARGE','英文手册蓄电池放电电流过大，内外短路原因如何区分？',['极桩','极板']],
  ['TEMP-GAUGE','手册里水温表持续指低温或高温的原因有何区别？',['断路','短路']],
  ['OIL-GAUGE','手册里机油压力表指示异常有哪些原因？',['传感器','线路']],
  ['AIR-GAUGE','原车带气压表，手册里气压表指示不正常有哪些原因？',['气压表','气管漏气']],
];
const results = [];
const normalized = s => s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
try {
  for (const [tag, question, mandatory] of cases) {
    const id = `KB-LOVOL-TE-SM034-EL-${tag}`;
    for (const [brand,model,must] of [
      ['雷沃','TE254',mandatory], ['雷沃','TE304',mandatory], ['雷沃','TE354',mandatory],
      ['雷沃','TA854',[]], ['东风','DF354G2',[]],
    ]) {
      const positive = must.length > 0;
      const input = { brand, model, machineType:'拖拉机', diagnosisMode:'knowledge_only',
        messages:[{role:'user',content:question}] };
      const server = appServers[results.length % appServers.length];
      const result = await fetch(`http://127.0.0.1:${server.address().port}/api/chat`, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input),
      });
      const json = await result.json();
      const answer = json.diagnosticReply?.understanding ?? '';
      const references = (json.knowledgeSources ?? []).filter(s => s.entryId?.startsWith('KB-LOVOL-TE-SM034-EL-'));
      const expectedReferences = references.filter(s => s.entryId === id && s.sourceId === 'SRC-LOVOL-TE-SM-03-4-2015-EN');
      const missing = must.filter(term => !normalized(answer).includes(normalized(term)));
      const pass = result.ok && (positive ? expectedReferences.length === 1 && !missing.length : references.length === 0);
      results.push({ id,input,status:result.status,references,answer,positive,must,missing,pass,support:json.diagnosticReply?.supportLevel,
        allRefs:json.knowledgeSources?.map(s=>s.entryId) ?? [] });
    }
  }
} finally {
  for (const server of appServers) {
    server.closeAllConnections();
    server.close();
  }
}
writeFileSync(new URL('./94-lovol-te-http.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
for (const r of results.filter(x=>!x.pass)) console.log(r.id,r.input.model,JSON.stringify(r.missing),r.allRefs.slice(0,4).join(','));
console.log(JSON.stringify({cases:results.length,failures:results.filter(r=>!r.pass).length}));
if(results.some(r=>!r.pass))process.exitCode=1;
