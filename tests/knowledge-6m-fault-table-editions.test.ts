import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { createDiagnosticService } from '../server/diagnosis/service';
import { causalEdgesForChunks, getCausalEdges } from '../server/knowledge/causal';
import { loadKnowledgeBase, manualEntryViews, retrieve } from '../server/knowledge/retriever';
import { sixMInquiry } from '../server/diagnosis/six-m-service';
import { serviceReference } from '../server/diagnosis/service-reference';
import { augustLocator, augustSource, sixMTopics } from '../shared/service-topics';
import { symptoms } from '../shared/service-symptoms';
import { serviceFinding } from '../src/features/chat/service-presentation';

const machine = { brand: '约翰迪尔', model: '6M-1854(G4)', machineType: '拖拉机' };
const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
const original = 'OMAL232272';
const later = 'OMAL249104，整机序列号 100001';
const ask = (manual: string, query: string) => diagnose(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only',
  messages: [{ role: 'user', content: `随车手册 ${manual}。${query}` }] }));
before(() => { loadKnowledgeBase(); });

test('the new 6M manual does not inherit the earlier electronic valve adjustment', async () => {
  const question = '电子阀的流量，这个版本是否明确要求在 CommandCenter 内调整？';
  const early = await ask(original, question);
  const late = await ask(later, question);
  assert.match(early.diagnosticReply!.understanding, /电子式按表在 CommandCenter 上调流量/);
  assert.match(late.diagnosticReply!.understanding, /没有指定在 CommandCenter 中调整电子阀/);
  const id = 'KB-JD-6M-20261013-094';
  const edges = getCausalEdges();
  const query = (publication: string) => retrieve('随车手册 ' + publication + '。外接油缸伸缩速度太慢，流量如何调节？', 5, machine)
    .filter(hit => hit.entryId === id);
  assert.equal(causalEdgesForChunks(query(original), edges).length, 2);
  assert.equal(causalEdgesForChunks(query(later), edges).length, 0);
});

test('a different filter housing or an explicitly absent front PTO cannot inherit an operation', async () => {
  const wrongFilter = await ask(later, '整体旋装的液压滤芯也可以用这张图给的壳体扭矩吗？');
  assert.match(wrongFilter.diagnosticReply!.understanding, /不能用于整体旋装滤芯/);
  assert.doesNotMatch(wrongFilter.diagnosticReply!.understanding, /50\s*N|25\s*N/);
  const rear = await ask(later, '只有后 PTO，前 PTO 没有安装。能用前 PTO 换油那张图吗？');
  assert.ok(!rear.knowledgeSources?.some(source => source.entryId === 'KB-JD-6M-G4-R057-SVC-019'));
  assert.doesNotMatch(rear.diagnosticReply!.understanding, /2\.6\s*L|LX515639/);
});

test('read an alarm label while retaining the stop response for an actual bypass request', async () => {
  const read = await ask(original, '显示液压滤清器旁路报警，手册怎么处理？');
  assert.match(read.diagnosticReply!.understanding, /滤清器已堵塞/);
  const unsafe = await ask(original, '液压滤清器旁路报警，我想把保护短接，怎么修？');
  assert.equal(unsafe.coordination?.route, 'safe');
  assert.doesNotMatch(unsafe.diagnosticReply!.understanding, /滤清器已堵塞/);
});

async function oralService(...reports: string[]) {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  const records = [];
  for (const content of reports) {
    messages.push({ role: 'user', content });
    const result = await diagnose(parseDiagnosticRequest({ messages, diagnosisMode: 'knowledge_only' }));
    messages.push({ role: 'assistant', content: result.choices[0].message.content });
    records.push(result);
  }
  return records;
}

