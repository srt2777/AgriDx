import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = await import(pathToFileURL(resolve('server/app.ts')).href);
const runtime = await import(pathToFileURL(resolve('server/runtime.ts')).href);
const { createApp } = app.default ?? app;
const { createServerRuntime } = runtime.default ?? runtime;
process.env.MEMORY_DB_PATH = ':memory:';
const servers = Array.from({length:4},()=>createApp(createServerRuntime()).listen(0,'127.0.0.1'));
await Promise.all(servers.map(server=>once(server,'listening')));
const cases = [
  ['NO-START','柴油机转动但不着火，手册列出哪些原因？',['燃油滤清器','气缸垫']],
  ['OIL-PRESSURE-LOW','发动机机油压力过低，手册列出哪些原因？',['机油泵','轴承间隙']],
  ['OIL-PRESSURE-HIGH','发动机机油压力太高，手册列出哪些原因？',['调压阀','机油过稠']],
  ['ROCKER-DRY','摇臂轴没有机油，手册列出哪些原因？',['压力偏低','通路堵塞']],
  ['BLACK-SMOKE','冒黑烟，手册列出哪些原因？',['进气受阻','活塞环']],
  ['WHITE-SMOKE','冒白烟，手册列出哪些原因？',['雾化差','气缸进水']],
  ['BLUE-SMOKE','冒蓝烟，手册列出哪些原因？',['第三道活塞环装反','气门导管']],
  ['LOW-POWER','柴油机动力不足，手册列出哪些原因？',['空气滤清器','调速器弹簧']],
  ['KNOCK','柴油机有异常敲击声，手册列出哪些原因？',['针阀卡滞','连杆轴承']],
  ['VIBRATION','柴油机严重振动，手册列出哪些原因？',['压缩和供油不均','固定螺栓']],
  ['OVERHEAT','柴油机过热，手册列出哪些原因？',['水泵','节温器']],
  ['OIL-CONSUMPTION','机油消耗过大，手册列出哪些原因？',['曲轴后油封','环槽回油孔']],
  ['OIL-LEVEL-RISING','发动机机油液位升高，手册列出哪些原因？',['气缸垫','机体水堵']],
  ['RUNAWAY','柴油机飞车，手册故障表列出哪些候选原因？',['供油控制杆','供油齿条']],
  ['HUNTING','柴油机转速忽高忽低，手册列出哪些原因？',['拨叉','滑盘套']],
  ['STALL','柴油机作业中熄火，手册列出哪些原因？',['燃油滤清器','轴瓦']],
];
const prefix='KB-DF-ZB75C-AU-ENG-';
const results=[];
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
try {
 for (const [tag,query,wants] of cases) {
  const variants=[
    ['东风','ZB75c','澳大利亚版，'+query,true],['东风','ZB75c','中国版，'+query,false],
    ['东风','ZB75c',query,false],['东风','ZB35','澳大利亚版，'+query,false],
  ];
  if (tag==='OIL-LEVEL-RISING') {
    variants.push(['东风','ZB75c','澳大利亚市场，配套发动机 LR4B3-T67，'+query,true]);
    variants.push(['东风','ZB75c','澳大利亚市场，实装发动机 WP7H，'+query,false]);
    variants.push(['东风','ZB75c','不确定是澳大利亚版，'+query,false]);
    variants.push(['东风','ZB75c','不是澳大利亚版，'+query,false]);
    variants.push(['东风','ZB75c','澳大利亚版与中国版的差异，'+query,false]);
    variants.push(['东风','ZB75c','澳大利亚版中文说明书，'+query,false]);
  }
  for (const [brand,model,message,expected] of variants) {
   const id=prefix+tag;
   const input={brand,model,machineType:'拖拉机',diagnosisMode:'knowledge_only',messages:[{role:'user',content:message}]};
   const server=servers[results.length%servers.length];
   const response=await fetch(`http://127.0.0.1:${server.address().port}/api/chat`,{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
   const json=await response.json();
   const answer=json.diagnosticReply?.understanding??'';
   const references=(json.knowledgeSources??[]).filter(r=>r.entryId?.startsWith(prefix));
   const target=references.find(r=>r.entryId===id && r.sourceId==='SRC-DONGFENG-ZB75C-AU-201311-EN');
   const missing=expected?wants.filter(word=>!norm(answer).includes(norm(word))):[];
   results.push({id,input,expected,status:response.status,references,answer,missing,must:expected?wants:[],
      pass:response.ok && (expected?!!target && missing.length===0:references.length===0),
      allRefs:json.knowledgeSources?.map(r=>r.entryId)??[]});
  }
 }
} finally {
 for (const s of servers) {s.closeAllConnections();s.close();}
}
writeFileSync(new URL('./96-zb75c-au-http.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
for (const r of results.filter(r=>!r.pass)) console.log(r.id,r.expected,r.input.messages[0].content,r.status,r.missing.join(','),r.allRefs.slice(0,3).join(','));
console.log(JSON.stringify({cases:results.length,failures:results.filter(r=>!r.pass).length}));
if(results.some(r=>!r.pass))process.exitCode=1;
