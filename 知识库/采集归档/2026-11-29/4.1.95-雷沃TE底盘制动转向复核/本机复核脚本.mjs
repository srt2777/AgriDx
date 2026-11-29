import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = await import(pathToFileURL(resolve('server/app.ts')).href);
const runtime = await import(pathToFileURL(resolve('server/runtime.ts')).href);
const { createApp } = app.default ?? app;
const { createServerRuntime } = runtime.default ?? runtime;
process.env.MEMORY_DB_PATH = ':memory:';
const servers = Array.from({length:3},()=>createApp(createServerRuntime()).listen(0,'127.0.0.1'));
await Promise.all(servers.map(server=>once(server,'listening')));
const manualCases = [
  ['CLUTCH-SLIP','英文手册里离合器打滑有哪些原因？',['自由行程过小','摩擦片']],
  ['REAR-MAIN-NOISE','英文手册后桥主传动噪声大有哪些原因？',['主动锥齿轮','差速器轴承']],
  ['BRAKE-WEAK','手册认为制动乏力有哪些可能原因？',['自由行程过大','摩擦片']],
  ['BRAKE-HOT','英文手册里制动器发热有什么原因？',['回位弹簧','自由行程过小']],
  ['FOUR-WHEEL-DRIVE-NOISE','实车四驱，英文手册前桥行走系异响有哪些原因？',['齿轮啮合印痕','差速器轴']],
  ['STEERING-LEAK','手册里液压转向器漏油有哪些原因？',['接合面','轴颈']],
  ['STEERING-HEAVY','英文手册里液压转向沉重有哪些原因？',['齿轮泵','钢球单向阀']],
  ['STEERING-FAILURE','英文手册里转向失灵有哪些原因？',['拉销','转向油缸']],
  ['CYLINDER-HEAD-OUTPUT','英文手册提升器油缸盖液压输出无力有哪些原因？',['锥面密封','中位']],
  ['AIR-PRESSURE-LOW','已装气制动，手册气压不足有哪些原因？',['排气阀片','安全阀']],
  ['AIR-VALVE-RESET','已装气制动，手册里断气制动阀不回位有哪些原因？',['灰尘','储气筒']],
  ['AIR-VALVE-EXHAUST','已装气制动，手册里断气制动阀不排气有哪些原因？',['挺杆','回位弹簧']],
];
const prefix='KB-LOVOL-TE-SM034-MECH-';
const results=[];
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
try {
  for (const [tag,question,must] of manualCases) {
    const variants=[
      ['雷沃','TE254',question,true],['雷沃','TE304',question,true],['雷沃','TE354',question,true],
      ['雷沃','TA854',question,false],['东风','DF354G2',question,false],
    ];
    if(tag==='FOUR-WHEEL-DRIVE-NOISE') {
      variants.push(['雷沃','TE254',question.replace('实车四驱','实车两驱'),false]);
      variants.push(['雷沃','TE254',question.replace('实车四驱，',''),'reference-only']);
    }
    if(tag.startsWith('AIR-')) {
      variants.push(['雷沃','TE254',question.replace('已装气制动','未装气制动'),false]);
    }
    for (const [brand,model,prompt,expected] of variants) {
      const id=prefix+tag;
      const input={brand,model,machineType:'拖拉机',diagnosisMode:'knowledge_only',messages:[{role:'user',content:prompt}]};
      const server=servers[results.length%servers.length];
      const response=await fetch(`http://127.0.0.1:${server.address().port}/api/chat`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
      const json=await response.json();
      const answer=json.diagnosticReply?.understanding??'';
      const references=(json.knowledgeSources??[]).filter(r=>r.entryId?.startsWith(prefix));
      const ref=references.find(r=>r.entryId===id && r.sourceId==='SRC-LOVOL-TE-SM-03-4-2015-EN');
      const missing=expected===true?must.filter(word=>!normalize(answer).includes(normalize(word))):[];
      const hasIncorrectBatchScope=!expected&&(brand!=='雷沃'||model==='TA854')&&references.length>0;
      const unknownDriveOK=ref?.applicability==='pending' && ref?.usage==='reference-only' &&
        ref?.retrieval?.referenceOnly===true && must.every(word=>!normalize(answer).includes(normalize(word)));
      const pass=response.ok && !hasIncorrectBatchScope &&
        (expected===true?!!ref&&!missing.length:expected==='reference-only'?unknownDriveOK:!ref);
      results.push({input,id,status:response.status,answer,references,expected,must:expected===true?must:[],exclude:expected==='reference-only'?must:[],missing,pass,
        allRefs:json.knowledgeSources?.map(r=>r.entryId)??[]});
    }
  }
} finally {
  for (const server of servers) {server.closeAllConnections();server.close();}
}
writeFileSync(new URL('./95-lovol-te-mech-http.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
for (const r of results.filter(r=>!r.pass)) console.log(r.id,r.input.model,r.expected,r.status,r.missing.join(','),r.allRefs.slice(0,3).join(','));
console.log(JSON.stringify({cases:results.length,failures:results.filter(r=>!r.pass).length}));
if(results.some(r=>!r.pass))process.exitCode=1;