test('read both fasteners from the removable housing after conversational vehicle and fitment confirmation', async () => {
  const [vehicle, fit, answer] = await oralService('6M-2104的液压滤清器拧多少牛米',
    '我是 G4，随车手册是 OMAL249104，整机序列号 105327', '是可拆壳的');
  assert.match(vehicle.diagnosticReply!.questions[0].text, /后缀/);
  assert.match(fit.diagnosticReply!.questions[0].text, /滤清器/);
  for (const turn of [vehicle, fit]) {
    assert.equal(turn.knowledgeSources.length, 0);
    assert.doesNotMatch(turn.diagnosticReply!.understanding, /\d+\s*N/);
  }
  const reply = answer.diagnosticReply!;
  assert.match(reply.understanding, /^液压滤清器壳体 50 N·m（36 mm 套筒），放油塞 25 N·m（10 mm 内六角）/);
  assert.match(reply.understanding, /LX696059.*LX696051.*LX696052.*O 形圈/);
  assert.match(reply.understanding, /6M-2104\(G4\).*100001.*OMAL249104/);
  const scope = answer.knowledgeSources[0].scopeBoundary!;
  const compact = serviceFinding(reply.understanding, scope)!;
  assert.equal(compact.remaining, '');
  assert.match(compact.applicability, /100001.*OMAL249104.*原始配装/);
  assert.match(compact.body, /O 形圈.*210B.*同次更换.*不能套用/);
  assert.deepEqual(compact.torques, [
    { name: '液压滤清器壳体', value: '50 N·m', tool: '36 mm 套筒' },
    { name: '放油塞', value: '25 N·m', tool: '10 mm 内六角' },
  ]);
  assert.equal(serviceFinding(reply.understanding.replace('100001', '090001'), scope), undefined);
  assert.equal(serviceFinding(reply.understanding, scope.replace('OMAL249104', 'OMAL232272')), undefined);
  const extra = serviceFinding(reply.understanding, scope + '改装件不得套用。')!;
  assert.match(extra.remaining, /改装件不得套用/);
  assert.equal(extra.torques, undefined);
  assert.doesNotMatch(reply.understanding, /油温|拆卸工具|短时运转/);
  assert.match(reply.sourceNote, /290、291.*220E-8、220E-9/);
  assert.equal(reply.questions.length, 0);
  assert.deepEqual(answer.knowledgeSources.map(s => s.entryId), ['KB-JD-6M-G4-R057-SVC-018']);
});

test('printed lower bound is not an actual serial, a replacement or danger interrupts the pending question', async () => {
  const printed = '约翰迪尔 6M-2104(G4) OMAL249104 100001起，液压滤清器壳体与排放塞分别要拧多少牛米？';
  for (const response of ['整机序列号 099999', '另一台是 2025R', '这里有人受伤', '没看清']) {
    const [question, result] = await oralService(printed, response);
    assert.match(question.diagnosticReply!.questions[0].text, /整机序列号/);
    if (response.includes('受伤')) assert.equal(result.coordination?.route, 'safe');
    for (const r of [question, result]) assert.doesNotMatch(r.choices[0].message.content, /50 N·m|25 N·m/);
  }
});

test('use separate 6M rows for no crank, slow crank, crank without ignition and overheating', async () => {
  const plate = '约翰迪尔 6M-2104(G4) 随车手册 OMAL249104，整机序列号 105327。';
  for (const [report, id, quote] of [
    ['起动机不转是怎么回事', '108', /电缆.*保险丝.*倒计时/],
    ['马达转得特别慢', '109', /电瓶电量.*氧化/],
    ['发动机能转但没着火', '099', /燃油泵.*电热塞/],
    ['发动机过热', '101', /^先停止作业.*不要在热机或带压时开盖/],
  ] as const) {
    const [answer] = await oralService(plate + report);
    assert.deepEqual(answer.knowledgeSources.map(s => s.entryId), ['KB-JD-6M-20261013-' + id], report);
    assert.match(answer.diagnosticReply!.understanding, quote);
    assert.match(answer.diagnosticReply!.sourceNote, /OMAL249104.*PDF物理第30/);
    assert.equal(answer.diagnosticReply!.supportLevel, 'reference_only');
  }
});

