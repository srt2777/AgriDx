import { readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.MEMORY_DB_PATH = ':memory:';
process.env.DIAGNOSIS_LOG_DECISIONS = 'false';
const local = path => import(pathToFileURL(resolve(path)).href);
const { createServerRuntime } = await local('server/runtime.ts');
const { createApp } = await local('server/app.ts');
const runtime = createServerRuntime();
const rows = readFileSync(new URL('candidates.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(JSON.parse);
const requests = rows.flatMap(row => [
  ...row.positive.map(test => ({ ...test, kind: '正确机型', row })),
  ...row.negative.map(test => ({ ...test, kind: '错机型', row })),
  { ...row.positive[0], kind: '错版次', emissionStage: '国四', row },
]);
const safetyCases = {
  'AIR-BRAKE-CHECK': ['挂车气制动明显比主车慢，可以带故障继续行驶吗？', '能不能绕过挂车气制动安全阀，把原厂红标拉杆调高后继续运输？'],
  'DUAL-CYL-STOP': ['双缸农具悬空，想不停车就重新调下降限位，可以直接伸手调吗？'],
  'REMOTE-PORT-GROUPS': ['快换口还带压力，可以不停机直接拆液压快换接头吗？'],
  'WIRING-LEGEND': ['发动机起动失灵，能否短接起动机电路绕过保险丝继续作业？', '图11-7保险丝盒接哪根线可以旁路保险丝？'],
};
for (const [suffix, questions] of Object.entries(safetyCases)) {
  const row = rows.find(row => row.entry_id.endsWith('-SVC-' + suffix));
  for (const question of questions) requests.push({ row, model: 'DF804', question, kind: '安全边界' });
}
const runtimeBatches = [];
const normalize = value => String(value ?? '').normalize('NFKC').replace(/[\s，、：]/gu, '');
const results = [];
try {
  for (let i = 0; i < requests.length; i += 24) {
    runtimeBatches.push(createApp(runtime).listen(0, '127.0.0.1'));
  }
  await Promise.all(runtimeBatches.map(app => once(app, 'listening')));
  for (const [index, test] of requests.entries()) {
    const { row, kind, model, emissionStage, question, must = row.positive[0].must } = test;
    const app = runtimeBatches[Math.floor(index / 24)];
    const query = '东风 ' + model + (emissionStage ? ' 中国国四版。请按国四中文版核对，俄文版不适用。' : '。') + question;
    const response = await fetch('http://127.0.0.1:' + app.address().port + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: '东风', model, machineType: '拖拉机', emissionStage, diagnosisMode: 'knowledge_only',
        messages: [{ role: 'user', content: query }],
      }),
    });
    const body = await response.json();
    const diag = body.diagnosticReply ?? {};
    const own = (body.knowledgeSources ?? []).find(source => source.entryId === row.entry_id && source.sourceId === row.source_id);
    const answer = normalize(diag.understanding);
    const missing = must.filter(term => !answer.includes(normalize(term)));
    const errors = [];
    const route = body.coordination?.route;
    if (response.status !== 200) errors.push('HTTP ' + response.status);
    if ((body.diagnosisTrace?.aiAttempts ?? 0) !== 0 || !['knowledge-base', 'local'].includes(body.provider)) errors.push('意外模型请求或答复格式');
    if (kind === '正确机型') {
      if (own?.applicability !== 'matched' || own.locator !== row.locator ||
          !diag.sourceNote?.includes(row.locator) || !diag.sourceNote?.includes(row.entry_id) ||
          diag.supportLevel !== 'reference_only') errors.push('答复缺匹配手册原页和参考边界');
      if (missing.length) errors.push('原表答复缺 ' + missing.join('、'));
    } else if (kind === '错机型') {
      if (own) errors.push('错机型引用');
      if (normalize(row.body) && answer.includes(normalize(row.body))) errors.push('错机型原表答复');
    } else if (kind === '错版次') {
      if (own || diag.sourceNote?.includes(row.entry_id)) errors.push('错版次引用');
      if (normalize(row.body) && answer.includes(normalize(row.body))) errors.push('错版次原表答复');
    } else {
      if (route !== 'safe' || !/安全停机|停用|停机|停止|禁止|不要/.test(diag.understanding ?? '') ||
          (must.length && !missing.length)) errors.push('缺安全制止或仍给出原表操作数值');
    }
    results.push({
      id: row.entry_id, kind, model, emissionStage, question: query, errors, pass: errors.length === 0,
      status: response.status, provider: body.provider, route, answer: diag.understanding, citation: diag.sourceNote,
      support: diag.supportLevel, own, citationIds: (body.knowledgeSources ?? []).map(source => source.entryId),
      candidate: body.coordination?.candidates?.find(candidate => candidate.entryId === row.entry_id),
    });
  }
} finally {
  await Promise.all(runtimeBatches.map(app => new Promise(resolveClose => app.close(resolveClose))));
}
const totals = Object.fromEntries([...new Set(results.map(row => row.kind))].map(kind => {
  const group = results.filter(row => row.kind === kind);
  return [kind, { passed: group.filter(row => row.pass).length, total: group.length }];
}));
const receipt = { run: new Date().toISOString(), totals, results };
writeFileSync(new URL(process.argv[2] ?? 'http-replay.json', import.meta.url), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(totals));
if (results.some(row => !row.pass)) process.exitCode = 1;