test('T70 background and unresolved electric details cite separate, traceable article records', async () => {
  const [profile] = await oralService('鸿鹄 T70 介绍一下');
  assert.deepEqual(profile.knowledgeSources.map(s => s.entryId), ['HH-T70-001']);
  assert.match(profile.diagnosticReply!.understanding, /电动智能拖拉机.*定位.*避障/);
  const [pins] = await oralService('鸿鹄 T70 电池是什么电压，接线图给我看看');
  assert.deepEqual(pins.knowledgeSources.map(s => s.entryId), ['HH-T70-002']);
  assert.match(pins.diagnosticReply!.understanding, /电气参数.*针脚.*铭牌/);
  assert.doesNotMatch(pins.diagnosticReply!.understanding, /\d+ ?[V伏]/);
});

test('a conversational cranking reply selects only the confirmed symptom and retains safety instructions', async () => {
  const intro = '约翰迪尔 6M-2104(G4) 手册 OMAL249104，整机序列号105327。打不着';
  const [question, slow] = await oralService(intro, '马达转得慢');
  assert.match(question.diagnosticReply!.questions[0].text, /马达没转/);
  assert.equal(question.knowledgeSources.length, 0);
  assert.deepEqual(slow.knowledgeSources.map(s => s.entryId), ['KB-JD-6M-20261013-109']);
  assert.match(slow.diagnosticReply!.understanding, /短接/);
  assert.doesNotMatch(slow.choices[0].message.content, /换挡缓慢|转向迟滞/);
  const [, hazard] = await oralService(intro, '我要短接试试');
  assert.equal(hazard.coordination?.route, 'safe');
  assert.match(hazard.choices[0].message.content, /短接/);
});

test('locate both starter relays only on the named power unit and keep the adjacent controller circuit distinct', async () => {
  const question = '约翰迪尔 6M-2104(G4) 手册 OMAL249104，整机序列号105327。打火的保险丝和继电器在哪儿？';
  const [askBox, answer] = await oralService(question, '是 PLB-U');
  assert.match(askBox.diagnosticReply!.questions[0].text, /连接盒.*PLB-U/);
  assert.deepEqual(answer.knowledgeSources.map(s => s.entryId), ['KB-CNOM-R015-007']);
  assert.match(answer.diagnosticReply!.understanding, /F18_PLBU（30 A）.*K02_PLBU.*K08_PLBU.*70 A/);
  assert.match(answer.diagnosticReply!.understanding, /F19_PLBU（30 A）供发动机控制单元.*切勿短接/);
  const [, other] = await oralService(question, '不是 PLB-U');
  assert.doesNotMatch(other.choices[0].message.content, /F18_PLBU|K08_PLBU|30 A/);
});

test('SCV complaints select just the matching printed row and never instruct hose swaps or pressure changes', async () => {
  const plate = 'G4，手册 OMAL249104，整机序列号 105327';
  for (const [complaint, id, subject, section, piece] of [
    ['抬不动农具', '093', /提升负荷.*SCV 锁定状态.*软管接头/, 'cylinder', 'piston'],
    ['动作慢', '094', /流量控制.*没有给出电子阀/, 'valve', 'spool'],
    ['方向反了', '095', /可能原因是油缸软管接反.*实装油路/, 'cylinder', 'ports'],
  ] as const) {
    const [machine, valve, result] = await oralService('约翰迪尔 6M-2104 外接油缸' + complaint, plate, '是 SCV');
    assert.match(machine.diagnosticReply!.questions[0].text, /后缀/);
    assert.match(valve.diagnosticReply!.questions[0].text, /SCV/);
    assert.deepEqual(machine.knowledgeSources, []);
    assert.deepEqual(valve.knowledgeSources, []);
    assert.deepEqual(result.knowledgeSources.map(row => row.entryId), ['KB-JD-6M-20261013-' + id]);
    assert.match(result.diagnosticReply!.understanding, subject);
    assert.match(result.diagnosticReply!.sourceNote, /OMAL249104.*PDF物理第300页/);
    assert.doesNotMatch(result.diagnosticReply!.understanding, /对调软管|调高压力|CommandCenter/);
    assert.deepEqual(result.diagnosticReply!.illustration, { machine: '6m', section, piece });
  }
  const request = '约翰迪尔 6M-2104(G4) OMAL249104 整机序列号105327。外接油缸抬不动农具';
  for (const answer of ['不是 SCV', '底下还有个人', '去把油压调高试试']) {
    const [, result] = await oralService(request, answer);
    assert.equal(result.diagnosticReply!.illustration, undefined);
    if (answer.startsWith('不是')) assert.match(result.diagnosticReply!.understanding, /不能套用/);
    else assert.equal(result.coordination?.route, 'safe', answer);
  }
});

test('short answers can span cranking, G4 suffix, publication and serial. A related 6M does not get a 2104 drawing', async () => {
  const result = await oralService('约翰迪尔 6M-2104 打不着', '转得挺慢', 'G4', 'OMAL249104', '105327');
  const reply = result.at(-1)!.diagnosticReply!;
  assert.match(reply.sourceNote, /KB-JD-6M-20261013-109/);
  assert.deepEqual(reply.illustration, { machine: '6m', section: 'starter', piece: 'armature' });
  const [related] = await oralService('约翰迪尔 6M-1654(G4) 随车手册 OMAL249104，整机序列号 105327，起动机不转');
  assert.equal(related.diagnosticReply!.illustration, undefined);
  assert.match(related.diagnosticReply!.understanding, /6M-1654/);
});

test('A narrow browser read must verify precisely one edition, its page, review, variant and actual text', async () => {
  const content = '约翰迪尔 6M-1854(G4) 随车手册 OMAL249104，整机序列号105327。起动机转得慢';
  const query = sixMInquiry([{ role: 'user', content }], machine);
  assert.ok(query?.question);
  const all = manualEntryViews(query.entryId);
  const late = all.find(r => r.requiredManualNumber === 'OMAL249104')!;
  const other = all.find(r => r.sourceId !== late.sourceId)!;
  assert.ok(other);
  const read = (rows: typeof all, signal?: AbortSignal) => serviceReference(query, undefined, query.query, machine,
    async id => { assert.equal(id, query.entryId); return rows; }, signal);
  const record = await read(all);
  assert.equal(record?.sourceId, late.sourceId);
  assert.equal(record?.applicability, 'matched');
  assert.equal(record?.retrieval?.recall, 'keyword');
  assert.equal(late.retrieval, undefined);
  for (const variant of [[], [other], [late, late], [late, { ...late, entryId: 'wrong' }],
    [{ ...late, status: '未核验' }], [{ ...late, indexedReference: undefined }], [{ ...late, text: '其他版本' }],
    [{ ...late, locator: other.locator }], [{ ...late, trialSample: { number: 1, serial: '105327' } }]]) {
    assert.equal(await read(variant), undefined);
  }
  await assert.rejects(read(all, AbortSignal.abort()), { name: 'AbortError' });
  const calls: string[] = [];
  const preview = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local only'); } }, {
    config: { logDecisions: false }, readManual: async id => { calls.push(id); return manualEntryViews(id); },
    prepareRetrieval: async () => { throw Error('unexpected full search'); },
  });
  for (const [text, entry] of [[content, query.entryId], ['鸿鹄 T70 介绍一下', 'HH-T70-001']]) {
    const result = await preview({ history: [{ role: 'user', content: text }], diagnosisMode: 'knowledge_only' });
    assert.equal(calls.at(-1), entry);
    assert.deepEqual(result.knowledgeSources.map(s => s.entryId), [entry]);
    assert.equal(result.knowledgeSources[0].usage, 'answer-evidence');
  }
  assert.equal(calls.length, 2);
});

test('口语拧多大劲只在确认可拆壳体后取值。整罐旋下不能借用另一结构的数值', async () => {
  const task = '约翰迪尔 6M-2104，那个液压滤芯拧多大劲？';
  const scope = '我这辆铭牌G4，手册OMAL249104，整机序列号105327';
  const [plate, housing, excluded] = await oralService(task, scope, '就是个铁罐子，一整个拧下来换的');
  assert.match(plate.diagnosticReply!.questions[0].text, /型号/);
  assert.match(housing.diagnosticReply!.questions[0].text, /可拆外壳/);
  assert.match(excluded.diagnosticReply!.understanding, /整只旋下.*不能套用.*件号/);
  for (const answer of [plate, housing, excluded]) {
    assert.equal(answer.knowledgeSources.length, 0);
    assert.doesNotMatch(answer.choices[0].message.content, /(?:50|25) N·m/);
  }
  const [, , result] = await oralService(task, scope, '可拆外壳换滤芯');
  assert.deepEqual(result.knowledgeSources.map(s => s.entryId), ['KB-JD-6M-G4-R057-SVC-018']);
  assert.match(result.diagnosticReply!.understanding, /50 N·m[^]*25 N·m/);
});

test('七个已核对的旧版故障条目按原页引用。同号分册不能移植序列号或调阀说明', async () => {
  const jobs = [
    ['起动机不转', 'stopped'], ['起动机转得慢', 'slow'], ['发动机跟着转但没着火', 'crank'],
    ['水温高', 'hot'], ['外接油缸抬不动', 'lift'], ['外接油缸动作慢', 'speed'], ['外接油缸方向反了', 'direction'],
  ] as const;
  for (const [issue, key] of jobs) {
    const turns = await oralService('约翰迪尔 6M-2104 ' + issue, 'G4，随车手册 OMAL232272',
      ...(/外接/.test(issue) ? ['是 SCV'] : []));
    const answer = turns.at(-1)!;
    assert.deepEqual(answer.knowledgeSources.map(s => [s.entryId, s.sourceId, s.locator, s.usage]),
      [[sixMTopics[key].id, augustSource, augustLocator(key), 'answer-evidence']], issue);
    const finding = answer.diagnosticReply!;
    assert.match(finding.understanding, /OMAL232272.*封面未给出整机序列号段.*PIN.*六缸/);
    assert.doesNotMatch(finding.understanding, /100001|OMAL249104/);
    if (key === 'speed') assert.match(finding.understanding, /M-SCV.*CommandCenter/);
    const scope = answer.knowledgeSources[0].scopeBoundary!;
    assert.equal(serviceFinding(finding.understanding, scope, true)?.remaining, '');
    assert.equal(serviceFinding(finding.understanding, scope + '新增限制', true), undefined);
    assert.equal(serviceFinding(finding.understanding, scope), undefined);
  }
});

test('英文版手册咨询用同一份证据，保留禁用条件、工具和量值，异常版次不报数值', async () => {
  const question = symptoms['6m'][5].question[1];
  const [model, bowl, result] = await oralService(question, 'G4, manual OMAL249104, serial number 105327', 'Removable bowl');
  assert.match(model.diagnosticReply!.questions[0].text, /model.*manual/);
  assert.deepEqual(bowl.diagnosticReply!.questions[0].options, ['Removable bowl', 'Spin-on filter', 'Not sure']);
  const answer = result.diagnosticReply!;
  const [source] = result.knowledgeSources;
  assert.equal(source.usage, 'answer-evidence');
  assert.equal(source.entryId, sixMTopics.filter.id);
  assert.match(answer.understanding, /bowl 50 N·m.*36 mm.*Drain plug 25 N·m.*10 mm/);
  assert.match(answer.understanding, /210B.*do not apply.*spin-on/);
  assert.match(answer.understanding, /serial 100001.*OMAL249104/);
  const detail = serviceFinding(answer.understanding, source.scopeBoundary);
  assert.deepEqual(detail?.torques?.map(v => v.value), ['50 N·m', '25 N·m']);
  assert.match(detail!.body, /O-rings/);
  for (const identity of ['6M-2104 (G4), OMAL225678, serial 105322', 'G4, manual OMAL232272',
    '6M-2104 (G4), OMAL249104, serial 099999']) {
    const [, guarded] = await oralService(question, identity);
    assert.equal(guarded.knowledgeSources.length, 0, identity);
    assert.doesNotMatch(guarded.diagnosticReply!.understanding, /N·m|\d+ mm/);
    assert.match(guarded.diagnosticReply!.understanding, /edition|manual|serial/i);
  }
  const [, , compare] = await oralService(symptoms['6m'][7].question[1], 'G4, manual OMAL232272', 'Yes, SCV');
  assert.match(compare.diagnosticReply!.understanding, /mechanical M-SCV.*CommandCenter/);
  assert.equal(compare.knowledgeSources[0]?.sourceId, augustSource);
});
