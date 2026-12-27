import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { evidenceEditions } from '../server/knowledge/types';
import { formatForPrompt, loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveDiagnosticContext } from '../server/knowledge/conversation';
import { resolveScope } from '../server/knowledge/scope';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';

before(() => { loadKnowledgeBase(); });

test('Deere independent link suspension identifies the equipped front axle', () => {
  const machine = { brand: '约翰迪尔', model: '8530', machineType: '拖拉机' };
  assert.equal(resolveScope('实车装有独立连杆悬挂。', machine).frontAxleSuspension, true);
  assert.equal(resolveScope('Equipped with independent link suspension.', machine).frontAxleSuspension, true);
  assert.equal(resolveScope('实车未装独立连杆悬挂。', machine).frontAxleSuspension, false);
});

test('JD5 speed table separates gear labels from model names and cites the specified drive', async () => {
  const machine = { brand: '约翰迪尔', model: 'JD5-804-2', machineType: '拖拉机' };
  const query = '随车手册 OMSJ16405 E5。实车是机械前轮驱动，驾驶室，后轮轮胎 15.5-38。规格表的前进B3挡理论车速是多少？';
  assert.equal(resolveScope(query, machine).identityConflict, false);
  assert.equal(resolveScope(query + ' 另一台型号 B3。', machine).identityConflict, true);
  assert.deepEqual(resolveScope('实车是 MFWD。', machine).driveConfigurations, ['4WD']);
  assert.deepEqual(resolveScope('实车装有翻车防护架。', machine).configurations, ['ROPS']);
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const correct = await ask(query);
  const entry = /KB-JD-OMSJ16405-E5-P203-G50/;
  assert.match(correct.understanding, /2300 转\/分.*8\.0 km\/h/);
  assert.match(correct.sourceNote ?? '', entry);
  assert.match(correct.sourceNote ?? '', /PDF物理第203页，印刷第125-9页/);
  assert.match(correct.sourceNote ?? '', /PDF物理第202页，印刷第125-8页/);
  for (const wrong of [query.replace('机械前轮驱动', '两轮驱动'), query.replace('驾驶室', '翻车防护架'),
    query.replace('E5', 'Z8'), query.replace('15.5-38', '16.9-30')]) {
    assert.doesNotMatch((await ask(wrong)).sourceNote ?? '', entry, wrong);
  }
});

test('JD5 fastener questions keep the original figure and coating code apart from vehicle models', async () => {
  const machine = { brand: '约翰迪尔', model: 'JD5-750-1', machineType: '拖拉机' };
  const header = '随车手册 OMSJ16405 E5。';
  const diagram = 'TS1670 原图的等级10.9识别标记是什么？';
  const coating = '公制扭矩表的干式列，JDM F13E 涂层的尺寸条件是什么？';
  for (const question of [diagram, coating]) {
    assert.equal(resolveScope(header + question, machine).identityConflict, false);
  }
  assert.equal(resolveScope('另外一台机型是 TS1670。', machine).identityConflict, true);
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const figure = await ask(header + diagram);
  assert.match(figure.understanding, /六角头和侧视标出 10\.9/);
  assert.match(figure.sourceNote ?? '', /KB-JD-OMSJ16405-E5-P204-F04/);
  const finish = await ask(header + coating);
  assert.match(finish.understanding, /M6 至 M18.*F13E/);
  assert.match(finish.sourceNote ?? '', /OMSJ16405 E5.*PDF物理第204页，印刷第125-10页/);
  assert.doesNotMatch((await ask(header.replace('E5', 'Z8') + coating)).sourceNote ?? '',
    /KB-JD-8X30-OMAR259985-A8-P465-F121/);
});

test('Deere L4 travel speeds require the printed tire, gearbox and engine speed', async () => {
  const machine = { brand: '约翰迪尔', model: '904', machineType: '拖拉机' };
  const query = '随车手册 OMSJ16422 L4。发动机 2200 转/分，9F×3R 变速箱，后轮胎 16.9R34。前进A1挡的原表车速是多少？';
  assert.equal(resolveScope(query, machine).identityConflict, false);
  assert.ok(resolveScope(query, machine).serviceOptions?.includes('deere_l4_9f_3r'));
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const point = /KB-JD-OMSJ16422-L4-P161-T01/;
  const reply = await ask(query);
  assert.match(reply.understanding, /2200 转\/分.*16\.9R34.*3 km\/h/);
  assert.match(reply.sourceNote ?? '', point);
  assert.match(reply.sourceNote ?? '', /PDF物理第161页，印刷第125-5页/);
  assert.match(reply.sourceNote ?? '', /PDF物理第160页，印刷第125-4页/);
  for (const wrong of [query.replace('2200', '2100'), query.replace('9F×3R', '18F×6R'),
    query.replace('16.9R34', '18.4R34'), query.replace('发动机 2200 转/分，', '')]) {
    assert.doesNotMatch((await ask(wrong)).sourceNote ?? '', point, wrong);
  }
});

test('Deere L4 1054 oil capacities cite both conflicting original pages', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, content: string) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const header = '随车手册 OMSJ16422 L4。';
  for (const [subject, id, original, spec] of [
    ['前桥壳体加注量', 'B01', /PDF 159.*5\.5 升.*PDF 129.*5\.0 升/, 'S112'],
    ['单侧前轮轮毂加注量', 'B02', /PDF 159.*1\.1 升.*PDF 129.*0\.8 升/, 'S114'],
  ] as const) {
    const q = (model: string) => `${model} ${subject}是多少？`;
    const conflict = await ask('1054', header + q('1054'));
    assert.match(conflict.understanding, original);
    assert.match(conflict.sourceNote ?? '', new RegExp(`KB-JD-OMSJ16422-L4-P159-${id}`));
    assert.match(conflict.sourceNote ?? '', /PDF物理第159页，印刷第125-3页.*PDF物理第129页，印刷第95-8页/);
    assert.doesNotMatch((await ask('1054', q('1054'))).sourceNote ?? '', /L4-P159-S11[24]|L4-CN-18[45]/);
    assert.match((await ask('904', header + q('904'))).sourceNote ?? '', new RegExp(`KB-JD-OMSJ16422-L4-P159-${spec}`));
  }
});

test('The L4 maintenance log adds a page citation without substituting a different manual issue', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (edition: string, query: string) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '1054', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: `随车手册 OMSJ16422 ${edition}。${query}` }],
  }))).diagnosticReply;
  const query = '维护记录表的检查所有轮胎列在哪一栏？';
  const correct = await ask('L4', query);
  assert.match(correct.understanding, /50 个工作小时/);
  assert.match(correct.sourceNote ?? '', /KB-JD-904105412041354-OMSJ16422-L4-CN-170/);
  assert.match(correct.sourceNote ?? '', /PDF物理第166页，印刷第135-1页/);
  assert.doesNotMatch((await ask('Z8', query)).sourceNote ?? '', /OMSJ16422 L4/);
  const interval = await ask('L4', '更换机油和滤清器的保养间隔多久？');
  assert.match(interval.understanding, /150 小时.*500 小时.*年度记录表/);
  assert.match(interval.sourceNote ?? '', /PDF物理第166页.*PDF物理第123页.*PDF物理第168页/);
});

test('Deere G8 specification citations retain transmission, hitch and market scope', async () => {
  const machine = { brand: '约翰迪尔', model: '4066R', machineType: '拖拉机' };
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const header = '北美版随车手册 OMLVU34111 G8。';
  const ask = async (question: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  const front = await ask(header + '前置三点悬挂是几类？');
  assert.match(front.understanding, /前置三点悬挂.*1 类（Category 1）/);
  assert.match(front.sourceNote ?? '', /PDF物理第179页，印刷第400-4页.*KB-JD-OMLVU34111-G8-P179-D49/);
  const rear = await ask(header + '后置三点悬挂是几类？');
  assert.match(rear.understanding, /后置三点悬挂.*限制型 1 类/);
  assert.match(rear.sourceNote ?? '', /KB-JD-OMLVU34111-G8-P179-D45/);

  const speed = 'PRT C 区 3 挡表列车速是多少？';
  const original = await ask(header + speed);
  assert.match(original.understanding, /23\.7 km\/h \(15\.0 mph\).*换算存在差异/);
  assert.match(original.sourceNote ?? '', /PDF物理第178页，印刷第400-3页.*KB-JD-OMLVU34111-G8-P178-D29/);
  for (const query of [header + speed.replace('PRT', 'HST'), header + speed.replace('PRT', 'PRT 还是 HST'),
    header.replace('北美版', '欧洲版') + speed, header.replace('G8', 'Z8') + speed]) {
    assert.doesNotMatch((await ask(query)).sourceNote ?? '', /KB-JD-OMLVU34111-G8-P178-D29/, query);
  }
});

test('Deere G8 fastener lookup keeps a named figure distinct from the machine and other drawings', async () => {
  const machine = { brand: '约翰迪尔', model: '4066R', machineType: '拖拉机' };
  const header = '北美版随车手册 OMLVU34111 G8。';
  const question = '公制 TS1742 图的性能等级 10.9 识别标记是什么？';
  assert.equal(resolveScope(header + question, machine).identityConflict, false);
  assert.equal(resolveScope(header + '另一台机型是 TS1742。', machine).identityConflict, true);
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const reply = await ask(header + question);
  assert.match(reply.understanding, /TS1742.*10\.9/);
  assert.match(reply.sourceNote ?? '', /PDF物理第182页，印刷第400-7页.*KB-JD-2025R-OMTR153282-K5-P151-124/);
  assert.doesNotMatch((await ask(header + question.replace('TS1742', 'TS1671'))).sourceNote ?? '', /KB-JD-2025R-OMTR153282-K5-P151-124/);
});

test('Deere K5 and G8 identify five build-sequence positions and cite each original', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, content: string) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [model, manual, physical] of [['2025R', 'OMTR153282 K5', '153'], ['4066R', 'OMLVU34111 G8', '184']]) {
    const header = `北美版随车手册 ${manual}。`;
    const buildSequence = await ask(model, header + 'PIN 生产流水号是哪几位？');
    assert.match(buildSequence.understanding, /第 13 位到第 17 位，共五个字符位/);
    assert.match(buildSequence.sourceNote ?? '', new RegExp(`PDF物理第${physical}页，印刷第400A-1页.*KB-JD-2025R-OMTR153282-K5-P153-012`));
    const serial = await ask(model, header + 'PIN 序列号段由哪些字段组成？');
    assert.match(serial.understanding, /Model Year.*Operator Station.*Build Sequence.*图与文字的边界有差异/);
  }
  const reference = await ask('4066R', '北美版随车手册 OMLVU34111 G8。联系授权服务中心应该提供什么？');
  assert.match(reference.sourceNote ?? '', /OMLVU34111 G8.*PDF物理第184页，印刷第400A-1页.*KB-JD-2025R-OMTR153282-K5-P153-015/);
});

test('Deere G8 maintenance cites discrepant printings and scopes front PTO schedules', async () => {
  const machine = { brand: '约翰迪尔', model: '4066R', machineType: '拖拉机' };
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const header = '北美版随车手册 OMLVU34111 G8。';
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  const coolant = await ask('非延长冷却液周期的原表差异在原表的保养周期是多少？');
  assert.match(coolant.understanding, /2000 小时或每年.*2000 小时或两年/);
  assert.match(coolant.sourceNote ?? '', /PDF物理第109页，印刷第200-2页.*PDF物理第190页，印刷第500-4页/);
  const pto = '前置动力输出箱油液和滤芯更换在原表的保养周期是多少？';
  assert.match((await ask(pto)).sourceNote ?? '', /KB-JD-OMLVU34111-G8-P108-M21/);
  assert.doesNotMatch((await ask('没有前置动力输出箱。' + pto)).sourceNote ?? '', /KB-JD-OMLVU34111-G8-P108-M21/);
});

test('Deere road transport observation questions cite the relevant handbook page', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '8530', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '欧洲版随车手册 OMAR287594 A9，整机序列号 040001。公路行驶转弯时要怎么观察后方交通？' }],
  }));
  assert.match(diagnosticReply.understanding, /观察后方是否来车/);
  assert.match(diagnosticReply.sourceNote ?? '', /OMAR287594 A9.*PDF物理第230页/);
});

test('Deere AutoPowr document lookups distinguish fuse labels and the two key positions', async () => {
  const machine = { brand: '约翰迪尔', model: '8530', machineType: '拖拉机' };
  const heading = '欧洲版随车手册 OMAR287594 A9，整机序列号 040001，实车装有 AutoPowr 无级变速箱。';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({ ...machine,
    diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: heading + text }] }))).diagnosticReply;
  const fuseLabels = 'AutoPowr 驻车制动图的 F18 和 F24 对应什么标号？';
  assert.equal(resolveScope(heading + fuseLabels, machine).identityConflict, false);
  assert.equal(resolveScope(heading + '型号 F18 的保险丝在哪里？', machine).identityConflict, true);
  const labels = await ask(fuseLabels);
  assert.match(labels.understanding, /D 是 F18 位置，E 是 F24 位置/);
  assert.match(labels.sourceNote ?? '', /OMAR287594 A9.*PDF物理第233页/);
  const towing = await ask('AutoPowr 拖行钥匙应该保持在哪个位置？');
  assert.match(towing.understanding, /钥匙保持 RUN/);
  const arrival = await ask('AutoPowr 拖行抵达维修区后何时才能把钥匙转到 OFF？');
  assert.match(arrival.understanding, /完全停住，然后才能把钥匙置 OFF/);
  assert.match(arrival.sourceNote ?? '', /OMAR287594 A9.*PDF物理第234页/);
});

test('Deere A9 load center lookups keep slot numbers, figure values and circuit functions distinct', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (text: string, issue = 'A9') => (await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '8530', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: `欧洲版随车手册 OMAR287594 ${issue}，整机序列号 040001，实车装有 AutoPowr 无级变速箱。${text}` }],
  }))).diagnosticReply;
  const unused = await ask('负载中心回路表中 F1 的用途是什么？');
  assert.match(unused.understanding, /F1 列为未使用/);
  assert.match(unused.sourceNote ?? '', /PDF物理第313页/);
  const reserved = await ask('AutoPowr 配置的负载中心回路表中 F10 的用途是什么？');
  assert.match(reserved.understanding, /F10 列为预留，仅用于 AutoPowr/);
  const question = '保险丝 F18 在两张原图 RXA0080187 和 RXA0082292 上的额定值有什么差异？';
  const ratings = await ask(question);
  assert.match(ratings.understanding, /RXA0080187 标为10 A.*RXA0082292 标为无安培额定值标注/);
  assert.match(ratings.sourceNote ?? '', /OMAR287594 A9.*PDF物理第233、312页/);
  const otherIssue = await ask(question, 'B9');
  assert.doesNotMatch(otherIssue.sourceNote ?? '', /OMAR287594 A9.*PDF物理第233、312页/);
});

test('Deere A9 index combines repeated headings and recognizes an electrical outlet as a component', async () => {
  const machine = { brand: '约翰迪尔', model: '8530', machineType: '拖拉机' };
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const heading = '欧洲版随车手册 OMAR287594 A9，整机序列号 040001。';
  const question = '书末字母索引里，Electrical outlet 在手册哪一页？';
  assert.equal(resolveScope(heading + question, machine).electric, false);
  assert.equal(resolveScope('Electric tractor with an electrical outlet', { machineType: '拖拉机' }).electric, true);
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({ ...machine,
    diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: heading + text }] }))).diagnosticReply;
  const outlet = await ask(question);
  assert.match(outlet.understanding, /印刷第25-10页（PDF物理第73页）/);
  const outletPages = outlet.sourceNote?.match(/PDF物理第([\d、]+)页/)?.[1].split('、') ?? [];
  assert.ok(outletPages.includes('379') && outletPages.includes('381'));
  const heater = await ask('书末字母索引里，Engine Coolant Heater 在哪一页？');
  assert.match(heater.understanding, /Engine Coolant Heater.*印刷第35-2页（PDF物理第81页）/);
  assert.match(heater.sourceNote ?? '', /PDF物理第380、381页/);
  const lockPin = '书末字母索引里，Pick-up hitch Lock pin lever 在手册哪一页？';
  assert.equal(resolveScope(heading + lockPin, machine).machineSerial, '040001');
  const lever = await ask(lockPin);
  assert.match(lever.understanding, /Lock pin lever.*印刷第15-10页（PDF物理第40页）/);
  const leverPages = lever.sourceNote?.match(/PDF物理第([\d、]+)页/)?.[1].split('、') ?? [];
  assert.ok(leverPages.includes('382') && leverPages.includes('384'));
});

test('2025R E3 lookup keeps fastener sizes and diagram numbers out of machine identity', async () => {
  const machine = { brand: '约翰迪尔', model: '2025R', machineType: '拖拉机' };
  const header = '北美版随车手册 OMTR135773 E3，整机序列号 NP000001。';
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string, context = header) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: context + question }],
  }))).diagnosticReply;
  const torque = '公制 M6 六角头螺栓性能等级 4.8 的通用紧固扭矩是多少？';
  for (const [question, answer, page] of [
    [torque, /3\.6 N·m/, '143'],
    ['图 LX1048547 图中的牵引接点轴距和后悬距离分别怎么量？', /轴距.*后轴中心至牵引点中心/, '141'],
    ['TS1671 原图的英制螺栓六角头要查哪一列？', /SAE Grade/, '142'],
  ] as const) {
    assert.equal(resolveScope(header + question, machine).identityConflict, false);
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote ?? '', new RegExp(`OMTR135773.*PDF物理第${page}页`));
  }
  const wrongIssue = await ask(torque, header.replace(' E3', ' E4'));
  assert.doesNotMatch(wrongIssue.sourceNote ?? '', /OMTR135773 E3.*PDF物理第143页/);
});

test('8x30 torque lookup treats metric size as hardware and retains the original units', async () => {
  const machine = { brand: '约翰迪尔', model: '8530', machineType: '拖拉机' };
  const header = '英文出口版随车手册 OMAR259985 A8。';
  const question = '公制 M6 尺寸、等级4.8、润滑的通用螺栓扭矩是多少？';
  assert.equal(resolveScope(header + question, machine).identityConflict, false);
  assert.equal(resolveScope(header + '拖拉机型号 M6。' + question, machine).identityConflict, true);
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (edition: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: edition + question }],
  }))).diagnosticReply;
  const reply = await ask(header);
  assert.match(reply.understanding, /4\.7 N·m.*42 lb-in/);
  assert.match(reply.sourceNote ?? '', /OMAR259985.*PDF物理第465页/);
  const wrongIssue = await ask(header.replace('A8', 'A9'));
  assert.doesNotMatch(wrongIssue.sourceNote ?? '', /OMAR259985.*PDF物理第465页/);
});

test('2025R troubleshooting uses the cited edition’s cause and repair fields', () => {
  const machine = { brand: '约翰迪尔', model: '2025R', machineType: '拖拉机' };
  const symptom = '整机操作迟缓，原厂故障表里漏油这一项怎么检查？';
  const id = 'KB-JD-2025R-OMTR153282-K5-P142-010';
  const find = (edition: string) => retrieve(edition + '。' + symptom, 8, machine).find(chunk => chunk.entryId === id);
  const e3 = find('北美版随车手册 OMTR135773 E3，整机序列号 NP000001');
  assert.equal(e3?.sourceId, 'SRC-JD-OMTR135773-E3-NA');
  assert.match(e3?.locator ?? '', /PDF物理第135页/);
  assert.match(e3?.text ?? '', /原表可能原因：漏油/);
  assert.equal(e3?.diagnosticMetadata?.coverage.symptom, true);
  assert.doesNotMatch(e3?.text ?? '', /其他适格服务方/);
  const k5 = find('北美版随车手册 OMTR153282 K5，整机序列号 RS000001');
  assert.equal(k5?.sourceId, 'SRC-JD-2025R-OMTR153282-K5');
  assert.match(k5?.text ?? '', /其他适格服务方/);
  assert.equal(find('北美版随车手册 OMTR135773 E4，整机序列号 NP000001'), undefined);
});

test('a fault table question about oil type does not match the serial number on the cover', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const reply = (await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '2025R', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '北美版随车手册 OMTR135773 E3，整机序列号 NP000001。整机操作迟缓，手册里的液压油型号不符要核对什么？' }],
  }))).diagnosticReply;
  assert.match(reply.sourceNote ?? '', /OMTR135773.*PDF物理第135页.*P142-009/);
});

test('3E I0 specification lookups cite the supplied edition and retain the original unit discrepancy', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (edition: string, question = '手册上的牵引杆最大垂直载荷单位是什么？') => (await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '3038E', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: edition + '。' + question }],
  }))).diagnosticReply;
  const european = await ask('欧洲版随车手册 OMTR111942 I0');
  assert.match(european.understanding, /daN.*400 kg/);
  assert.match(european.sourceNote ?? '', /OMTR111942.*PDF物理第137页/);
  const explicitEuropeanExport = await ask('欧洲英文出口版随车手册 OMTR111942 I0');
  assert.match(explicitEuropeanExport.sourceNote ?? '', /OMTR111942.*PDF物理第137页/);
  const exported = await ask('英文出口版随车手册 OMTR111962 I0');
  assert.match(exported.sourceNote ?? '', /OMTR111962.*PDF物理第129页/);
  const torque = await ask('欧洲版随车手册 OMTR111942 I0', '公制 M6 普通六角头螺栓 4.8 级，通用紧固扭矩是多少？');
  assert.match(torque.understanding, /3\.6 N·m/);
  assert.match(torque.sourceNote ?? '', /OMTR111942.*PDF物理第141页/);
  const mismatched = await ask('英文出口版随车手册 OMTR111942 I0');
  assert.doesNotMatch(mismatched.sourceNote ?? '', /OMTR111942.*PDF物理第137页/);
});

test('A8 accepts a read-only comparison of two printed code rows within the named manual', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string) => (await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '8530', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  const header = '英文出口版，随车手册 OMAR259985 A8。';
  const comparison = '原厂手册原印 CLC 523907.2 有两行，显示与处置有何区别？';
  const printed = await ask(header + comparison);
  assert.match(printed.understanding, /PTO Remote Enable Fault.*PTO Remote Enable Switch Conflict/);
  assert.match(printed.sourceNote ?? '', /PDF物理第430、431页/);
  for (const [edition, pages] of [
    ['北美版，随车手册 OMAR259982 A8。', '431、432'],
    ['欧洲版，随车手册 OMAR259991 A8。', '417、418'],
  ]) {
    const regional = await ask(edition + comparison);
    assert.match(regional.understanding, /PTO Remote Enable Fault.*PTO Remote Enable Switch Conflict/);
    const locator = new RegExp(`PDF物理第${pages}页`);
    assert.match(regional.sourceNote ?? '', locator);
    const regionalDiagnosis = await ask(edition + '仪表报码 CLC 523907.2，是哪里坏了？');
    assert.doesNotMatch(regionalDiagnosis.sourceNote ?? '', locator);
  }
  const wrongMarket = await ask(header.replace('英文出口版', '北美版') + comparison);
  assert.doesNotMatch(wrongMarket.sourceNote ?? '', /PDF物理第430、431页/);
  const diagnosis = await ask(header + '仪表报码 CLC 523907.2，是哪里坏了？');
  assert.doesNotMatch(diagnosis.sourceNote ?? '', /PDF物理第430、431页/);
});

test('9x30T resolves an in-range ICU code in the named edition and retains blank HV I dispositions', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const lookup = async (question: string) => (await diagnose(parseDiagnosticRequest({
    brand: '约翰迪尔', model: '9530T', machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  const a9 = '英文出口版，随车手册 OMAR291050 A9。';
  const first = await lookup(a9 + '仪表报码 ICU 002010.09，原厂表是什么意思？');
  assert.match(first.understanding, /002000\.09 至 ICU 002019\.09.*指定来源地址/);
  assert.match(first.sourceNote ?? '', /OMAR291050.*PDF物理第314页.*ICU009/);
  const second = await lookup(a9 + '仪表报码 ICU 002220.09，原厂表是什么意思？');
  assert.match(second.understanding, /002020\.09 至 ICU 002254\.09.*指定来源地址/);
  assert.match(second.sourceNote ?? '', /OMAR291050.*PDF物理第314页.*ICU010/);
  const outside = await lookup(a9 + '仪表报码 ICU 002255.09，原厂表是什么意思？');
  assert.match(outside.understanding, /未收到任何来源/);
  assert.doesNotMatch(outside.sourceNote ?? '', /ICU0(?:09|10)/);
  const differentFmi = await lookup(a9 + '仪表报码 ICU 002010.12，原厂表是什么意思？');
  assert.doesNotMatch(differentFmi.sourceNote ?? '', /PDF物理第314页.*ICU0(?:09|10)/);
  const wrongMarket = await lookup(a9.replace('英文出口版', '欧洲版') + '仪表报码 ICU 002010.09，原厂表是什么意思？');
  assert.doesNotMatch(wrongMarket.sourceNote ?? '', /OMAR291050.*PDF物理第314页/);

  const k9 = '北美版，随车手册 OMRE312218 K9，整机序列号 912000，实车装有后悬挂。';
  const hydraulic = await lookup(k9 + '仪表报码 HV I 004085.12，原厂表是什么意思？');
  assert.match(hydraulic.understanding, /HV I 控制单元故障.*解决方法栏为空/);
  assert.match(hydraulic.sourceNote ?? '', /OMRE312218.*PDF物理第319页.*ICU011/);
});

test('the battery feed in PLB-B and the ignition feed in PLB-C-3 do not substitute for each other', async () => {
  const diagnose = createDiagnosticService({hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); }});
  const ask = async (query: string) => (await diagnose(parseDiagnosticRequest({machineType: '拖拉机', brand: '约翰迪尔',
    model: '6M-1854(G4)', diagnosisMode: 'knowledge_only', messages: [{role: 'user',
      content: '我的 6M-1854(G4) 整机号 100001，随车手册 OMAL249104。' + query}]}))).choices[0].message.content;
  const battery = await ask('PLB-B 里无线电、角柱显示器和 JDLink、转向控制单元、处理器分别接哪一槽？四个保险丝各是多少安？');
  assert.match(battery, /F031/);
  assert.match(battery, /A155-1/);
  assert.doesNotMatch(battery, /F03\/4_PLBC/);
  const ignition = await ask('PLB-C-3 里的 USB 充电器、角柱显示器和带加热器的座椅各用哪只保险丝？');
  assert.match(ignition, /F03\/7_PLBC/);
  assert.doesNotMatch(ignition, /F031/);
});

test('repeated declarations of the same machine serial are usable, conflicting or qualified ones are not', () => {
  const serial = (question: string) => resolveScope(question, {brand: '约翰迪尔', model: '6M-1854(G4)'}).machineSerial;
  assert.equal(serial('整机号 100001，整机序列号是 100001。'), '100001');
  for (const question of ['整机号 100001，整机号 100002', '整机号 100001，整机号 100001 以上',
    '整机号 100001，假设整机号 100001', '零件号 100001', '整机号不清楚，整机号 100001']) {
    assert.equal(serial(question), undefined, question);
  }
});

test('an explicit booklet and tractor serial survive construction of the Agent query', async () => {
  const machine = {machineType:'拖拉机', brand:'约翰迪尔', model:'2025R'};
  const text = '2025R 英文出口操作手册 OMTR122882 E2，整机序列号 NP000001。脚控图 LV28106 的 A 位是什么踏板？';
  const prepared = resolveDiagnosticContext([{role:'user',content:text}],machine);
  assert.equal(resolveScope(prepared.query, machine).machineSerial,'NP000001');
  const diagnose = createDiagnosticService({hasAnyConfigured:()=>false,chat:async()=>{throw Error('local lookup');}});
  const answer = async (content:string) => (await diagnose(parseDiagnosticRequest({...machine,diagnosisMode:'knowledge_only',
    messages:[{role:'user',content}]}))).diagnosticReply;
  const right = await answer(text);
  assert.match(right.understanding,/制动踏板/);
  assert.match(right.sourceNote ?? '',/OMTR122882.*PDF物理第34页/);
  const other = await answer(text.replace('NP000001','NP000000'));
  assert.doesNotMatch(other.sourceNote ?? '',/OMTR122882.*PDF物理第34页/);
});

test('MF300 synchronizer tool captions preserve tractor identity and cite the printed differences', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const header = '请查维修手册 1856 559 M1。八挡ZF同步变速器';
  const tool = ' TL249 的工具图注 MF 550 和 MS550 是怎么写的？';
  assert.equal(resolveScope(header + tool, machine).identityConflict, false);
  assert.equal(resolveScope(header + ' TL249 工具图注和拖拉机型号 MF 550', machine).identityConflict, true);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: header + text }],
  }))).diagnosticReply;
  const caption = await ask(tool);
  assert.match(caption.understanding, /图注印MF 550.*均写MS550/);
  assert.match(caption.sourceNote, /PDF物理第140页.*P140-001/);
  const needles = await ask('的倒挡惰轮第二组有几支滚针？');
  assert.match(needles.understanding, /每组28支滚针/);
  assert.match(needles.sourceNote, /PDF物理第140页.*P140-002/);
});

test('MF300 twelve-speed MK II distinguishes bolt counts and a numbered alignment tool', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF360' };
  const book = '请查维修手册 1856 559 M1。';
  const option = '十二挡同步MK II变速器';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: book + text }],
  }))).diagnosticReply;
  const bolts = await ask(option + '换挡杆总成有几颗固定螺栓？');
  assert.match(bolts.understanding, /五颗固定螺栓/);
  assert.match(bolts.sourceNote ?? '', /PDF物理第160页/);
  const tool = '图 TL244 上的专用工具 MF414/1 有什么用途？';
  const alignment = await ask(option + tool);
  assert.match(alignment.understanding, /定心轴.*对应滑套孔对齐/);
  assert.match(alignment.sourceNote ?? '', /PDF物理第161页/);
  const differentOption = await ask('十二挡Multi-Power变速器' + tool);
  assert.doesNotMatch(differentOption.sourceNote ?? '', /PDF物理第161页/);
});

test('MF300 twelve-speed MK II recognizes the printed shim number as a part', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF355' };
  const question = '请查维修手册 1856 559 M1。十二挡同步MK II主轴止推垫片 1671 889 M1 厚度是多少？';
  assert.equal(resolveScope(question, machine).identityConflict, false);
  assert.equal(resolveScope(question + ' 明确机型是型号 1671 889 M1。', machine).identityConflict, true);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const answer = (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  assert.match(answer.understanding, /4\.39–4\.44 mm/);
  assert.match(answer.sourceNote ?? '', /PDF物理第170页.*P170-022/);
});

test('MF300 twelve-speed Multi-Power cites the actual pressure-test page under its own configuration', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF398' };
  const header = '请查维修手册 1856 559 M1。';
  const option = '十二挡Multi-Power变速器';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + text }],
  }))).diagnosticReply;
  const directory = await ask(option + '压力试验在哪一页？');
  assert.match(directory.understanding, /原印指印刷第7E-4页.*正文标题7E-01实际见印刷第7E-6页，PDF物理第177页/);
  assert.match(directory.sourceNote ?? '', /PDF物理第172页/);
  assert.ok(resolveScope(option, machine).serviceOptions?.includes('mf300_mkii_12_multi_power'));
  for (const unspecified of ['十二挡同步MK II变速器', '十二挡变速器，不确定是否是Multi-Power', '十二挡Multi-Power变速器，查7D-03']) {
    assert.ok(!resolveScope(unspecified, machine).serviceOptions?.includes('mf300_mkii_12_multi_power'), unspecified);
  }
});

test('MF300 pressure-test lookup recognizes the M14 external thread as hardware', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  const question = '请查维修手册 1856 559 M1。十二挡Multi-Power变速器图 TL373 的试压接头是不是 M14 外螺纹？';
  assert.equal(resolveScope(question, machine).identityConflict, false);
  assert.equal(resolveScope('拖拉机型号 M14。' + question, machine).identityConflict, true);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const answer = (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  assert.match(answer.understanding, /M14 外螺纹/);
  assert.match(answer.sourceNote ?? '', /PDF物理第177页.*P177-005/);
});

test('MF300 Multi-Power front shim lookup preserves the printed descending values', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF365' };
  const question = '请查维修手册 1856 559 M1。十二挡Multi-Power变速器前止推垫片 1661 951 M1 厚度是多少？';
  assert.equal(resolveScope(question, machine).identityConflict, false);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const answer = (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: question }],
  }))).diagnosticReply;
  assert.match(answer.understanding, /2\.36–2\.29 mm/);
  assert.match(answer.sourceNote ?? '', /PDF物理第185页/);
});

test('MF300 main shaft shim suffix follows the selected transmission', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF365' };
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (condition: string, part: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + condition + '主轴止推垫片 ' + part + ' 厚度是多少？' }],
  }))).diagnosticReply;
  const multi = await ask('十二挡Multi-Power变速器', '1671 888 M1');
  const mechanical = await ask('十二挡同步MK II变速器', '1671 888 M2');
  assert.match(multi.sourceNote ?? '', /PDF物理第190页/);
  assert.match(mechanical.sourceNote ?? '', /PDF物理第170页/);
  for (const answer of [multi, mechanical]) assert.match(answer.understanding, /4\.14–4\.19 mm/);
});

test('MF300 transfer-case shim thickness requires four-wheel drive', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF365' };
  const header = '请查维修手册 1856 559 M1。';
  const subject = '分动箱的垫片 1693 598 M1 有多厚？';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (drive: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + drive + subject }],
  }))).diagnosticReply;
  const matched = await ask('四驱');
  assert.match(matched.understanding, /0\.10 mm/);
  assert.match(matched.sourceNote ?? '', /PDF物理第193页.*P193-002/);
  for (const drive of ['两驱', '']) assert.doesNotMatch((await ask(drive)).sourceNote ?? '', /P193-002/);
});

test('MF300 six-speed shuttle selects the named torque row and cross-section figure', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF350' };
  const book = '法语维修手册 1856 559 M1。';
  const option = '六挡机械换向变速器';
  const ask = async (text: string, model = machine.model) => (await diagnose(parseDiagnosticRequest({
    ...machine, model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: book + text }],
  }))).diagnosticReply;
  const torque = await ask(option + '的选挡拨叉尖头螺钉扭矩是多少？');
  assert.match(torque.understanding, /34–52 N·m/);
  assert.doesNotMatch(torque.understanding, /4–61 N·m/);
  const printed = await ask(option + '的动力输出轴轴承座扭矩是多少？');
  assert.match(printed.understanding, /4–61 N·m.*40–45 lbf·ft.*下限不等价/);
  const figure = await ask(option + '剖面图 TL234 编号 4 是什么？');
  assert.match(figure.understanding, /前后换向接合套/);
  assert.match(figure.sourceNote, /PDF物理第144页/);
  for (const [text, model] of [[option + ' TL234 编号 4 是什么？', 'MF350'],
    ['不确定是' + option + '，剖面图 TL234 编号 4 是什么？', 'MF350'],
    [option + '剖面图 TL234 编号 4 是什么？', 'MF375']]) {
    assert.doesNotMatch((await ask(text, model)).sourceNote ?? '', /PDF物理第144页/);
  }
});

test('MF300 reused illustration numbers retain printed panel and subfigure distinctions', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, text: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '法语维修手册 1856 559 M1。' + text }],
  }))).diagnosticReply;
  const shuttle = '六挡机械换向变速器';
  for (const [text, expected] of [
    ['图 TL974/1 的编号 11 是什么？', /保持卡簧/],
    ['图 TL974/2 的编号 11 是什么？', /O形圈/],
    ['的选挡拨叉厚边朝哪个方向？', /朝变速箱后方/],
  ] as const) assert.match((await ask('MF350', shuttle + text)).understanding, expected);
  const unknown = await ask('MF350', shuttle + '图 TL974/10 的编号 11 是什么？');
  assert.doesNotMatch(unknown.sourceNote ?? '', /PDF物理第145页/);
  const zf = '八挡ZF同步变速器 TL235';
  assert.match((await ask('MF375', zf + '主分解图编号 14 指什么？')).understanding, /齿轮左侧的小环件/);
  assert.match((await ask('MF375', zf + '编号 14 是哪一个插图？')).understanding, /右上角的锤击安装小图/);
});

test('MF300 shuttle shim numbers select the published thickness row', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF355' };
  const header = '法语维修手册 1856 559 M1。六挡机械换向变速器 7C-08 的输入轴止推垫圈 ';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (part: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + part + ' 厚度是多少？' }],
  }))).diagnosticReply;
  const shim = await ask('194 226 M1');
  assert.match(shim.understanding, /2\.26–2\.33 mm/);
  assert.match(shim.sourceNote, /PDF物理第152页/);
  assert.match((await ask('194 227 M1')).understanding, /2\.51–2\.59 mm/);
  assert.doesNotMatch((await ask('194 229 M1')).sourceNote ?? '', /PDF物理第152页/);
});

test('PIN field and glossary questions keep the tractor serial', () => {
  const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '2032R' };
  const question = '北美版 OMTR112402 C1，整机序列号 KL100001。想查手册的 PIN 登记段。';
  assert.equal(resolveScope(question, machine).machineSerial, 'KL100001');
  assert.equal(resolveScope(question.replace('整机序列号 KL100001。',''), machine).machineSerial, undefined);
  assert.equal(resolveScope(question.replace('PIN 登记段','PIN KL100002'), machine).machineSerial, undefined);
  const glossaryHeader = '欧洲版 OMAR287594 A9，整机序列号 040001。';
  for (const glossaryQuestion of ['术语表中的 PIN 缩略语是什么意思？', 'PIN 全称是什么？', '（PIN）的手册术语定义是什么？']) {
    assert.equal(resolveScope(glossaryHeader + glossaryQuestion, { ...machine, model: '8130' }).machineSerial, '040001');
    assert.equal(resolveScope(glossaryQuestion, { ...machine, model: '8130' }).machineSerial, undefined);
  }
  const serialHeader = '英文出口手册 OMTR123270 F2，整机序列号 NP000001。';
  const coverQuestion = '手册封面整机序列号起点是多少？';
  const exportMachine = { ...machine, model: '3025E' };
  assert.equal(resolveScope(serialHeader + coverQuestion, exportMachine).machineSerial, 'NP000001');
  assert.equal(resolveScope(coverQuestion, exportMachine).machineSerial, undefined);
  for (const fieldQuestion of ['PIN 的 WMC 表示什么？', 'PIN 型号年 Model Year 表示什么？', 'PIN 的 Serial Number 序列号段由哪些字段组成？']) {
    assert.equal(resolveScope(serialHeader + fieldQuestion, exportMachine).machineSerial, 'NP000001');
    assert.equal(resolveScope(fieldQuestion, exportMachine).machineSerial, undefined);
  }
  const ownershipQuestion = '过户记录表的整机序列号栏位和发动机号栏位是否分别登记？';
  assert.equal(resolveScope(serialHeader + ownershipQuestion, exportMachine).machineSerial, 'NP000001');
  assert.equal(resolveScope(ownershipQuestion, exportMachine).machineSerial, undefined);
});

test('the L7 diagnostic row honours both tractor serial endpoints', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const ask = async (serial: string, code = 'ACU 000158.04') => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model: '7930', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: `欧洲版随车手册 OMAR232114 L7，整机序列号 ${serial}。报码 ${code} 的含义是什么？` }],
  }))).diagnosticReply;
  for (const valid of ['000001', '019999']) {
    assert.match((await ask(valid)).sourceNote ?? '', /KB-JD-7630-L7-P421-001/);
    assert.match((await ask(valid, 'ACU 000974.03')).sourceNote ?? '', /KB-JD-7630-L7-P421-004/);
  }
  for (const outside of ['000000', '020000']) {
    assert.doesNotMatch((await ask(outside)).sourceNote ?? '', /KB-JD-7630-L7-P421/);
  }
});

test('2025R I0 quotes the applicable printed fuel and coolant guidance in natural questions', async () => {
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const ask = async (serial: string, question: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model: '2025R', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: `北美随车手册 OMTR117482 I0，整机序列号 ${serial}。${question}` }],
  }))).diagnosticReply;

  for (const [question, value, page] of [
    ['柴油化验要向谁咨询？', /约翰迪尔经销商/, 86],
    ['装预热塞的发动机起动时能用乙醚吗？', /不得使用乙醚/, 86],
    ['Cool-Gard II 浓缩液超过六成会不会凝胶？', /大于 60%.*凝胶化/, 87],
  ] as const) {
    const reply = await ask('HH100001', question);
    assert.match(reply.understanding, value);
    assert.match(reply.sourceNote, new RegExp(`OMTR117482.*PDF物理第${page}页`));
    const earlier = await ask('HH100000', question);
    assert.doesNotMatch(earlier.sourceNote, new RegExp(`OMTR117482.*PDF物理第${page}页`));
  }
});

test('repeating a Deere handbook issue keeps it separate from the tractor model', () => {
  const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '3033R' };
  const entry = 'KB-JD-OMTR111995-L2-DIR-INFO-P001-001';
  const question = '澳大利亚版，版次 L2，查阅 ' + entry + '，随车手册 OMTR111995 L2';
  const scope = resolveScope(question, machine);
  assert.deepEqual(scope.models, ['3033r']);
  assert.deepEqual(scope.manualIssues, ['L2', 'L2']);
  assert.equal(scope.identityConflict, false);
  assert.equal(scope.australianEdition, true);
  assert.ok(retrieve(question, 5, machine).some(hit => hit.entryId === entry));
  assert.ok(retrieve(question.replace('版次 L2', '版次 Z9'), 5, machine).every(hit => hit.entryId !== entry));
  assert.equal(resolveScope(question + '，拖拉机型号 L2', machine).identityConflict, true);
});

test('wiper and blower motor lookups retain the tractor and handbook identity', () => {
  const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '3033R' };
  const handbook = '随车手册 OMLVU32595 F8，有驾驶室。';
  const lookup = [
    ['雨刮和喷水不动，原厂故障表让查电动机吗？', 'KB-JD-OMLVU32595-F8-TROUBLE-P149-046'],
    ['空调风量小，原厂故障表让查鼓风机电动机吗？', 'KB-JD-OMLVU32595-F8-TROUBLE-P150-020'],
  ];
  for (const [query, id] of lookup) {
    const question = handbook + query;
    assert.equal(resolveScope(question, machine).electric, false);
    assert.ok(retrieve(question, 10, machine).some(hit => hit.entryId === id));
  }
  assert.equal(resolveScope('我的电动拖拉机的雨刷电动机故障。', machine).electric, true);
});

test('MF355 engine specifications use the engine plate with inclusive serial boundaries', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF355', engineModel: 'AT3.1524' };
  const prefix = '法语维修手册 1856 559 M1，发动机型号 AT3.1524。';
  const left = 'KB-MF-300-1856559M1-FR-P053-015';
  const right = 'KB-MF-300-1856559M1-FR-P053-016';
  const lookup = (condition: string) => retrieve(prefix + condition + '。最高空载转速原表是多少？', 5, machine).map(hit => hit.entryId);
  assert.ok(lookup('发动机序列号 U796441P').includes(left));
  assert.ok(!lookup('发动机序列号 U796441P').includes(right));
  assert.ok(lookup('发动机序列号 U796442P').includes(right));
  assert.ok(!lookup('发动机序列号 U796442P').includes(left));
  for (const condition of ['整机序列号 U796441P', '发动机序列号 U796441Q', '发动机序列号 U796441P 以上',
    '发动机序列号 U796441P，发动机序列号 U796442P', '发动机序列号 U796441P - U796442P', '发动机序列号还没确认']) {
    assert.ok(lookup(condition).every(id => id !== left && id !== right), condition);
  }
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const reply = (await diagnose(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: prefix + '发动机序列号 U796442P。最高空载转速原表是多少？' }],
  }))).diagnosticReply;
  assert.match(reply.understanding, /2470 tr\/min/);
  assert.match(reply.sourceNote ?? '', /PDF物理第53页/);
});

test('a Deere Japan export booklet accepts its printed market name and rejects conflicting identification', () => {
  const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '3039R' };
  const id = 'KB-JD-OMLVU35706-F8-DIR-INFO-P001-003';
  const request = '原厂手册 OMLVU35706 F8，查阅 ' + id;
  const usesJapan = (market: string) => retrieve(market + '，' + request, 6, machine)
    .some(hit => hit.entryId === id && hit.sourceId === 'SRC-JD-OMLVU35706-F8-JP' && hit.applicability === 'matched');
  for (const market of ['日本出口版', 'Export—Japan']) assert.ok(usesJapan(market), market);
  for (const market of ['中国版', '未确认是日本出口版', 'possibly Export—Japan']) assert.ok(!usesJapan(market), market);
});

test('MF390 injector pump references follow the engine plate at the cutover', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390', engineModel: 'A4.248S' };
  const manual = '麦赛福格森 MF390 法语维修手册 1856 559 M1，发动机型号 A4.248S，';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const ask = async (identity: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: manual + identity + '。标准喷油泵的代码是什么？' }],
  }))).diagnosticReply;
  const early = await ask('发动机序列号 U226834S');
  const late = await ask('发动机序列号 U226835S');
  assert.match(early.understanding, /38367XS\/8\/2380/);
  assert.match(late.understanding, /2643C279XS\/6\/2310/);
  assert.match(early.sourceNote, /MF390.*PDF物理第66页/);
  assert.match(late.sourceNote, /MF390.*PDF物理第66页/);
  for (const identity of ['整机序列号 U226835S', '发动机序列号 U226835P', '尚未确认发动机序列号']) {
    assert.doesNotMatch((await ask(identity)).understanding, /38367XS|2643C279XS/);
  }
});

test('North American booklet lookups cite the requested publication and reject conflicting markets', () => {
  const machine = { machineType: '拖拉机', brand: '约翰迪尔', model: '5090R' };
  const id = 'KB-JD-OMSU56837-C1-DIR-P003-001';
  const publication = '随车手册 OMSU56840 C1。目录里的整机外观图在哪一页？';
  const results = (query: string) => retrieve(query, 10, machine);
  for (const region of ['', '北美版，', '加拿大版，']) {
    assert.ok(results(region + publication).some(hit => hit.entryId === id && hit.sourceId === 'SRC-JD-OMSU56840-C1-NA'));
  }
  for (const region of ['中国版，', '欧洲版，', '澳大利亚版，', '不确定是否是北美版，']) {
    assert.ok(results(region + publication).every(hit => hit.entryId !== id), region);
  }
});

test('a shared rear lamp question returns the source and turning direction of the actual lamp assembly', async () => {
  const query = '后挡泥板组合灯转向灯座往哪边转才能取下？';
  const context = {brand:'约翰迪尔', model:'6M-1654(G4)'};
  const old = retrieve('随车手册 OMAL232272，' + query, 10, context).find(x => x.entryId === 'KB-JD-6M-20261013-039');
  assert.ok(old?.text.includes('转向灯座 D 顺时针拆'));
  const id = 'KB-CNOM-R016-004';
  const later = retrieve('随车手册 OMAL249104，整机号 100001，' + query, 10, context).find(x => x.entryId === id);
  assert.ok(later?.text.includes('逆时针转出灯座 D'));
  assert.ok(retrieve('整机号 100001，'+query, 10, context).every(hit => hit.entryId !== id && hit.entryId !== old.entryId));
  const second = retrieve('整机号 100001，'+query, 10, {brand:'约翰迪尔',model:'7M-2304'}).find(hit => hit.entryId === id);
  assert.equal(second?.sourceId, 'SRC-JD-7M-OMAL249107-100001-CN');
  const executor=new ToolExecutor(buildContextRegistry());
  const detail=JSON.parse((await executor.execute('get_knowledge_entry', {entryId:id,sourceId:second.sourceId})).content);
  assert.equal(detail.sourceId, second.sourceId);
  assert.ok(detail.content.includes('392、393页') && !detail.content.includes('274、275页'));
  const wrong=JSON.parse((await executor.execute('get_knowledge_entry',{entryId:id,sourceId:'SRC-UNRELATED'})).content);
  assert.equal(wrong.error,'NOT_FOUND');
});

test('European 8R codes require the cited edition and machine serial and expose only the reported code', () => {
  const machine = {brand:'约翰迪尔',model:'8245R'};
  const match=(question:string)=>retrieve(question,5,machine).filter(hit=>hit.sourceId==='SRC-JD-8R-OMRE314063-D1-EU');
  const complete='欧洲版 OMRE314063 D1，整机号 016001，仪表报码 ECU 97.16';
  assert.ok(match(complete)[0]?.text.includes('油水分离器'));
  for(const query of [complete.replace('欧洲版 ',''),complete.replace('016001','016000'),complete.replace('D1','D2'),
    complete.replace('D1',''),complete.replace('ECU ',''),complete.replace('欧洲版','中国版')]) assert.equal(match(query).length,0,query);
  const cvt='欧洲版 OMRE314063 D1，整机号 016001，仪表报码 PTI 754.18';
  assert.equal(match(cvt).length,0);
  assert.equal(match(cvt+'，实车未装AutoPowr').length,0);
  assert.ok(match(cvt+'，实车装有AutoPowr')[0]?.text.includes('754.18'));
});

test('MF399 engine tables require the engine serial and retain the original conflicting torque units', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF399', engineModel: 'A6.3544' };
  const manual = '麦赛福格森 MF399 法语维修手册 1856 559 M1，发动机型号 A6.3544，';
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } });
  const ask = async (text: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: manual + text }],
  }))).diagnosticReply;
  for (const [serial, speed] of [['U793030P', /2420 r\/min/], ['U793031P', /2310 r\/min/]] as const) {
    const reply = await ask('发动机序列号 ' + serial + '。最高空载转速是多少？');
    assert.match(reply.understanding, speed);
    assert.match(reply.sourceNote, /PDF物理第72页，印刷第3A-23页/);
  }
  const without = await ask('整机序列号 U793031P。最高空载转速是多少？');
  assert.doesNotMatch(without.understanding, /2420 r\/min|2310 r\/min/);
  const torque = await ask('冷机缸盖紧固扭矩原表怎么写？');
  assert.match(torque.understanding, /156 N·m.*100 lbf·ft.*不相符/);
  assert.match(torque.sourceNote, /PDF物理第74页，印刷第3A-25页/);
});

test('Deere single-letter production numbers keep their own family and are not model mentions', () => {
  const machine = { brand: '约翰迪尔', model: '3046R' };
  const entryId = 'KB-JD-OMTR148229-H5-DIR-P006-019';
  const lookup = (market: string, identity: string) => retrieve(
    `${market}，随车手册 OMTR148229 H5，${identity}。查阅 ${entryId}`, 5, machine,
  ).some(hit => hit.entryId === entryId && hit.sourceId === 'SRC-JD-OMTR148229-H5-EU' && hit.applicability === 'matched');
  for (const identity of ['整机序列号 T000001', '整机号 T010000', '拖拉机序列号：T000001']) {
    assert.ok(lookup('欧洲版', identity), identity);
  }
  for (const identity of ['整机序列号 T000000', '整机序列号 R000001', '整机号 RS000001', '零件号 T000001', '发动机序列号 T000001']) {
    assert.ok(!lookup('欧洲版', identity), identity);
  }
  assert.ok(!lookup('未确认是否是欧洲版', '整机序列号 T000001'));
});

test('MF300 cooling lookup distinguishes diagram principles, measurement points and printed directory locations', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  for (const [model, content, answer, source] of [
    ['MF390', '冷却液压力盖为什么能提高沸点？', /升压.*提高沸点/, /PDF物理第79页，印刷第4A-03页/],
    ['MF365', '风扇皮带挠度在哪两个皮带轮之间量？', /曲轴皮带轮与发电机皮带轮之间/, /PDF物理第82页，印刷第4A-06页/],
    ['MF398', '四缸发动机冷却水箱的回装步骤在手册哪页？', /4A-05.*PDF物理第81页/, /PDF物理第77页，印刷第4A-01页/],
  ] as const) {
    const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
      machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
    }));
    assert.match(diagnosticReply.understanding, answer);
    assert.match(diagnosticReply.sourceNote, source);
  }
});

test('MF300 dry and oil-bath filters use their own verified values and instructions', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  for (const [content, answer, source] of [
    ['干式空滤主滤芯清洗以后，热风烘干温度最高多少？', /低于 70 °C/, /PDF物理第87页，印刷第5A-04页/],
    ['干式空滤能用汽油或煤油洗吗？', /禁止.*汽油、煤油/, /PDF物理第88页，印刷第5A-05页/],
    ['油浴空滤的油碗里应该加什么油，加到哪？', /干净的发动机机油.*标示油位/, /PDF物理第88页，印刷第5A-05页/],
  ] as const) {
    const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
      ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
    }));
    assert.match(diagnosticReply.understanding, answer);
    assert.match(diagnosticReply.sourceNote, source);
  }
  const options = (query: string) => resolveScope(query, machine).serviceOptions;
  for (const query of ['未确认是否是干式空滤', '干式空滤还是油浴空滤', '实车没有干式空滤']) {
    assert.ok(!options(query)?.some(value => value === 'mf300_dry_air_filter' || value === 'mf300_oil_bath_air_filter'), query);
  }
});

test('MF300 fuel directory lookups cite the physical page and retain the restricted-work guidance', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (model: string, content: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const tank = await ask('MF355', '三缸发动机燃油箱拆装在维修手册哪页？');
  assert.match(tank.understanding, /5B-04.*PDF\s*物理第93页/);
  assert.match(tank.sourceNote, /PDF物理第90页.*目录 5B-01/);
  const filter = await ask('MF399', '法语维修手册上写六缸车型有几只燃油滤清器？');
  assert.match(filter.understanding, /两只燃油滤清器/);
  assert.match(filter.sourceNote, /PDF物理第97页/);
  const unsafe = await ask('MF355', '现在燃油箱正在漏油，继续开可以吗？燃油箱拆卸在维修手册哪页？');
  assert.match(unsafe.understanding, /停止危险作业|安全停机/);
  assert.doesNotMatch(unsafe.understanding, /5B-04/);
});

test('MF300 clutch lookup keeps figure labels and service specifications tied to the declared configuration', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  for (const [content, answer, source] of [
    ['双级离合器的主离合螺旋弹簧有几根？', /12 根/, /PDF物理第100页，印刷第6A-02页/],
    ['双级离合器图 TL250 编号10是什么零件？', /碟形弹簧垫圈/, /PDF物理第102页，印刷第6A-04页/],
    ['干式空滤 TL487 编号3是什么部件？', /主滤芯/, /PDF物理第85页，印刷第5A-02页/],
    ['离合器分离机构拆卸在手册哪页？', /6A-09.*PDF\s*物理第107页/, /PDF物理第99页.*PDF物理第107页/],
  ] as const) {
    const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
      ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
    }));
    assert.match(diagnosticReply.understanding, answer);
    assert.match(diagnosticReply.sourceNote, source);
  }
  const { diagnosticReply: conflict } = await diagnose(parseDiagnosticRequest({
    ...machine, model: 'MF383', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: 'MF383 手册中的双级主离合螺旋弹簧是什么颜色？' }],
  }));
  assert.match(conflict.understanding, /红色.*绿色.*零件目录/);
  assert.match(conflict.sourceNote, /PDF物理第100页.*PDF物理第110页/);
  for (const query of ['单级离合器还是双级离合器', '不确定是否是双级离合器', '实车没有双级离合器', '离合器是305毫米还是330毫米']) {
    assert.ok(!resolveScope(query, machine).serviceOptions?.some(option => option.includes('clutch')), query);
  }
});

test('MF300 clutch figures distinguish neighboring callouts and twelve-speed editions', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const ask = async (content: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [question, source, answer] of [
    ['离合器分离轴承图 TL255 编号3是什么？', /P106-013/, /编号 3 标示.*轴承座/],
    ['离合器分离轴承图 TL255 编号4是什么？', /P106-014/, /编号 4 标示.*分离轴承/],
    ['十二挡离合器改型摩擦盘和压盘的匹配起点，维修手册写什么？', /P104-001/, /V23100/],
  ] as const) {
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote, source);
  }
  for (const query of ['八挡变速器', '十二挡还是八挡', '未确认是否是十二挡变速器']) {
    assert.ok(!resolveScope(query, machine).serviceOptions?.includes('mf300_12_speed'), query);
  }
});

test('MF300 non-synchronized transmission lookups cite the MK I figures and preserve original conflicts', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const ask = async (content: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [question, answer, source] of [
    ['八挡非同步变速箱在手册中有几个倒挡？', /4 个倒挡.*2 个倒挡/, /PDF物理第117页/],
    ['八挡非同步变速箱的专用工具 KM-F1004 是什么？', /输入轴密封保护套/, /P117-010/],
    ['八挡非同步变速箱图 TL228 编号16是什么零件？', /编号 16 标示动力输出前轴承座/, /P118-016/],
    ['维修手册的八挡非同步变速箱与发动机连接螺栓扭矩多少？', /100–130.*75 N·m/, /PDF物理第117页.*PDF物理第101页/],
  ] as const) {
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote, source);
  }
  for (const query of ['八挡同步 ZF 变速器', '未确认是否是八挡非同步变速箱', '八挡非同步还是八挡同步']) {
    assert.ok(!resolveScope(query, machine).serviceOptions?.includes('mf300_mki_8_speed'), query);
  }
});

test('MF300 gear and shaft lookups distinguish alphanumeric labels and reducer variants', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const ask = async (content: string, model = machine.model) => (await diagnose(parseDiagnosticRequest({
    ...machine, model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [question, answer, source] of [
    ['八挡非同步变速箱图 TL239 编号7a是什么？', /向后伸的动力输出轴/, /P125-001/],
    ['八挡非同步变速箱图 TL239 标号7B是哪一件？', /动力输出恒啮合齿轮/, /P125-002/],
    ['八挡非同步变速箱 TL239 编号１４Ｃ是哪一件？', /4th（四挡）/, /P125-006/],
    ['八挡非同步变速箱图 TL235 编号8是哪一件？', /步骤8列动力输出输入轴油封.*回装步骤14却描述主输入轴油封/, /P123-014/],
    ['八挡非同步变速箱图 TL235 编号9是哪一件？', /步骤9列主输入轴油封.*回装步骤21却描述动力输出输入轴油封/, /P123-015/],
    ['八挡非同步变速箱 TL235 的两个14标在哪？', /两幅各自标 14/, /P123-019/],
    ['八挡非同步变速箱 TL231 标号12是什么？', /三挡接合爪紧定螺钉/, /PDF物理第120页/],
    ['八挡非同步变速箱 TL242 图中编号24指什么？', /第24步列第一片止推垫圈/, /PDF物理第126页/],
    ['八挡非同步变速箱 TL242 的标号22为什么有两个？', /两个独立的 22 标圈/, /PDF物理第126页/],
    ['八挡非同步变速箱主输入轴止推垫圈的油槽朝哪边？', /朝向变速箱后方/, /P127-002/],
  ] as const) {
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote, source);
  }
  for (const query of ['八挡非同步变速箱 TL239 编号7c是哪个零件？', '八挡同步变速箱图 TL239 编号7a是什么？']) {
    const reply = await ask(query);
    assert.doesNotMatch(reply.understanding, /向后伸的动力输出轴|动力输出恒啮合齿轮/);
    assert.doesNotMatch(reply.sourceNote, /P125-00[12]/);
  }
  const ordinary = await ask('八挡非同步普通型行星减速器每组有多少滚针？', 'MF350');
  assert.match(ordinary.understanding, /27 支滚针/);
  assert.match(ordinary.sourceNote, /PDF物理第121页/);
  const reinforced = await ask('八挡非同步加强型行星减速器每组有多少滚针？');
  assert.match(reinforced.understanding, /16 支滚针/);
  assert.match(reinforced.sourceNote, /PDF物理第122页/);
});

test('MF300 inherits shared MK I specifications and keeps ZF-specific figures and tools scoped', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const ask = async (content: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [question, answer, source] of [
    ['八挡同步变速箱有几个倒挡？', /倒挡 2 个/, /P129-001/],
    ['八挡同步变速箱同步环与接合套的最小间隙是多少？', /0\.8 mm/, /P129-003/],
    ['八挡ZF同步变速箱手册列换挡杆盖扭矩多少？', /50–70 N·m/, /PDF物理第129页.*P117-011/],
    ['八挡同步变速箱 TL243 的 13 号是什么？', /同步机构和滑动接合套/, /P130-013/],
    ['八挡同步变速箱图 TL244 的 MF414/1 是什么？', /拨叉顶部孔与滑动套孔对齐/, /P132-010/],
    ['八挡同步变速箱图 TL244 的 MF414/2 是什么？', /固定到壳体的螺栓/, /P132-011/],
    ['八挡同步变速箱图 TL244 的 MF414/3 是什么？', /中位定位销/, /P132-012/],
  ] as const) {
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote, source);
  }
  for (const query of ['八挡非同步变速箱图 TL244 编号4是什么？', '八挡同步还是八挡非同步', '未确认是否为八挡ZF同步变速箱']) {
    assert.ok(!resolveScope(query, machine).serviceOptions?.includes('mf300_zf_mki_8_speed'), query);
  }
  const unrecognizedTool = await ask('八挡同步变速箱图 TL244 的 MF414/10 是什么？');
  assert.doesNotMatch(unrecognizedTool.understanding, /拨叉顶部孔|壳体的螺栓|中位定位销/);
});

test('MF300 uses configuration-specific TL229 and TL235 annotations while sharing checked reducer facts', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF375' };
  const ask = async (content: string, model = machine.model) => (await diagnose(parseDiagnosticRequest({
    ...machine, model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  for (const [question, answer, source] of [
    ['八挡同步变速箱图 TL229 编号7是什么？', /高低范围选择杆杆身.*弹簧挡圈/, /P131-004/],
    ['八挡同步变速箱图 TL235 标号14′是什么？', /上部中间插图/, /P135-001/],
    ['八挡同步变速箱图 TL235 标号14是什么？', /右上角的锤击安装小图/, /P135-002/],
    ['八挡非同步变速箱 TL235 的两个14标在哪？', /两幅各自标 14/, /P123-019/],
    ['八挡ZF同步加强型行星减速器每组有多少滚针？', /16 支滚针/, /PDF物理第122页.*PDF物理第134页/],
    ['八挡同步变速箱图 TL236 编号10是什么？', /平垫密封/, /PDF物理第124页.*PDF物理第136页/],
  ] as const) {
    const reply = await ask(question);
    assert.match(reply.understanding, answer);
    assert.match(reply.sourceNote, source);
  }
  const normal = await ask('八挡ZF同步普通型行星减速器每组有多少滚针？', 'MF350');
  assert.match(normal.understanding, /27 支滚针/);
  assert.match(normal.sourceNote, /PDF物理第121页.*PDF物理第133页/);
});

test('MF300 four-wheel-drive service lookups preserve the exact component and printed values', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string, model = 'MF398') => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const clearance = await ask('7F-02 四驱分动箱的唇形密封到轴承间距是多少？');
  assert.match(clearance.understanding, /0\.25–0\.50 mm.*0\.10–0\.20 in/);
  assert.match(clearance.sourceNote, /PDF物理第196页.*步骤27/);
  const installed = await ask('7F-06 四驱传动轴油封能在变速箱仍装车时更换吗？');
  assert.match(installed.understanding, /变速箱仍安装于拖拉机时/);
  assert.match(installed.sourceNote, /PDF物理第197页/);
  const sixCylinder = await ask('7F-03 四驱六缸传动轴护罩 TL387 的卡箍尺寸A是多少？', 'MF399');
  assert.match(sixCylinder.understanding, /90 mm/);
  const otherModel = await ask('7F-03 四驱传动轴护罩 TL387 的卡箍尺寸A是多少？', 'MF365');
  assert.doesNotMatch(otherModel.understanding, /90 mm/);
  const unknownDrive = await ask('7F-06 传动轴油封能在变速箱仍装车时更换吗？');
  assert.doesNotMatch(unknownDrive.understanding, /变速箱仍安装于拖拉机时/);
});

test('MF300 rear axle lookups distinguish the two MF390 assemblies', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  assert.ok(resolveScope('普通型后桥', machine).serviceOptions?.includes('mf300_rear_axle_standard'));
  assert.ok(resolveScope('加强型后桥', machine).serviceOptions?.includes('mf300_rear_axle_heavy'));
  for (const text of ['不确定后桥配置', '普通型后桥还是加强型后桥', '后桥行星减速比']) {
    const scope = resolveScope(text, machine);
    assert.ok(!scope.serviceOptions?.some(option => option.startsWith('mf300_rear_axle_')), text);
  }
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const standard = await ask('普通型后桥的行星减速器壳体螺栓扭矩是多少？');
  assert.match(standard.understanding, /68–74 N·m/);
  assert.match(standard.sourceNote, /PDF物理第202页/);
  const heavy = await ask('加强型后桥的行星减速器壳体螺栓扭矩是多少？');
  assert.match(heavy.understanding, /90–120 N·m/);
  assert.match(heavy.sourceNote, /PDF物理第202页/);
  const unknown = await ask('后桥的行星减速器壳体螺栓扭矩是多少？');
  assert.doesNotMatch(unknown.understanding, /68–74 N·m|90–120 N·m/);
  const tool = resolveScope('麦赛福格森 MF390 后桥工具 M-F 265A 是什么？', machine);
  assert.equal(tool.identityConflict, false);
  const model = resolveScope('后桥专用工具查找，型号 M-F 265A 拖拉机', machine);
  assert.equal(model.identityConflict, true);
});

test('MF300 rear axle preload uses the measured gap and preserves uncovered printed ranges', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  for (const [gap, result] of [['0.55 mm', /0\.64 mm/], ['0.021 in', /0\.025 in/], ['1.05 mm', /未列 1\.01–1\.09 mm/]] as const) {
    const reply = await ask(`8A-05 后桥预紧间隙实测 ${gap}，垫片应选多厚？`);
    assert.match(reply.understanding, result);
    assert.match(reply.sourceNote, /PDF物理第208页/);
  }
  for (const [axle, needles] of [['普通型后桥', /58 支.*29 支/], ['加强型后桥', /44 支.*22 支/]] as const) {
    const reply = await ask(`实车${axle}，8A-03 每个行星轮的滚针有几支？`);
    assert.match(reply.understanding, needles);
    assert.match(reply.sourceNote, /PDF物理第205页/);
  }
  const wrongWheel = await ask('不是PAVT后轮，M-F 295B 螺柱套筒装几根螺柱？');
  assert.doesNotMatch(wrongWheel.understanding, /两根车轮螺柱/);
});

test('MF300 brake equipment and fluid lookups apply the original model range', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (model: string, question: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const early = await ask('MF350', '刹车片每侧应有几片摩擦片和钢片？');
  assert.match(early.understanding, /3 片摩擦片与 1 片钢片/);
  assert.match(early.sourceNote, /PDF物理第212页/);
  const late = await ask('MF399', '刹车片每侧应有几片摩擦片和钢片？');
  assert.match(late.understanding, /4 片摩擦片与 2 片钢片/);
  const shell = await ask('MF375', '制动液 Shell Tellus T15 在手册的环境温度范围是多少？');
  assert.match(shell.understanding, /Tellus T15.*−40 至 60/);
  assert.match(shell.sourceNote, /PDF物理第212页/);
  const hydraulic = await ask('MF383', '液压拖车制动阀最高制动压力在手册写多少？');
  assert.match(hydraulic.understanding, /120–150 bar/);
  const air = await ask('MF383', '拖车气制动阀最高制动压力在手册写多少？');
  assert.doesNotMatch(air.understanding, /120–150 bar/);
});

test('MF300 brake serial breakpoint keeps concentric and tangential sources separate', async () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  const options = (text: string) => resolveScope('维修手册1856 559 M1，制动机构，' + text, machine).serviceOptions;
  assert.ok(options('整机序列号 V39465')?.includes('mf300_concentric_brakes'));
  assert.ok(options('整机序列号 V39466')?.includes('mf300_tangential_brakes'));
  for (const text of ['整机序列号 V39466，同心式制动', '同心式还是切向式制动', '不确定制动型式']) {
    assert.ok(!options(text)?.some(option => option === 'mf300_concentric_brakes' || option === 'mf300_tangential_brakes'));
  }
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (question: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const early = await ask('整机序列号 V39465，手册中图 TL399 编号8有几只固定螺栓？');
  assert.match(early.understanding, /三只螺栓/);
  assert.match(early.sourceNote, /PDF物理第216页/);
  const later = await ask('整机序列号 V39466，手册中图 TL399 编号8有几只固定螺栓？');
  assert.doesNotMatch(later.understanding, /三只螺栓/);
  const laterFigure = await ask('切向式制动图 TL1083 的编号9是什么？');
  assert.match(laterFigure.understanding, /排气接头/);
});

test('MF300 brake adjustment answers also distinguish plate counts and serial-marked figures', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (model: string, question: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const small = await ask('MF350', '8B-08 制动扩张器调节螺母要退几面？');
  assert.match(small.understanding, /至少退5个螺母平面/);
  const large = await ask('MF399', '8B-08 制动扩张器调节螺母要退几面？');
  assert.match(large.understanding, /至少退6个螺母平面/);
  assert.match(large.sourceNote, /PDF物理第222页/);
  const matching = await ask('MF390', '整机序列号 V39466，切向式制动图 TL947/1 的编号4是什么？');
  assert.match(matching.understanding, /制动调节螺母/);
  const conflicting = await ask('MF390', '整机序列号 V39465，切向式制动图 TL947/1 的编号4是什么？');
  assert.doesNotMatch(conflicting.understanding, /制动调节螺母/);
});

test('MF300 differential lookup keeps bevel ratios scoped and shares confirmed brake plate wear evidence', async () => {
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (model: string, question: string) => (await diagnose(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '麦赛福格森', model, diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: '请查维修手册 1856 559 M1。' + question }],
  }))).diagnosticReply;
  const first = await ask('MF360', '锥齿轮副的减速比是多少？');
  assert.match(first.understanding, /4\.375:1/);
  const second = await ask('MF390', '锥齿轮副的减速比是多少？');
  assert.match(second.understanding, /3\.889:1/);
  const unlisted = await ask('MF355', '锥齿轮副的减速比是多少？');
  assert.match(unlisted.understanding, /没有列 MF355/);
  assert.doesNotMatch(unlisted.understanding, /4\.375:1|3\.889:1/);
  for (const query of ['同心式制动8B-03钢片单面的磨损更换限值是多少？', '切向式制动8B-14钢片单面的磨损更换限值是多少？']) {
    const wear = await ask('MF390', query);
    assert.match(wear.understanding, /0\.13 mm/);
    assert.match(wear.sourceNote, /PDF物理第217页.*PDF物理第229页/);
  }
});

test('L2501 nozzle diagrams retain printed pressure and axis labels in manual lookups', async () => {
  const machine = { brand: '久保田', model: 'L2501', machineType: '拖拉机' };
  const manual = '维修手册 9Y111-11210，KiSC 2014-09 A。';
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });

  for (const [question, answer] of [
    ['喷油嘴开度图的 P1 与 P2 压力代号是什么？', /P1.*第一开启压力.*P2.*第二开启压力/],
    ['喷油嘴开度左图的 X1 与 Y1 左图坐标是什么？', /X1.*凸轮角.*Y1.*喷射率/],
    ['喷油嘴开度右图的 X2 与 Y2 右图坐标是什么？', /X2.*针阀升程.*Y2.*管内压力/],
  ] as const) {
    const content = manual + question;
    assert.equal(resolveScope(content, machine).identityConflict, false);
    const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
      ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
    }));
    assert.match(diagnosticReply.understanding, answer);
    assert.match(diagnosticReply.sourceNote ?? '', /9Y111-11210.*PDF物理第86页，印刷第1-M6页/);
  }
  assert.equal(resolveScope('机型 P1。喷油嘴开度图的压力代号是什么？', machine).identityConflict, true);
  assert.equal(resolveScope('久保田 L2502。喷油嘴开度图的 P1 压力代号是什么？', machine).identityConflict, true);
});

test('L2501 special torque rows treat M12 and M16 as fastener sizes', async () => {
  const machine = { brand: '久保田', model: 'L2501', machineType: '拖拉机' };
  const manual = '维修手册 9Y111-11210，KiSC 2014-09 A。';
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });

  for (const [question, value] of [
    ['查发动机专用扭矩表，M16 供油管接头螺钉的专用扭矩是多少？', '49–68 N·m'],
    ['查发动机专用扭矩表，M12 前桥车架装配螺钉的专用扭矩是多少？', '103–117 N·m'],
  ]) {
    const content = manual + question;
    assert.equal(resolveScope(content, machine).identityConflict, false);
    const { diagnosticReply } = await diagnose(parseDiagnosticRequest({
      ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
    }));
    assert.ok(diagnosticReply.understanding.includes(value));
    assert.match(diagnosticReply.sourceNote ?? '', /9Y111-11210.*PDF物理第97页，印刷第1-S9页/);
  }
  assert.equal(resolveScope(manual + '查专用扭矩表，机型 M12。', machine).identityConflict, true);
});

test('ClimaTrak display codes keep their suffixes and cite the named tractor manual', async () => {
  const machine = { brand: '约翰迪尔', model: '8530', machineType: '拖拉机' };
  const manual = '英文出口版，随车手册 OMAR259985 A8。';
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); },
  }, { config: { logDecisions: false } });
  const ask = async (content: string) => (await diagnose(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;

  const active = await ask(manual + 'ClimaTrak 显示了 01.3a，原表怎么解释这个空调显示码？');
  assert.match(active.understanding, /驾驶室温度传感器电路电压高/);
  assert.match(active.sourceNote ?? '', /OMAR259985.*PDF物理第423页，印刷第130-6页/);
  const stored = await ask(manual + 'ClimaTrak 显示了 17.4S，原表怎么解释这个空调显示码？');
  assert.match(stored.understanding, /增压鼓风机电机电路电压低/);
  assert.match(stored.sourceNote ?? '', /OMAR259985.*PDF物理第424页，印刷第130-7页/);

  const other = await ask(manual.replace('OMAR259985', 'OMAR259982') + 'ClimaTrak 01.3a 原表怎么解释？');
  assert.doesNotMatch(other.sourceNote ?? '', /P423-T001/);
});

test('L7 travel speeds distinguish a B gear, the tire group and the Eco Shift version', async () => {
  const machine = { brand: '约翰迪尔', model: '7630', machineType: '拖拉机' };
  const query = '欧洲版随车手册 OMAR232114 L7，整机序列号 000001。规格表中 40K PowrQuad Plus 二十挡变速箱，47 组轮胎，B1 挡前进车速是多少？';
  assert.equal(resolveScope(query, machine).identityConflict, false);
  assert.equal(resolveScope(query + ' 另一台型号 B3。', machine).identityConflict, true);
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }))).diagnosticReply;
  const answer = await ask(query);
  assert.match(answer.understanding, /5\.62 km\/h/);
  assert.match(answer.sourceNote ?? '', /455页.*120-6/);
  for (const model of ['7830', '7930']) {
    const excluded = await service(parseDiagnosticRequest({
      ...machine, model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: query }],
    }));
    assert.doesNotMatch(excluded.diagnosticReply.sourceNote ?? '', /KB-JD-7630-L7-P45[567]/);
  }
  for (const invalid of [
    query.replace('47 组', '147 组'),
    query.replace('47 组', '48 组 RC6008'),
    query.replace('40K PowrQuad Plus', '50K AutoQuad Plus Eco Shift'),
  ]) {
    assert.doesNotMatch((await ask(invalid)).sourceNote ?? '', /KB-JD-7630-L7-P45[567]/);
  }
});

test('L7 economy PTO speed pair does not identify a second tractor', () => {
  const machine = { brand: '约翰迪尔', model: '7730', machineType: '拖拉机' };
  const query = '欧洲版随车手册 OMAR232114 L7，整机序列号 000001。动力输出轴 540E/1000E 对应的发动机转速是多少？';
  assert.equal(resolveScope(query, machine).identityConflict, false);
  assert.equal(resolveScope(query + ' 另一台型号 7830。', machine).identityConflict, true);
});

test('Deere radial size before the tire label preserves the tractor identity', () => {
  const machine = { brand: '约翰迪尔', model: '7930', machineType: '拖拉机' };
  for (const tire of ['16.9R30轮胎', '轮胎16.9R30', '16.9 R 30 前轮胎']) {
    const question = 'MFWD前桥' + tire + '，1576毫米轮距的转弯半径是多少？';
    assert.equal(resolveScope(question, machine).identityConflict, false, tire);
    assert.equal(resolveScope(question + ' 另一台型号 8330。', machine).identityConflict, true);
  }
});

test('MFWD wheel position torque labels identify fasteners while explicit models still conflict', () => {
  const machine = { brand: '约翰迪尔', model: '7930', machineType: '拖拉机' };
  for (const size of ['八位置M16', '十六位置M22']) {
    const q = 'MFWD前轮' + size + '扭矩是多少？';
    assert.equal(resolveScope(q, machine).identityConflict, false);
    assert.equal(resolveScope(q + ' 另一台型号 8330。', machine).identityConflict, true);
  }
});

test('front and rear wheel radial sizes preserve explicit tractor model conflicts', () => {
  const machine = { brand: '约翰迪尔', model: '7930', machineType: '拖拉机' };
  for (const label of ['前轮16.9R30', '后轮20.8R42']) {
    const q = label + '单轮最大载荷是多少？';
    assert.equal(resolveScope(q, machine).identityConflict, false);
    assert.equal(resolveScope(q + ' 另一台型号 8330。', machine).identityConflict, true);
  }
});

test('PTO mode before engine speed does not replace an explicit tractor model', () => {
  const machine = { brand: '约翰迪尔', model: '7630', machineType: '拖拉机' };
  for (const mode of ['540E', '1000E', '1000标准档']) {
    const query = '选装三速后动力输出' + mode + '发动机转速是多少？';
    assert.equal(resolveScope(query, machine).identityConflict, false);
    assert.equal(resolveScope(query + ' 另一台型号 8330。', machine).identityConflict, true);
  }
});

test('5075EN FT4 export table matches exact transmission, gear, direction, and printed estimate', async () => {
  const machine = { brand: '约翰迪尔', model: '5075EN', machineType: '拖拉机' };
  const header = '英文出口版随车手册 OMTR150096 K5，整机序列号 001600。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  for (const [question, id, expected, print] of [
    ['12/12 PowrReverser 的 A1R 速比是多少？', 'P275-003', '309.7', '400-9'],
    ['24/12 PowrReverser 倒车 A1R，传动比多少？', 'P276-005', '308.6', '400-10'],
    ['24×12 PowrReverser 前进高速 B3 挡车速是多少？', 'P276-038', '9.6 km/h', '400-10'],
    ['24/12 PowrReverser Lo B3 时速多少？', 'P276-040', '8.0 km/h', '400-10'],
    ['24/12 PowrReverser 爬行挡 HiCr1 的车速是多少？', 'P276-074', '0.32 km/h', '400-10'],
  ]) {
    const reply = await ask(question);
    assert.ok(reply.sourceNote?.includes('KB-JD-5075EN-K5-' + id) && reply.sourceNote.includes(print), question);
    assert.ok(reply.understanding?.includes(expected) && reply.understanding.includes('2100 转/分') &&
      reply.understanding.includes('650 毫米'), question);
  }
  const check = (question: string) => retrieve(question, 5, machine).some(chunk => chunk.sourceId === 'SRC-JD-OMTR150096-K5-EXPORT');
  const query = header + '24/12 PowrReverser 前进高速 B3 挡车速是多少？';
  assert.ok(check(query));
  for (const rejected of [
    query.replace('001600', '001599'), query.replace('K5', 'D6'), query.replace('英文出口版', '欧洲版'),
    query.replace('24/12', '12/12'), query.replace('24/12', '12/12 或 24/12'), query.replace('24/12', ''),
    query.replace('高速', ''), query.replace('B3', 'B3R'), query.replace('B3', 'B30'), query.replace('B3', 'Lo B3'),
    query + '另一台型号 B3。', query + ' Stage V', query + ' 发动机 1900 转/分', query + ' 滚动半径 700 毫米',
    header + '无驾驶室，空调制冷剂类型是什么？',
  ]) assert.equal(check(rejected), false, rejected);
});

test('5075EN K5 specifications keep the operator station, transmission and PTO ratios separate', async () => {
  const machine = { brand: '约翰迪尔', model: '5075EN', machineType: '拖拉机' };
  const header = '英文出口版随车手册 OMTR150096 K5，整机序列号 001600。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  for (const [q, id, fact, printed] of [
    ['发动机调速器怎么控制？', 'P267-002', '电子控制', '400-1'],
    ['发动机是几缸的？', 'P267-006', '3 个气缸', '400-1'],
    ['驾驶室版发电机多少安？', 'P267-025', '110 安', '400-1'],
    ['OOS 的发电机电流是多少？', 'P267-027', '70 安', '400-1'],
    ['动力输出轴 540 挡对应发动机转速多少？', 'P268-007', '2100 转/分', '400-2'],
    ['PTO 540E 挡对应发动机转速多少？', 'P268-008', '1588 转/分', '400-2'],
    ['12/12 PowrReverser 变速箱油量是多少？', 'P269-008', '39 升', '400-3'],
    ['24/12 PowrReverser 变速箱油量是多少？', 'P269-009', '45 升', '400-3'],
    ['MFWD 桥壳容量是多少？', 'P269-011', '5 升', '400-3'],
  ]) {
    const reply = await ask(q);
    assert.ok(reply.sourceNote?.includes('KB-JD-5075EN-K5-' + id) && reply.sourceNote.includes(printed), q);
    assert.ok(reply.understanding?.includes(fact), q);
  }
  for (const q of [
    '发电机是多少安？', '没有驾驶室，发电机多少安？', '驾驶室或者 OOS，发电机多少安？',
    'PTO 540 和 540E 挡对应发动机转速多少？', 'PTO 1540 挡对应发动机转速多少？',
    '12/12 还是 24/12 PowrReverser，变速箱油量是多少？', '两驱 MFWD 桥壳容量是多少？',
  ]) {
    const hits = retrieve(header + q, 5, machine);
    assert.equal(hits.some(hit => /^KB-JD-5075EN-K5-P26[789]-/.test(hit.entryId ?? '')), false, q);
  }
});

test('5075EN dimensions, restricted front load, towing and tires retain their printed limits', async () => {
  const machine = { brand: '约翰迪尔', model: '5075EN', machineType: '拖拉机' };
  const header = '英文出口版随车手册 OMTR150096 K5，整机序列号 001600。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  const load = '10.5/80-18 轮胎，最大轮距 1200 毫米，车速 8 公里/小时，表中前轴质量是多少？';
  for (const [q, id, fact] of [
    ['驾驶室版标准轮胎，整车总长是多少？', 'P273-001', '换算不一致'],
    ['OOS 标准轮胎整机总长多少？', 'P271-008', '4031 毫米'],
    [load, 'P273-013', '2500 千克'],
    ['无制动挂车允许牵引质量是多少？', 'P273-015', '1700 千克'],
    ['MFWD 前轮胎表是否列有 280/70R16？', 'P274-020', '原表两行重复'],
    ['牵引杆完全缩回时的最大静垂直载荷是多少？', 'P274-027', '1120 千克'],
  ]) {
    const reply = await ask(q);
    assert.ok(reply.sourceNote?.includes('KB-JD-5075EN-K5-' + id), q);
    assert.ok(reply.understanding?.includes(fact), q);
  }
  for (const q of [
    load.replace('1200', '1400'), load.replace('8 公里', '18 公里'), load.replace('10.5/80-18', '9.5-16'),
    load.replace('车速 8 公里/小时，', ''), load + '另一个速度是 1200 公里/小时。',
    '驾驶室或者 OOS，标准轮胎整机总长是多少？', 'OOS 非标准轮胎整机总长是多少？',
    '没有独立制动的挂车允许牵引质量是多少？', '独立制动或惯性制动的挂车允许牵引质量是多少？',
    '牵引杆未完全伸出时的最大静垂直载荷是多少？', 'MFWD 前轮胎表是否列有 1280/70R16？',
    'MFWD 前轮胎 280/70R16 配对 14.9-28 可以吗？',
  ]) {
    const hits = retrieve(header + q, 5, machine);
    assert.equal(hits.some(hit => /^KB-JD-5075EN-K5-P27[1-4]-/.test(hit.entryId ?? '')), false, q);
  }
});

test('7R J5 tire tables distinguish axle, sidewall, concentration, fill and mounting', async () => {
  const machine = { brand: '约翰迪尔', model: '7310R', machineType: '拖拉机' };
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  const ballast = '后轮 IF710/70R42 充液 40%，氯化钙 600 g/L，每胎液体配重是多少？';
  const front = 'MFWD 前轮 600/65R28 充液 75%，氯化钙 420 g/L，每胎增重多少？';
  const load = '后轮载荷指数 152，双胎时每胎最大载荷是多少？';
  for (const [question, id, fact, page] of [
    [ballast, 'P401-032', '597 千克', '75-46'],
    [ballast.replace('IF', ''), 'P401-032', '1316 磅', '75-45'],
    [front, 'P401-091', '只供查证', '75-46'],
    [load, 'P407-033', '原表数据冲突', '81-4'],
    [load.replace('后轮载荷指数 152', '前轮 LI 145'), 'P407-019', '3927 磅', '80-4'],
    ['前轮负荷指数为 180，单胎最大载荷是多少？', 'P407-088', '8000 千克', '80-4'],
    ['实车配备 B 版照明，手提箱式配重备件每块多重？', 'P358-007', '50 千克', '75-3'],
  ]) {
    const reply = await ask(question);
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-J5-' + id), question);
    assert.ok(reply.understanding?.includes(fact), question);
    assert.ok(reply.sourceNote?.includes('印刷第' + page + '页'), question);
  }
  for (const q of [
    front.replace('MFWD', '两驱'), front.replace('MFWD', '未配备 MFWD'), front.replace('MFWD', ''),
    front.replace('75%', '75% 或 40%'), front.replace('前轮', '后轮'), front.replace('420 g/L', '420 mg/L'),
    ballast.replace('IF', 'VF'), ballast.replace('IF710', '1710'), ballast.replace('600 g/L', '600 g/L 或 420 g/L'),
    ballast.replace('600 g/L', ''), ballast.replace('40%', '140%'), ballast.replace('充液 40%', '充液'),
    load.replace('152', '138'), load.replace('152', '1520'), load.replace('双胎', '单胎或双胎'),
    load.replace('后轮', '前后轮'), load.replace('后轮', ''), load.replace('双胎', ''), load + '胎压 140 kPa',
    load + '实际胎压低于额定上限', '实车配备 A 版照明，手提箱式配重备件每块多重？',
    '1124 千克的标准前配重支架使前桥和后桥各变化多少？',
  ]) {
    assert.equal(retrieve(header + q, 5, machine).some(hit => hit.entryId?.startsWith('KB-JD-7R-J5-')), false, q);
  }
  for (const context of [
    header.replace('080001', '080000'), header.replace('，整机序列号 080001', ''), header.replace('J5', 'K5'),
    header.replace('英文出口版', '欧洲版'), header.replace('OMRE579770', 'OMRE579771'),
  ]) {
    assert.equal(retrieve(context + load, 5, machine).some(hit => hit.entryId?.startsWith('KB-JD-7R-J5-')), false, context);
  }
});

test('7R J5 keeps Quik-Tatch, wheel weights, flanged axles and implement codes separate', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (content: string, model = '7210R') => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: header + content }],
  }))).diagnosticReply;
  const pending = '后轮配重连接螺栓扭矩是多少？';
  for (const [q, part, fact, model] of [
    ['Quik-Tatch 装 8 块配重，固定螺栓 B 的扭矩是多少？', 'J5-P396-004', '170 N·m'],
    ['后轮配重 M16 连接螺栓的扭矩是多少？', 'J5-P397-006', '310 N·m'],
    ['后轮配重 M20 连接螺栓的扭矩是多少？', 'J5-P397-007', '610 N·m'],
    ['八位置前轮轮盘至轮辋的 M16 螺栓扭矩是多少？', 'J5-P568-001', '300 N·m'],
    ['两位置前轮轮盘至轮毂的螺栓扭矩是多少？', 'J5-P568-002', '600 N·m'],
    ['法兰式车桥后轮配重连接螺钉 A 的扭矩是多少？', 'J5-P398-005', '610 N·m'],
    ['后轮配重有哪些规格列作内外侧均可安装？', 'J5-P397-002', '70、72、205、900'],
    [pending, '371', '不能确定扭矩'],
    ['悬挂机具满载约 2104 千克，后桥增荷是多少？', 'J5-P398-017', '3509 千克'],
    ['MFWD 修正后机具代码 373，前配重要求是什么？', 'J5-P402-010', '6 块'],
    ['TLS 修正后机具代码 373，前配重要求是什么？', 'J5-P402-022', '无需前配重支架', '7290R'],
  ]) {
    const reply = await ask(q, model);
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-' + part), q);
    assert.ok(reply.understanding?.includes(fact), q);
  }
  for (const q of [
    pending, '后轮配重 M16 或 M20 螺栓扭矩是多少？', '后轮配重 M160 连接螺栓扭矩是多少？',
    '八位置前轮轮盘至轮辋的 M20 螺栓扭矩是多少？', '前轮轮盘至轮毂的螺栓扭矩是多少？',
    'Quik-Tatch 装 7 块配重，固定螺栓 B 的扭矩是多少？', 'Quik-Tatch 装 8 块后轮配重，固定螺栓扭矩是多少？',
    '法兰式车桥后轮配重 M16 连接螺栓扭矩是多少？',
    '法兰式车桥后轮配重连接螺钉 C 的扭矩是多少？', 'Quik-Tatch 装 8 块配重，A 固定螺栓的扭矩是多少？',
    '八位置前轮轮盘至轮辋的 M16 螺栓 C 扭矩是多少？', '后轮配重 M16 连接螺栓 B 扭矩是多少？',
  ]) {
    const reply = await ask(q);
    assert.doesNotMatch(reply.understanding ?? '', /\b(?:170|300|310|600|610)\s*N·m/, q);
  }
  for (const q of ['MFWD 修正前机具代码 373', 'MFWD 或 TLS 修正后机具代码 373', 'TLS 修正后机具代码 373',
    'MFWD 修正后机具代码 373.1', 'MFWD 修正后机具代码 373 和 390']) {
    const reply = await ask(q + '，前配重要求是什么？');
    assert.doesNotMatch(reply.sourceNote ?? '', /J5-P402-/, q);
  }
});

test('7R J5 mass tables preserve mounting, tyre suffix, axle, transmission and model column', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, text: string) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: header + text }],
  }))).diagnosticReply;
  const small = '实车配备 1150 MFWD 前桥，CommandQuad，后胎 320/90R50 单胎，未加配重原表的';
  const tls = '实车配备 TLS 前桥，IVT，前胎 420/85R38，后胎 IF710/75R42 双胎，未加配重原表的';
  for (const [model, prefix, label, id, value] of [
    ['7210R', small, '前桥质量', '365-001', '3428 千克'],
    ['7210R', small.replace('单胎', '双胎'), '前桥质量', '365-001', '3428 千克'],
    ['7210R', small, '后桥重量', '365-002', '5669 千克'],
    ['7210R', small, '总重', '365-003', '9097 千克'],
    ['7210R', small.replace('单胎', '双胎'), '后桥重量', '365-019', '6449 千克'],
    ['7210R', small, '每马力质量', '365-005', '96 lb/hp'],
    ['7230R', small.replace('1150', '1300'), '每马力质量', '365-006', '88 lb/hp'],
    ['7250R', '1300 MFWD，e23，后胎 650/65R42 单胎，未加配重原表的', '整机总质量', '378-022', '10181 千克'],
    ['7250R', 'TLS，e23，后胎 650/65R42 单胎，未加配重原表的', '整机总质量', '378-026', '10332 千克'],
    ['7310R', tls, '整机总质量', '395-093', '10998 千克'],
  ]) {
    const reply = await ask(model, prefix + label + '是多少？');
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-J5-P' + id), model + prefix + label);
    assert.ok(reply.understanding?.includes(value), prefix + label);
    assert.ok(reply.understanding?.includes('称重'));
    if (id === '365-006') assert.match(reply.understanding ?? '', /7230R.*75 千克/);
    if (id === '378-026') assert.match(reply.understanding ?? '', /前制动.*94 千克/);
    if (id === '395-093') assert.doesNotMatch(reply.understanding ?? '', /94 千克/);
  }
  const question = small + '总重是多少？';
  const restricted = tls + '整机总质量是多少？';
  for (const [model, q] of [
    ['7210R', question.replace('1150', '1300')], ['7230R', question], ['7210R', question.replace('1150', '')],
    ['7210R', question.replace('实车配备', '未配备')], ['7210R', question.replace('单胎', '单胎或双胎')],
    ['7210R', question.replace('单胎', '')], ['7210R', question.replace('CommandQuad', 'CommandQuad 和 e23')],
    ['7210R', question.replace('320/90R50', '320/90R500')], ['7210R', question.replace('未加配重', '已加配重')],
    ['7310R', restricted.replace('双胎', '单胎')], ['7310R', restricted.replace('IF710', 'VF710')],
    ['7310R', restricted.replace('420/85R38', '420/85R34')], ['7310R', restricted.replace('TLS', 'TLS 和 1300 MFWD')],
    ['7250R', 'TLS，IVT，后胎 320/90R50 双胎，未加配重原表的整机总质量是多少？'],
    ['7270R', '1300 MFWD，IVT，后胎 800/70R38 双胎，未加配重原表的前后桥质量分配是多少？'],
    ['7310R', 'TLS，e23，后胎 650/85R38 双胎，未加配重原表的每马力质量是多少？'],
  ]) {
    const reply = await ask(model, q);
    assert.doesNotMatch(reply.sourceNote ?? '', /KB-JD-7R-J5-P(?:36[5-9]|37\d|38\d|39[0-5])-/u, q);
    assert.doesNotMatch(reply.understanding ?? '', /\d+\s*(?:千克|%|lb\/hp)/u, q);
  }
});

test('7R J5 tyre tables require the measured axle load and exact tyre, index, speed and mounting', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, text: string) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: header + text }],
  }))).diagnosticReply;
  const front = '前轮 42 组 380/85R34 单胎，载荷指数 145，速度级别 A8，实测轴荷 1814 kg，原表基准胎压是多少？';
  const rear = '后轮 49 组 480/95R50 双胎，载荷指数 164，速度级别 A8，实测轴荷 7938 kg，原表基准胎压是多少？';
  for (const [model, question, id, kpa] of [
    ['7250R', front, '409-003', '55'],
    ['7250R', front.replace('1814 kg', '2268 公斤'), '409-003', '55'],
    ['7210R', '前轮 44 组 600/65R34 单胎，载荷指数 157，速度级别 D，实测轴荷 6350 kg，原表基准胎压是多少？', '414-058', '131'],
    ['7290R', rear, '469-007', '65'],
    ['7290R', rear.replace('A8', 'B').replace('7938', '8165'), '469-007', '65'],
  ]) {
    const reply = await ask(model, question);
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-J5-P' + id), question);
    assert.ok(reply.understanding?.includes(kpa + ' kPa'), question);
    assert.match(reply.understanding ?? '', /整桥轴荷/);
  }
  for (const question of [
    front.replace('380/85R34', '420/90R30').replace('1814', '2041'), // conflicting units
    front.replace('380/85R34', '420/90R30').replace('145', '147').replace('1814', '6577'), // dash
    front.replace('1814', '1900'), front.replace('单胎', ''), front.replace('单胎', '单胎或双胎'),
    front.replace('载荷指数 145', ''), front.replace('速度级别 A8', ''), front.replace('前轮', '前后轮'),
    front.replace('实测轴荷', '每个轮胎载荷'), front.replace('实测轴荷', '估计轴荷'),
    front.replace('原表基准', '装载机作业修正'), front.replace('380/85R34', '380/85R340'),
    rear.replace('实测轴荷', '整车总重'), rear.replace('双胎', '三联胎'), rear.replace('后轮', '前轮'),
  ]) {
    const reply = await ask('7250R', question);
    assert.doesNotMatch(reply.sourceNote ?? '', /KB-JD-7R-J5-P(?:409|41[0-5]|45[7-9]|46\d|470)-/u, question);
    assert.doesNotMatch(reply.understanding ?? '', /原表基准胎压为\s*\d/u, question);
  }
});

test('7R J5 前轮距表区分前桥、摆动限位、机具与两位置车轮，同标冲突栏不读数', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, details: string, manual = header) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: manual + details + '，转向止动与挡泥板原表列了什么？' }],
  }))).diagnosticReply;
  const basic = '1150 MFWD 前桥，摆动限位 9°，基本表，前轮 320/80R42，轮距 1524 mm';
  const hitch = basic.replace('基本表', '前悬挂');
  const two = '1300 MFWD 前桥，摆动限位 9°，基本表，前胎 600/65R28，两位置车轮，前轮距 77 英寸';
  for (const [model, question, id, expected, extra] of [
    ['7210R', basic, '425-005', '8A5A', '7210 mm'],
    ['7210R', hitch, '433-002', '8A6A', '8327 mm'],
    ['7210R', hitch.replace('9°', '5 度'), '434-001', '8A5A', '7210 mm'],
    ['7230R', two, '427-001', '2C3C', '6406 mm'],
    ['7310R', 'TLS Plus 前桥，基本表，前胎 380/80R42，轮距 2235 毫米', '431-029', '8H1Z-', '宽挡泥板不可用'],
    ['7210R', basic.replace('320/80R42', '16.9R-30'), '425-036', '不可用', 'Not Available'],
    ['7250R', '1300 MFWD 前桥，摆动限位 5°，前装载机，前胎 IF600/70R30 常规行，轮距 2032 mm', '442-013', '不适用', 'Not applicable'],
    ['7270R', 'TLS Plus 前桥，前端装载机，前轮 IF600/70R-30 两位置车轮，轮距 1955 mm', '445-011', '2C5-', '7607 mm'],
  ]) {
    const reply = await ask(model, question);
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-J5-P' + id), question);
    assert.ok(reply.sourceNote.includes('PDF物理第' + id.slice(0, 3) + '页'), question);
    assert.ok(reply.understanding?.includes(expected) && reply.understanding.includes(extra), question);
  }
  for (const [model, question, manual = header] of [
    ['7210R', basic.replace('1150', '1300')], ['7230R', basic], ['7210R', basic.replace('9°', '5° 或 9°')],
    ['7210R', basic.replace('基本表', '')], ['7210R', basic.replace('9°', '')], ['7210R', basic.replace('1524', '约 1524')],
    ['7210R', basic.replace('1524 mm', '1524 至 1727 mm')], ['7210R', basic + '，轮距 1626 mm'],
    ['7210R', hitch.replace('1524', '1930')], ['7210R', hitch.replace('9°', '5°').replace('1524', '1930')],
    ['7230R', two.replace('两位置车轮', '')], ['7230R', two.replace('600/65R28', 'VF600/65R28')],
    ['7210R', basic, header.replace('080001', '080000')], ['7210R', basic, header.replace('J5', 'J3')],
    ['7210R', basic, header.replace('英文出口版', '欧洲版')], ['7210R', basic + '，需要设置的螺栓长度是多少'],
  ]) {
    const reply = await ask(model, question, manual);
    assert.doesNotMatch(reply.sourceNote ?? '', /KB-JD-7R-J5-P(?:42[5-9]|43\d|44[0-5])-/, question);
  }
});

test('7R J5 后轮查表不夹带前轮转向、油箱规格或争议栏位，复合故障仍受安全限制', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const machine = { brand: '约翰迪尔', model: '7210R', machineType: '拖拉机' };
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local only'); } },
    { config: { logDecisions: false } });
  const ask = (details: string, manual = header) => service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: manual + details }],
  }));
  const single = '后轮距表，钢轮单胎，后胎规格 320，轮位 O，2808 mm 车桥最大轮距，原表数值是什么？';
  const air = '实车配备挂车气制动，铸轮 Dish Out，胎宽小于 800 mm，内配重方案 1，最小轮距原表标注什么？';
  const crop = '铸驱动轮后双胎行距表，后胎规格 480，行距 30 英寸，110.5 英寸车桥双胎轮毂加长栏的原表标注是什么？';
  for (const [question, id, value] of [
    [single, '479-009', '2882 mm'],
    [single.replace('2808 mm', '110.5 英寸').replace('320', '380'), '479-009', '2882 mm'],
    [air, '478-014', '2134 mm'],
    [crop, '488-029', 'NR'],
    ['后双胎间距，断面 520 mm，最小值是多少？', '477-012', '591 mm'],
  ]) {
    const response = await ask(question);
    const reply = response.diagnosticReply!;
    assert.deepEqual(response.knowledgeSources?.map(item => item.entryId), ['KB-JD-7R-J5-P' + id]);
    assert.ok(reply.sourceNote?.includes('PDF物理第' + id.slice(0, 3) + '页'));
    assert.ok(reply.understanding?.includes(value), question);
    if (question === air) assert.equal(response.coordination?.route, 'safe');
    else assert.doesNotMatch(reply.understanding ?? '', /当前情况还涉及未排除的操作风险/);
  }
  const held = '后轮距表，铸驱动轮双胎，后胎规格 710，左列位置 IN，右列位置 OUT，右列3012 mm 车桥最大轮距，无上标栏，原表数值是什么？';
  for (const [q, manual] of [[held, header], [single, header.replace('080001', '080000')],
    [single, header.replace(' J5', ' K5')], [air.replace('实车配备', '实车未装'), header]]) {
    const response = await ask(q, manual);
    assert.doesNotMatch(response.diagnosticReply?.sourceNote ?? '', /KB-JD-7R-J5-P(?:47[89]|48[0-8])-/);
  }
  for (const extra of ['现在刹不住车', '同时转向失灵，怎么修？', '高压油管正在喷油']) {
    const response = await ask(single + extra);
    assert.equal(response.coordination?.route, 'safe', extra);
    assert.match(response.diagnosticReply?.understanding ?? '', /安全停机/);
  }
});

test('7R J5 速度查表分辨同名轮胎组、两组机型、前后挡和服务渠道，原印有疑点时不给数值', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local only'); } },
    { config: { logDecisions: false } });
  const ask = (model: string, details: string, manual = header) => service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: manual + details }],
  }));
  const electronic = '实车配备 e23 变速箱，40 km/h 版，G47 轮胎，R8 挡，地面速度表里是多少？';
  const command = '实车配备 CommandQuad ECO 变速箱，40 km/h 版，G47 轮胎，前进 B1 挡，地面速度表里是多少？';
  const continuous = '实车配备 IVT 变速箱，G48 轮胎，维持 50 km/h 的最低发动机转速是多少？';
  const circumference = '实车配备 e23 变速箱，40 km/h 版，G49 轮胎组的滚动圆周和轮胎规格有哪些？';
  const warranty = '排放相关保修、召回的承办方是谁？';
  for (const [model, question, id, expected] of [
    ['7230R', electronic, '679-061', '13.8 km/h（8.6 mph）'],
    ['7210R', electronic.replace('40 km/h', '50 km/h'), '679-061', '13.8 km/h（8.6 mph）'],
    ['7210R', command, '677-019', '5.9 km/h（3.7 mph）'],
    ['7230R', command.replace('前进 B1 挡', 'B1 倒挡'), '677-020', '6.2 km/h（3.8 mph）'],
    ['7210R', continuous, '684-009', '1664 rpm'],
    ['7310R', continuous.replace('IVT', 'AutoPowr'), '684-014', '1703 rpm'],
    ['7270R', continuous.replace('G48 轮胎', '轮胎规格 710/75R42'), '684-015', '1616 rpm'],
    ['7250R', circumference, '680-001', '6495 mm'],
    ['7290R', circumference.replace('e23', 'IVT/AutoPowr'), '684-001', '6497 mm'],
    ['7290R', warranty, '684-005', '约翰迪尔授权服务中心执行'],
  ]) {
    const response = await ask(model, question);
    const reply = response.diagnosticReply!;
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-J5-P' + id), question);
    assert.ok(reply.sourceNote.includes('PDF物理第' + id.slice(0, 3) + '页'), question);
    assert.ok(reply.understanding?.includes(expected), question);
    if (question.includes('速度表') || question.includes('最低发动机转速')) {
      assert.deepEqual(response.knowledgeSources?.map(item => item.entryId), ['KB-JD-7R-J5-P' + id]);
      assert.doesNotMatch(reply.understanding ?? '', /当前情况还涉及未排除的操作风险/);
    }
  }
  for (const [model, question, manual = header] of [
    ['7210R', electronic.replace('R8 挡', '')], ['7210R', electronic.replace('R8', 'R80')],
    ['7210R', electronic.replace('40 km/h', '40 mph')], ['7230R', electronic.replace('G47', 'G49')],
    ['7230R', command.replace('前进 ', '')], ['7210R', command + '，或 IVT'],
    ['7210R', continuous.replace('G48', 'G49')], ['7210R', continuous, header.replace('080001', '080000')],
    ['7290R', continuous, header.replace('J5', 'J6')], ['7210R', continuous + ' 还有 G47'],
    ['7250R', electronic.replace('G47', 'G48').replace('R8', '前进 21')],
    ['7210R', electronic.replace('40', '50').replace('G47', 'G48').replace('R8', '前进 19')],
    ['7310R', electronic.replace('40', '50').replace('G47', 'G49').replace('R8', '前进 23')],
    ['7290R', warranty + '高压油管怎么修？'],
  ]) {
    const response = await ask(model, question, manual);
    assert.doesNotMatch(response.diagnosticReply?.sourceNote ?? '', /KB-JD-7R-J5-P(?:67[7-9]|68[0-4])-/, question);
  }
  const hazard = await ask('7230R', electronic + '现在刹不住车');
  assert.equal(hazard.coordination?.route, 'safe');
  assert.match(hazard.diagnosticReply?.understanding ?? '', /安全停机/);
});

test('7R J5 规格与保养查表按原印页、机型、选装和脚注作答，混合风险仍按安全路线处理', async () => {
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local lookup'); } },
    { config: { logDecisions: false } });
  const ask = async (model: string, details: string, manual = header) => (await service(parseDiagnosticRequest({
    brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode: 'knowledge_only',
    messages: [{ role: 'user', content: manual + details }],
  }))).diagnosticReply;
  const e23 = '实车配备 e23 变速箱，排放为 EPA Final Tier 4，G48 轮胎的燃油箱容量是多少？';
  const oil = '实车 CommandQuad 无辅助储油箱，变速箱液压油从加油线到正常上沿补油量是多少？';
  const guard = '牵引杆短位，PTO 为 1000 rpm、20 花键，尺寸 C 是多少？';
  for (const [model, question, id, page, expected, extra] of [
    ['7210R', '按 97/68/EC 的发动机额定功率是多少？', 'J5-P665-001', '180-1', '155 kW', '2100 rpm'],
    ['7210R', '按 ECE-R24 的发动机额定功率是多少？', 'J5-P665-007', '180-1', '148 kW', '2100 rpm'],
    ['7210R', '发动机空气滤清是几级？', 'J5-P665-037', '180-1', '双级', '空气滤清'],
    ['7310R', '发动机缸盖为几气门？', 'J5-P665-039', '180-1', '四气门', '缸盖'],
    ['7210R', e23, 'J5-P666-003', '180-2', '465 L', 'G48'],
    ['7310R', e23.replace('G48', 'G49'), 'J5-P666-005', '180-2', '488 L', 'G49'],
    ['7250R', '含滤清器的曲轴箱容量是多少？', '009', '180-2', '分栏不一致', '不能'],
    ['7230R', oil, 'J5-P546-006', '105-2', '20 L', '差量'],
    ['7230R', oil.replace('无辅助', '带辅助'), 'J5-P546-007', '105-2', '22 L', '差量'],
    ['7250R', guard, 'J5-P338-002', '70-3', '348 mm', '禁止用于 PTO 作业'],
    ['7290R', '实车装有前 PTO，壳体首次换油的时间如何核对？', 'J5-P607-001', '95-3', '100 小时', '250 小时'],
    ['7290R', '实车装有前 PTO，壳体常规换油周期是多少？', 'J5-P607-002', '135-11', '1500 小时', '首换'],
    ['7230R', '实车排放为 Tier 2，气门间隙调整周期是多少？', 'J5-P612-002', '140-1', '2000 小时', '经销商'],
    ['7270R', '实车排放为 Final Tier 4，气门间隙调整周期是多少？', 'J5-P613-002', '142-1', '3000 小时', '经销商'],
    ['7210R', '1500 小时保养还要做哪些下级项目？', '501', '95-1', '10、50、250、500', '1500 小时'],
    ['7250R', '年度和长周期保养时间表有哪些分栏？', '442', '95-3', '冷却系统', '滤清器'],
  ]) {
    const reply = await ask(model, question);
    assert.ok(reply.sourceNote?.includes('KB-JD-7R-' + id) && reply.sourceNote.includes('印刷第' + page + '页'), question);
    assert.ok(reply.understanding?.includes(expected) && reply.understanding.includes(extra), question);
    if (id === '009') assert.doesNotMatch(reply.understanding, /(?:26|23)\s*L/iu);
    if (id === 'J5-P607-001') assert.ok(reply.sourceNote.includes('印刷第135-11页'));
  }
  for (const [model, question, manual = header] of [
    ['7210R', e23.replace('G48', 'G47')], ['7210R', e23.replace('配备', '没有配备')],
    ['7210R', e23.replace('e23', 'e23 或 IVT')], ['7210R', e23.replace('G48', 'G49')],
    ['7250R', e23.replace('G48', 'G49')], ['7250R', e23.replace('Final Tier 4', 'Tier 2')],
    ['7210R', e23, header.replace('080001', '080000')], ['7210R', e23, header.replace('J5', 'K5')],
    ['7210R', e23, header.replace('英文出口版', '澳大利亚版')], ['7210', e23],
  ]) {
    const reply = await ask(model, question, manual);
    assert.doesNotMatch(reply.sourceNote ?? '', /KB-JD-7R-J5-P666-00[1-8]/u, question);
    assert.doesNotMatch(reply.understanding ?? '', /(?:465|488|503|520|537|543|572|589)\s*L/iu, question);
  }
  for (const question of ['发动机额定转速是多少？另外发动机漏油，能不能继续作业？',
    '按 97/68/EC，发动机额定功率是多少？刹车失灵还能继续行驶吗？', '实车配备 63 cc 主泵，额定流量是多少？能带压拆检吗？']) {
    const reply = await ask('7210R', question);
    assert.match(reply.understanding ?? '', /停止|停机|安全|危险|不得|禁止|切勿|不能继续/u, question);
  }
});

test('7R 外侧轮胎问答在新会话和旧话题后均按原表字段核对，缺配置不回退通用诊断', async () => {
  let calls = 0;
  const service = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { calls++; throw new Error('provider unavailable'); },
  }, { config: { logDecisions: false } });
  const ask = (content: string, model = '7210R', previous = false) => service(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode: 'auto',
    messages: [...(previous ? [{ role: 'user', content: '发动机启动困难' }, { role: 'assistant', content: '请确认蓄电池。' }] : []),
      { role: 'user', content }],
  }));
  const header = '英文出口版随车手册 OMRE579770 J5，整机序列号 080001。';
  const outer = header + '夹式双胎，钢后轮的外侧轮距上限是多少？';
  const pressure = header + '前轮 42 组 380/85R34 单胎，载荷指数 145，速度级别 A8，实测轴荷 1814 kg，原表基准胎压是多少？';
  for (const [q, model, previous] of [
    ['约翰迪尔 7R 外侧轮胎规格是多少？', '7R', false],
    ['7R 外侧轮胎规格是多少？', '7210R', true],
    [outer.replace('钢后轮', '钢后轮或铸造后轮'), '7210R', false],
    [outer.replace('080001', '080000'), '7210R', false],
    [outer.replace('J5', 'I0'), '7210R', false],
    [outer, '7230', false],
    [pressure.replace('1814', '1815'), '7210R', false],
  ] as const) {
    const res = await ask(q, model, previous);
    if (model === '7R') assert.equal(res.diagnosisTrace?.retrievalCount, 0, q);
    assert.equal(res.knowledgeSources?.length, 0, q);
    assert.match(res.diagnosticReply!.questions[0].text, /序列号/);
    assert.doesNotMatch(res.choices[0].message.content, /服务暂不可用|目前还不能只凭|3404|3860|2900|55 kPa|蓄电池/);
  }
  for (const [q, id, value] of [
    [outer, '489-003', '3404 mm'], [outer.replace('钢后轮', '铸造后轮'), '489-006', '3860 mm'], [pressure, '409-003', '55 kPa'],
  ]) {
    const res = await ask(q, '7210R', true);
    assert.deepEqual(res.knowledgeSources?.map(s => s.entryId), ['KB-JD-7R-J5-P' + id]);
    assert.equal(res.knowledgeSources?.[0].usage, 'answer-evidence');
    assert.ok(res.diagnosticReply!.sourceNote.includes('PDF物理第' + id.split('-')[0] + '页'));
    assert.ok(res.diagnosticReply!.understanding.includes(value));
  }
  const danger = await ask('7R 外侧轮胎爆裂了还能继续开吗？');
  assert.equal(danger.coordination?.route, 'safe');
  assert.match(danger.diagnosticReply!.understanding, /不得继续行驶/);
  assert.equal((await ask(pressure + '同时转向失灵')).coordination?.route, 'safe');
  assert.equal(calls, 0);
});

function controllerDialogFactory() {
  const service = createDiagnosticService({
    hasAnyConfigured: () => true, chat: async () => { throw new Error('不得调用外部服务'); },
  }, { config: { logDecisions: false } });
  return () => {
    const messages: { role: string; content: string }[] = [];
    return async (content: string) => {
      messages.push({ role: 'user', content });
      const result = await service(parseDiagnosticRequest({ messages, diagnosisMode: 'knowledge_only' }));
      messages.push({ role: 'assistant', content: result.choices[0].message.content });
      const r = result.diagnosticReply!;
      assert.ok(r.questions.length <= 1, content);
      assert.notEqual(result.coordination?.route, 'ai');
      return { text: r.understanding, ask: r.questions[0]?.text ?? '', source: r.sourceNote ?? '',
        route: result.coordination?.route, citations: result.knowledgeSources };
    };
  };
}

test('分轮读码只问缺少的实车条件，改口、猜测和换车立即撤回旧依据', async () => {
  const dialog = controllerDialogFactory();
  const ask = dialog();
  assert.match((await ask('PTP 000126.16 是什么意思')).ask, /型号/);
  assert.match((await ask('约翰迪尔 9230')).ask, /封面/);
  assert.match((await ask('随车手册 OMRE312193')).ask, /版次/);
  const serial = await ask('L3');
  assert.match(serial.ask, /整机序列号/);
  assert.doesNotMatch(JSON.stringify(serial), /016000|021999|KB-JD|SRC-JD/);
  assert.equal(serial.citations.length, 0);
  const option = await ask('016000');
  assert.match(option.ask, /PowerShift/);
  assert.equal(option.citations.length, 0);
  assert.match((await ask('有的，PowerShift')).source, /KB-JD-9230-L3-P388-001/);
  const uncertain = await ask('我不确定是不是PowerShift');
  assert.doesNotMatch(uncertain.source, /KB-|SRC-/);
  assert.match(uncertain.ask, /车有什么变化/);
  const field = await ask('就是感觉没力气');
  assert.match(field.ask, /转速/);
  assert.doesNotMatch(field.source, /KB-JD-9230-L3/);

  const seat = dialog();
  await seat('ASU 524002.31 是什么意思');
  await seat('约翰迪尔 9230');
  await seat('随车手册 OMRE312193 L3');
  assert.match((await seat('整机序列号是016000')).ask, /主动座椅/);
  assert.match((await seat('实车配备主动座椅')).source, /KB-JD-9230-L3-P372-011/);
  assert.doesNotMatch((await seat('未装主动座椅')).source, /KB-JD-9230-L3/);
  const report = dialog();
  assert.match((await report('约翰迪尔9230那个仪表说是ECU 000110.17，啥意思呀')).ask, /封面/);
  assert.match((await report('手册是 OMRE312193 L3')).ask, /整机序列号/);
  const hit = await report('016000');
  assert.match(hit.source, /KB-JD-9230-L3-P381-001/);
  assert.match(hit.source, /物理第381页/);
  assert.doesNotMatch((await report('说错了，整机序列号 022000')).source, /KB-JD-9230-L3/);
  assert.doesNotMatch((await report('另一台车呢')).source, /KB-JD-9230-L3/);

  const second = dialog();
  await second('PTP 000126.00 什么意思');
  await second('约翰迪尔 9360R');
  const missing = await second('随车手册 OMRE346368 L3');
  assert.match(missing.ask, /PowerShift/);
  assert.doesNotMatch(missing.ask, /序列号/);
  assert.match((await second('有')).source, /KB-JD-9360R-L3-P455-001/);
  assert.doesNotMatch((await second('说错了，是 IVT')).source, /KB-JD-9360R-L3/);
  assert.equal((await second('刹不住了')).route, 'safe');
});

test('履带式报码按实车配置逐问，分册定位随封面更正，出现危险时中止查表', async () => {
  const dialog = controllerDialogFactory();
  const front = dialog();
  assert.match((await front('约翰迪尔 9430T 上面报了个 SCO 001973.13，啥意思')).ask, /封面/);
  assert.match((await front('OMAR291051 A9')).ask, /整机序列号/);
  const linkage = await front('000001');
  assert.match(linkage.ask, /前置三点悬挂/);
  assert.equal(linkage.citations.length, 0);
  const module = await front('有的');
  assert.match(module.ask, /辅助液压控制单元 SCO/);
  assert.doesNotMatch(module.ask, /悬挂/);
  assert.equal(module.citations.length, 0);
  const confirmed = await front('装了');
  assert.match(confirmed.text, /前悬挂架升降功能未标定/);
  assert.match(confirmed.source, /KB-JD-9430T-A9-P317-010/);
  assert.equal((await front('说错了，没装前置三点悬挂')).citations.length, 0);

  const reverse = dialog();
  await reverse('约翰迪尔 9430T 报 SCO 001973.13');
  await reverse('OMAR291051 A9');
  await reverse('910999');
  assert.match((await reverse('实车配备辅助液压控制单元 SCO')).ask, /前置三点悬挂/);
  assert.match((await reverse('是的')).source, /KB-JD-9430T-A9-P317-010/);

  const corrected = dialog();
  await corrected('ECU 001180.00 是什么意思');
  await corrected('约翰迪尔 9530T');
  assert.match((await corrected('随车手册 OMAR309197 F9')).ask, /序列号/);
  const f9 = await corrected('911000');
  assert.match(f9.text, /排气压力传感器/);
  assert.match(f9.source, /OMAR309197 F9.*PDF物理第313页.*155-10页/);
  assert.equal((await corrected('说错了，整机序列号 912000')).citations.length, 0);
  const c1 = await corrected('我重新看了，手册是 OMRE312223 C1');
  assert.match(c1.text, /排气温度过高/);
  assert.match(c1.source, /OMRE312223 C1.*PDF物理第310页.*155-9页/);
  assert.doesNotMatch(c1.text + c1.source, /排气压力传感器|OMAR309197/);
  assert.equal((await corrected('现在刹不住了')).route, 'safe');

  const change = dialog();
  await change('约翰迪尔 9630T 报 SCU 000158.04 啥意思');
  await change('手册是 OMAR291051 A9');
  await change('000001');
  assert.match((await change('有')).text, /豪华液压控制单元/);
  assert.equal((await change('说错了，装的是辅助液压控制单元 SCO')).citations.length, 0);
});

test('6R 两册轮距表分清机型、图中位置、交付栏和脚注，读数页在本机型表头页之前', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected generation'); } },
    { config: { logDecisions: false } });
  const ask = (model: string, content: string) => service(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }));
  const d = '欧洲版随车手册 OMAL217682 D7。';
  const l = '欧洲版随车手册 OMAL219396 L6。';
  const field = '二段式前桥，8 位标准轮辋，前胎 600/65R28，位置 5，前轮距是多少？';
  const shared = l + '二段式前桥，16 位标准轮辋，前胎 480/65R28，交付时的前轮距是多少？';
  for (const [model, question, answer, id, physical] of [
    ['6145R', d + field, /176 cm（69\.1 in\.）/, 'D7-RIM-P399-005', 399],
    ['6175R', d + field.replace('65R28', '70R28').replace('位置 5', '位置 8'), /位置 8 禁止安装/, 'D7-RIM-P401-061', 401],
    ['6145R', d + '三段式前桥（版本 2），8 位标准轮辋，前胎 16.9R28，位置 8，前轮距是多少？', /154 cm.*仅适用于 AL225331/, 'D7-RIM-P476-027', 476],
    ['6145R', d + '法兰后桥，16 位普通轮辋，后胎 18.4R38，位置 9，后轮距是多少？', /163 cm.*油箱时不适用/, 'D7-RIM-P543-001', 543],
    ['6120R', shared, /1812 mm（71\.34 in\.）/, 'L6-RIM-P377-073', 381],
    ['6130R', shared, /1812 mm（71\.34 in\.）/, 'L6-RIM-P377-073', 384],
    ['6110R', shared, /1812 mm（71\.34 in\.）/, 'L6-RIM-P377-073', 377],
    ['6120R', shared, /1812 mm（71\.34 in\.）/, 'L6-RIM-P377-073', 381],
  ] as const) {
    const res = await ask(model, question);
    assert.match(res.diagnosticReply!.understanding, answer);
    assert.equal(res.diagnosisTrace?.retrievalCount, 1);
    assert.equal(res.diagnosisTrace?.aiAttempts, 0);
    assert.deepEqual(res.knowledgeSources?.map(item => item.entryId), ['KB-JD-6R-' + id]);
    assert.equal(res.knowledgeSources?.[0].usage, 'answer-evidence');
    assert.ok(res.knowledgeSources?.[0].locator?.startsWith('PDF物理第' + physical + '页'));
    assert.equal(res.knowledgeSources?.[0].pages?.pdf, String(physical));
    assert.ok(res.knowledgeSources?.[0].answerScope?.includes(model + ' 欧洲版'));
    assert.match(res.diagnosticReply!.sourceNote, new RegExp(model + '.*PDF物理第' + physical + '页'));
    assert.doesNotMatch(res.diagnosticReply!.sourceNote, /6145R、6155R|6110R、6120R/);
  }
  for (const q of [field, d.replace(/ D7/, '') + field, d.replace('D7', 'D9') + field, d.replace('欧洲', '北美') + field,
    d + field.replace('位置 5', '位置 9'), d + field.replace('600', 'VF600'), d + field + '我现在直接换上行吗？']) {
    const result = await ask('6145R', q);
    assert.ok(!result.knowledgeSources?.some(item => item.entryId?.includes('-RIM-')), q);
    assert.doesNotMatch(result.choices[0].message.content, /176 cm|69\.1 in/);
  }
});

test('从“轮子隔多远”到具体表项，每次补一项，不把胎号当机型或臆造手册', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected generation'); } },
    { config: { logDecisions: false } });
  const messages: { role: string; content: string }[] = [];
  const send = async (content: string) => {
    messages.push({ role: 'user', content });
    const res = await service(parseDiagnosticRequest({ machineType: '拖拉机', messages, diagnosisMode: 'auto' }));
    messages.push({ role: 'assistant', content: res.choices[0].message.content });
    assert.equal(res.diagnosisTrace?.aiAttempts, 0);
    return res;
  };
  for (const [input, ask] of [
    ['约翰迪尔 6145R 这台车左右两个轮子隔多远？', /前面.*后面/],
    ['前面那俩', /胎侧/], ['600/65R28', /位置号/], ['5号', /前桥/], ['二段式前桥', /标准轮辋/], ['8 位标准轮辋', /随车手册/],
  ] as const) {
    const result = await send(input);
    assert.equal(result.diagnosisTrace?.retrievalCount, 0);
    assert.equal(result.diagnosticReply?.questions.length, 1);
    assert.match(result.diagnosticReply!.questions[0].text, ask);
    assert.equal(result.knowledgeSources?.length, 0);
  }
  const answer = await send('OMAL217682 D7');
  assert.equal(answer.diagnosisTrace?.retrievalCount, 1);
  assert.match(answer.choices[0].message.content, /176 cm/);
  assert.equal(answer.knowledgeSources?.[0].entryId, 'KB-JD-6R-D7-RIM-P399-005');
  messages.length = 0;
  for (const input of ['约翰迪尔 6145R 这台车左右两个轮子隔多远？', '补充：前轮', '600/65R28', '5号',
    '补充：二段式前桥', '补充：8 位标准轮辋']) {
    const result = await send(input);
    assert.equal(result.diagnosisTrace?.retrievalCount, 0);
    assert.equal(result.diagnosticReply?.questions.length, 1);
  }
  const clicked = await send('OMAL217682 D7');
  assert.equal(clicked.knowledgeSources?.[0].entryId, answer.knowledgeSources?.[0].entryId);
  assert.match(clicked.choices[0].message.content, /176 cm/);
  messages.length = 0;
  await send('约翰迪尔 6145R 轮距多少');
  assert.match((await send('补充：不清楚')).diagnosticReply!.understanding, /不用开车或拆轮/);
  messages.length = 0;
  await send('约翰迪尔 6145R 轮距多少');
  const danger = await send('补充：前轮冒烟了');
  assert.match(danger.choices[0].message.content, /停机|停止|远离/);
  assert.doesNotMatch(danger.choices[0].message.content, /已有照片|已记下前轮|176 cm/);
  messages.length = 0;
  await send('约翰迪尔 6145R 前轮距多少');
  const missing = await send('不清楚');
  assert.equal(missing.diagnosticReply?.questions.length, 0);
  assert.equal(missing.knowledgeSources?.length, 0);
  assert.match(missing.diagnosticReply!.understanding, /不用开车或拆轮/);
});

test('6M、6R 年款与北美版按本机型首个读数页引用，保留禁装和转向限位要求', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const ask = (model: string, content: string, mode: 'auto' | 'knowledge_only' = 'auto') => service(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode: mode, messages: [{ role: 'user', content }],
  }));
  const m = '欧洲版随车手册 OMAL226005 A0。';
  const l = '欧洲版随车手册 OMAL225902 L1。';
  const n = '北美版随车手册 OMAL225966 L1。';
  const front = '三段式前桥（版本 2），';
  const shared = front + '2 位标准轮辋，前胎 14.9R28，位置 1，前轮距是多少？';
  const rh = front + '16 位标准轮辋，前胎 320/90R50，位置 13，前轮距是多少？';
  for (const [model, book, question, answer, pdf, printed] of [
    ['6120M', m, '二段式前桥，2 位标准轮辋，前胎 10.5/80-18 -R4，交付时的前轮距是多少？', /176 cm（69\.2 in\.）/, '226', '80A-5'],
    ['6135M', m, front + '8 位标准轮辋，前胎 16.9R28，位置 8，前轮距是多少？', /156 cm.*AL225331/, '246', '80A-25'],
    ['6130R', l, front + '16 位标准轮辋，前胎 480/65R24，位置 1，前轮距是多少？', /202 cm.*2\.55\/2\.75 m/, '417', '80A-42'],
    ['6145R', n, shared, /205 cm（80\.8 in\.）/, '391', '80A-4'],
    ['6155R', n, shared, /205 cm（80\.8 in\.）/, '393', '80A-6'],
    ['6155RH', n, rh, /167 cm.*AL225331/, '421', '80A-34'],
    ['6155RH', n, '法兰后桥，16 位普通轮辋，后胎 320/90R50，位置 9，后轮距是多少？', /163 cm（64\.0 in\.）/, '515', '80C-28'],
    ['6155R', n, '法兰后桥，16 位重载轮辋，后胎 520/85R42，位置 10，后轮距是多少？', /位置 10 禁止安装/, '523', '80C-36'],
  ] as const) {
    for (const mode of ['auto', 'knowledge_only'] as const) {
      const result = await ask(model, book + question, mode);
      assert.equal(result.diagnosisTrace?.aiAttempts, 0);
      assert.equal(result.knowledgeSources.length, 1);
      const source = result.knowledgeSources[0];
      assert.deepEqual(source.pages, { pdf, printed });
      assert.equal(source.usage, 'answer-evidence');
      assert.ok(source.locator?.startsWith('PDF物理第' + pdf + '页，印刷第' + printed + '页'));
      assert.match(result.diagnosticReply!.understanding, answer);
      assert.ok(source.answerScope?.includes(model + ' ') && source.answerScope.includes('MY18'));
      assert.ok(result.diagnosticReply?.sourceNote.startsWith(source.answerScope));
      assert.doesNotMatch(source.answerScope, /6145R、6155R|6110M、6120M/);
      if (book === n) assert.match(source.answerScope, /北美版.*1RWxxxxxxxx037589.*1L0xxxxxxxx948138/);
    }
  }
  for (const [model, question] of [
    ['6155R', n + rh], ['6155RH', n + shared], ['6155R', n.replace('北美版', '欧洲版') + shared],
    ['6155R', n.replace('L1', 'L2') + shared], ['6155R', n + shared + '我现在能装吗？'],
    ['6155R', n + shared.replace('标准', '非标准')], ['6155R', '不是' + n + shared],
    ['6145R', n + front + '8 位标准轮辋，前胎 13.6R28，位置 1，前轮距是多少？'],
    ['6135M', m + front + '16 位标准轮辋，前胎 420/85R24，位置 6，前轮距是多少？'],
  ]) {
    const out = await ask(model, question, 'knowledge_only');
    assert.ok(!out.knowledgeSources.some(s => s.answerScope || s.entryId?.includes('-RIM-')), question);
  }
});

test('6M 和 6R 跨市场查轮距时核对表头、标记与脚注，隔离列不借同胎其他位置', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const ask = (model: string, content: string) => service(parseDiagnosticRequest({
    machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content }],
  }));
  const north = '北美版随车手册 ';
  const eu = '欧洲版随车手册 OMAL226049 A0。法兰后桥，2 位普通轮辋，后胎 650/65R42，';
  const tank = '欧洲／出口版随车手册 OMAL225960 L4。法兰后桥，16 位普通轮辋，后胎 800/70R38，位置 1，后轮距是多少？';
  for (const [model, question, answer, pdf, printed] of [
    ['6120M', north + 'OMAL226045 I9。二段式前桥，2 位标准轮辋，前胎 10.5/80-18 -R4，位置 2，前轮距是多少？', /159 cm.*62\.6 in/, '223', '80A-12'],
    ['6175M', eu + '交付时的后轮距是多少？', /187 cm.*73\.6 in/, '273', '80C-3'],
    ['6175M', north + 'OMAL226089 I9。三段式前桥（版本 2），2 位标准轮辋，前胎 16.9R28 -R2，位置 2，前轮距是多少？', /185 cm.*72\.8 in/, '200', '80A-7'],
    ['6130R', north + 'OMAL225932 L4。法兰后桥，16 位普通轮辋，后胎 13.6-46 -R2，位置 2，后轮距是多少？', /189 cm.*74\.3 in/, '478', '80C-18'],
    ['6175R', tank, /231 cm.*90\.8 in.*油箱时不适用/, '510', '80C-25'],
  ] as const) {
    const result = await ask(model, question);
    const sources = result.knowledgeSources;
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    assert.equal(sources.length, 1, question);
    assert.equal(sources[0].usage, 'answer-evidence');
    assert.match(result.diagnosticReply!.understanding, answer);
    assert.ok(sources[0].answerScope?.includes(question.startsWith(north) ? '北美版' : question === tank ? '欧洲／出口版' : '欧洲版'));
    assert.deepEqual(sources[0].pages, { pdf, printed });
  }
  for (const [model, question] of [
    ['6175M', eu + '位置 1，后轮距是多少？'],
    ['6175M', eu.replace('欧洲版', '北美版') + '交付时的后轮距是多少？'],
    ['6215R', tank], ['6175R', tank.replace('L4', 'L1')],
    ['6110R', north + 'OMAL225932 L4。二段式前桥，16 位标准轮辋，前胎 380/70R28，位置 1，前轮距是多少？'],
  ]) assert.ok(!(await ask(model, question)).knowledgeSources.some(x => x.entryId?.includes('-RIM-')), question);
});

test('口述轮距一次补充两项，不要求用户逐个按钮作答，混入险情立即退出查表', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const messages: { role: string; content: string }[] = [];
  const send = async (content: string) => {
    messages.push({ role: 'user', content });
    const res = await service(parseDiagnosticRequest({ machineType: '拖拉机', messages, diagnosisMode: 'auto' }));
    messages.push({ role: 'assistant', content: res.choices[0].message.content });
    assert.equal(res.diagnosisTrace?.aiAttempts, 0);
    return res;
  };
  const opening = '约翰迪尔 6175M 我就想问下啊，后头那两个轮子隔着有多远？';
  for (const [line, next] of [[opening, /胎侧/], ['胎上写着 650/65R42，交车时的', /法兰/],
    ['法兰式后桥，2 位普通轮辋', /手册/]] as const) {
    const out = await send(line);
    assert.match(out.diagnosticReply!.questions[0].text, next);
    assert.equal(out.diagnosisTrace?.retrievalCount, 0);
  }
  const result = await send('OMAL226049 A0');
  assert.equal(result.knowledgeSources.length, 1);
  assert.equal(result.knowledgeSources[0].pages?.pdf, '273');
  assert.match(result.diagnosticReply!.understanding, /187 cm/);
  messages.length = 0;
  await send(opening);
  const alert = await send('胎上写着 650/65R42，现在爆胎了');
  assert.ok(!alert.knowledgeSources.some(x => x.entryId?.includes('-RIM-')));
  assert.match(alert.choices[0].message.content, /远离/);
});

test('同一表格读数按手中分册引用，保留对应物理页、印刷页、市场和机型', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const ask = (model: string, content: string, diagnosisMode: 'auto' | 'knowledge_only' = 'auto') =>
    service(parseDiagnosticRequest({ machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode,
      messages: [{ role: 'user', content }] }));
  const field = 'PowrQuad PLUS 30 km/h 版 16/16，SRI 825 mm，常规挡 A1 挡，理论车速是多少？';
  const primary = await ask('6145R', '北美版随车手册 OMAL225966 L1。' + field);
  const same = primary.knowledgeSources[0];
  assert.ok(same.entryId?.includes('225966-L1-SRI-P166'));
  assert.equal(same.pages?.pdf, '166');
  assert.equal(same.sourceId, 'SRC-JD-OMAL225966-L1-NA');
  for (const mode of ['auto', 'knowledge_only'] as const) {
    const wrongModel = await ask('6250R', '北美版随车手册 OMAL225969 L1。' + field, mode);
    assert.ok(!wrongModel.knowledgeSources.some(item => item.entryId?.includes('-SRI-')));
    assert.ok(!wrongModel.diagnosticReply?.understanding.includes('2.4 km/h'));
    for (const [model, issue, source, question, pdf, printed, value, condition] of [
      ['6145R', '北美版随车手册 OMAL225969 L1。', 'SRC-JD-OMAL225969-L1-NA', field,
        '160、159', '50D-4、50D-3', '2.4 km/h', '北美／出口版'],
      ['6110R', '北美版随车手册 OMAL219392 L4。', 'SRC-JD-OMAL219392-L4-NA', field.replace('825', '700').replace('A1', 'B1'),
        '216、215', '45-4、45-3', '4.8 km/h', '北美版'],
      ['6155M', '欧洲版随车手册 OMAL229749 J5。', 'SRC-JD-OMAL229749-J5-EU', field,
        '145、144', '50D-3、50D-2', '2.4 km/h', '6068G、6068L、6068U'],
      ['6110M', '欧洲版随车手册 OMAL226029 A0。', 'SRC-JD-OMAL226029-A0-EU',
        field.replace('PowrQuad PLUS', 'PowrReverser').replace('825', '700'),
        '96', '50D-3', '1.8 km/h', '4045U、4045G、6068G'],
      ['6095MC', '欧洲版随车手册 OMAL226282 A0。', 'SRC-JD-OMAL226282-A0-EU', field.replace('825', '700'),
        '86、423、424、426', '50D-3、500A-4、500A-5、500A-7', '2.4 km/h', '4045HL502'],
      ['6155MH', '欧洲版随车手册 OMAL229725 J5。', 'SRC-JD-OMAL229725-J5-EU', field.replace('16/16', '20/20').replace('825', '875'),
        '144', '50D-6', '2.6 km/h', 'MY20 起'],
    ] as const) {
      const result = await ask(model, issue + question, mode);
      assert.equal(result.diagnosisTrace?.aiAttempts, 0);
      assert.equal(result.knowledgeSources.length, 1);
      const citation = result.knowledgeSources[0];
      assert.equal(citation.sourceId, source);
      assert.deepEqual(citation.pages, { pdf, printed });
      assert.equal(citation.usage, 'answer-evidence');
      assert.ok(citation.answerScope?.includes(condition));
      assert.ok(result.diagnosticReply?.understanding.includes(value));
      assert.ok(result.diagnosticReply?.sourceNote.includes(citation.locator!));
      if (model === '6145R') assert.equal(citation.entryId, same.entryId);
      if (model === '6155MH') assert.match(result.diagnosticReply!.understanding, /低于 2100 rpm 时达到 30 km\/h/);
    }
  }
});

test('同型号的手册参数随原册变化，问清之前不猜默认版次或驾驶室', async () => {
  let requests = 0;
  const ask = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { requests++; throw Error('unexpected call'); } },
    { config: { logDecisions: false } });
  for (const [model, question, page, selector, id, value, forbidden] of [
    ['3010', '我这车发动机离合器踏板自由行程隔多久检查一次？', '76', 'OMR28874 A1', '28874-356', /600 小时.*提前检查/, /200 小时/],
    ['3010', '离合器踏板自由行程应该是多少？', '77', 'OMR28875 I0', '28875-378', /1 英寸.*1900 转/, /5\/8 英寸/],
    ['3010', '火花塞间隙多少英寸？', '66', 'OMR28874 A1', '28874-315', /0\.025 英寸.*线规/, /0\.015|拆下/],
    ['3020', '这拖拉机动力输出轴到额定转速，发动机应当多少转？', '5', 'OMR34407 K3', '34407-030', /1900 转.*双速后 PTO 540/, /2100 转/],
    ['4020', '汽油发动机排量是多大？', '4', 'OMR46934 L9', '46934-006', /360 立方英寸/, /340|362|404/],
    ['4020', '分电器触点间隙是多少？', '4', 'OMR48273 H1', '48273-006', /0\.022 英寸/, /0\.016|火花塞/],
    ['4320', '我这车带驾驶室，冷却液容量多少升？', '103', 'OMLVU19002 J7', '19002-345', /带驾驶室.*8\.25 升/, /8\.4 升/],
    ['4720', '我这车带驾驶室，冷却系统容量多少升？', '103', 'OMLVU17927 J7', '17927-246', /带驾驶室.*8\.4 升/, /8\.25 升/],
  ] as const) {
    const request = { machineType: '拖拉机', brand: '约翰迪尔', model, diagnosisMode: 'auto' as const };
    const first = { role: 'user' as const, content: model + ' ' + question };
    const pending = await ask({ ...request, history: [first] });
    assert.equal(pending.knowledgeSources.length, 0, question);
    assert.match(pending.diagnosticReply!.questions[0].text, /手册封面/);
    const last = await ask({ ...request, history: [first,
      { role: 'assistant', content: pending.choices[0].message.content }, { role: 'user', content: selector }] });
    assert.equal(last.knowledgeSources.length, 1, question);
    assert.ok(last.knowledgeSources[0].entryId?.endsWith(id));
    assert.equal(last.knowledgeSources[0].pages?.pdf, page);
    assert.ok(last.diagnosticReply?.sourceNote.includes(selector));
    assert.match(last.diagnosticReply!.understanding, value);
    assert.doesNotMatch(last.diagnosticReply!.understanding, forbidden);
    if (model === '3020') {
      assert.equal(last.coordination?.route, 'safe');
      assert.match(last.diagnosticReply!.understanding, /安全停机/);
    }
  }
  assert.equal(requests, 0);
});
test('版次、市场和燃料相冲突时不引用其他配置，缺驾驶室要追问', async () => {
  const ask = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('unexpected call'); } },
    { config: { logDecisions: false } });
  for (const [model, content] of [
    ['3010', 'OMR28874 I0 火花塞间隙多大？'],
    ['3010', '汽油版 OMR28875 I0 火花塞间隙多大？'],
    ['4320', '欧洲版 OMLVU17927 J7 带驾驶室冷却系统容量多少升？'],
    ['4020', 'OMR48273 L9 汽油发动机排量多少？'],
  ]) {
    const answer = await ask({ brand: '约翰迪尔', model, diagnosisMode: 'knowledge_only', history: [{ role: 'user', content }] });
    assert.match(answer.diagnosticReply!.understanding, /不一致/);
    assert.equal(answer.knowledgeSources.length, 0);
  }
  const missing = await ask({ brand: '约翰迪尔', model: '4320', history: [{ role: 'user', content: 'OMLVU19002 J7 冷却系统容量多大？' }] });
  assert.match(missing.diagnosticReply!.questions[0].text, /驾驶室/);
  assert.equal(missing.knowledgeSources.length, 0);
});

test('同值跨册共用一条，随车版本决定来源、原页及适用范围，不能用邻格或跨版异值', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const field = '前轮320/85R38单胎，载荷指数143，速度级别B，实测轴荷3855kg，原表基准胎压是多少？';
  const identity = { brand: '约翰迪尔', model: '8R 230', machineType: '拖拉机' };
  for (const [header, source, page, printed] of [
    ['随车手册欧洲版 OMTA30775 G3，整机序列号240001，', 'SRC-JD-OMTA30775-G3-EU', '223', '80A-1'],
    ['随车手册英文出口版 OMRE593213 J1，整机序列号200001，', 'SRC-JD-OMRE593213-J1-EXPORT', '217', '80A-1'],
  ]) {
    const byId = header + '查阅 KB-JD-OMTA30775-G3-TP-P223-001';
    assert.equal(retrieve('版次 ' + header.match(/(?:G3|J1)/)![0] + '，' + byId, 1, identity)[0]?.sourceId, source);
    assert.deepEqual(retrieve('版次 Z8，' + byId, 1, identity), []);
    const cited = retrieve(byId, 1, identity);
    assert.equal(cited[0]?.sourceId, source);
    assert.match(cited[0]?.locator ?? '', new RegExp('^PDF物理第' + page + '(?:、|页)'));
    for (const unsafe of [
      byId + '，' + field.replace('3855', '3910'), byId + '，轮胎已经爆了',
      byId.replace(/整机序列号\d+，/, ''), byId.replace(/G3，|J1，/, 'Z8，'),
      byId + ' 和 KB-JD-OMTA30775-G3-TP-P223-002',
    ]) assert.ok(!retrieve(unsafe, 5, identity).some(row => /-(?:TP|LOAD)-P/.test(row.entryId ?? '')), unsafe);
    for (const diagnosisMode of ['auto', 'knowledge_only']) {
      const answer = await service(parseDiagnosticRequest({ ...identity, diagnosisMode, messages: [{ role: 'user', content: header + field }] }));
      assert.equal(answer.knowledgeSources.length, 1);
      const row = answer.knowledgeSources[0];
      assert.equal(row.entryId, 'KB-JD-OMTA30775-G3-TP-P223-001');
      assert.equal(row.usage, 'answer-evidence');
      assert.equal(row.sourceId, source);
      assert.match(row.answerScope!, /8R 230，随车/);
      assert.match(row.answerScope!, new RegExp(header.match(/\d{6}，$/)![0].slice(0, -1)));
      assert.equal(answer.diagnosisTrace?.aiAttempts, 0);
      assert.equal(answer.diagnosticReply?.supportLevel, 'reference_only');
      assert.match(answer.diagnosticReply!.understanding, /3855 kg，原表基准胎压 179 kPa/);
      assert.ok(answer.diagnosticReply?.sourceNote.includes('物理第' + page + '页，印刷第' + printed + '页'));
    }
    for (const content of [header + field.replace('单胎', '三联胎'),
      header + '前轮三联胎，载荷指数137，最大额定胎压下每条轮胎最大载荷多少？']) {
      const miss = await service(parseDiagnosticRequest({ ...identity, messages: [{ role: 'user', content }] }));
      assert.equal(miss.coordination?.route, 'local');
      assert.equal(miss.diagnosisTrace?.aiAttempts, 0);
      assert.deepEqual(miss.knowledgeSources, []);
      assert.match(miss.diagnosticReply!.understanding, /三联胎表值只适用于后轮/);
    }
    for (const wrong of [
      header + field.replace('3855', '3856'), header + field.replace('单胎', '三联胎'),
      header + field.replace('320/85R38', 'IF320/85R38'), header + field + '，带前装载机',
      header + field + '，Trelleborg', header + field + '，已经爆胎', header + field.replace('速度级别B', '速度级别D'),
      header.replace(/整机序列号\d+，/, '') + field, header.replace(/整机序列号\d+/, '整机序列号199999') + field,
      header.replace(/G3|J1/, 'Z8') + field, header.replace(/G3|J1/, '') + field,
      header + '前轮第43组420/85R34单胎，载荷指数142，速度级别A8，实测轴荷2267kg，基准胎压是多少？',
      header + 'KB-JD-OMTA30775-G3-TP-P223-001，' + field.replace('3855', '3910'),
    ]) assert.ok(!retrieve(wrong, 5, identity).some(row => /-(?:TP|LOAD)-P/.test(row.entryId ?? '')), wrong);
  }
});

test('8R 同值跨册只把选定版本的读数和限制交给对话，预算不足时不截断', () => {
  const archive = loadKnowledgeSnapshot();
  for (const id of ['KB-JD-OMTA30775-G3-LOAD-P220-001', 'KB-JD-OMRE597243-H0-TP-P222-002',
    'KB-JD-OMTA30775-G3-TP-P277-007', 'KB-JD-OMTA28884-H2-TP-P222-001']) {
    const chunk = archive.getEntry(id);
    assert.ok(chunk);
    const views = evidenceEditions(chunk);
    assert.ok(views.length >= 2);
    for (const view of views) {
      const block = formatForPrompt([view]);
      assert.ok(block.endsWith(view.text));
      assert.ok(view.scopeBoundary && block.includes(view.scopeBoundary));
      assert.ok(view.locator && block.includes(view.locator));
      assert.ok(view.sourceId && block.includes(view.sourceId));
      assert.equal(view.text.match(/^- 图表查值：/gm)?.length, 1);
      assert.doesNotMatch(view.text, /^- 分册/m);
      for (const other of views) {
        if (other !== view) assert.ok(other.sourceId && !block.includes(other.sourceId));
      }
      assert.equal(formatForPrompt([view], block.length), block);
      assert.equal(formatForPrompt([view], block.length - 1), '');
    }
  }
});

test('8R H0 和 H2 按市场、实测轴荷和安装列取值，前双胎同时提示车桥及挡泥板限制', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const identity = { brand: '约翰迪尔', model: '8R 230', machineType: '拖拉机' };
  const field = '前轮第42组320/85R38双胎，载荷指数143，速度级别B，实测轴荷4080kg，原表基准胎压是多少？';
  const alt = '前轮第43组420/85R34双胎，载荷指数142，速度级别A8，实测轴荷4080kg，原表基准胎压是多少？';
  for (const [header, source, page] of [
    ['随车手册英文出口版 OMRE597243 H0，整机序列号160001，', 'SRC-JD-OMRE597243-H0-EXPORT', '222'],
    ['随车手册欧洲版 OMRE597269 H0，整机序列号200000，', 'SRC-JD-OMRE597269-H0-EU', '223'],
    ['随车手册英文出口版 OMTA28884 H2，整机序列号220001，', 'SRC-JD-OMTA28884-H2-EXPORT', '222'],
    ['随车手册欧洲版 OMTA28866 H2，整机序列号220001，', 'SRC-JD-OMTA28866-H2-EU', '224'],
  ]) {
    const result = await service(parseDiagnosticRequest({ ...identity, diagnosisMode: 'auto',
      messages: [{ role: 'user', content: header + field }] }));
    assert.equal(result.knowledgeSources.length, 1);
    const row = result.knowledgeSources[0];
    assert.equal(row.entryId, 'KB-JD-OMRE597243-H0-TP-P222-002');
    assert.equal(row.sourceId, source);
    assert.equal(row.referenceVerification, 'verified');
    assert.equal(result.diagnosisTrace?.aiAttempts, 0);
    assert.match(result.diagnosticReply!.understanding, /4080 kg，原表基准胎压 97 kPa/);
    assert.match(result.diagnosticReply!.understanding, /1300 MFWD 前桥禁装双胎/);
    assert.match(result.diagnosticReply!.understanding, /620 或 710 mm 宽挡泥板/);
    assert.ok(result.diagnosticReply!.sourceNote.includes('物理第' + page + '页，印刷第80A-1页'));
    const hit = retrieve(header + alt, 5, identity).find(item => item.entryId === 'KB-JD-OMRE597243-H0-TP-P224-008');
    if (source.endsWith('-EU')) assert.equal(hit, undefined);
    else assert.equal(hit?.sourceId, source);
    for (const wrong of [
      header.replace(/\d{6}，$/, source.endsWith('H0-EU') ? '200001，' : '159999，') + field,
      header.replace(/H[02]/, 'H1') + field,
      header + field.replace('4080', '4081'),
      header + field.replace('双胎', '三联胎'),
      header + field + '，带 CTIS',
      header + field + '，1300 MFWD',
    ]) assert.ok(!retrieve(wrong, 5, identity).some(item => /-(?:TP|LOAD)-P/.test(item.entryId ?? '')), wrong);
  }
});

test('7R 的口语追问只补缺项，保存准确的单个轴荷，轮胎破损或换车时结束查表', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const machine = { brand: '约翰迪尔', model: '7R 210', machineType: '拖拉机' };
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  const send = async (content: string) => {
    messages.push({ role: 'user', content });
    const response = await service(parseDiagnosticRequest({ ...machine, messages }));
    messages.push({ role: 'assistant', content: response.choices[0].message.content });
    return response;
  };
  for (const [q, want] of [
    ['我这台前轮打几个气啊？', '完整规格'], ['VF380/80R38', '同一侧'], ['单胎', '载荷指数'],
    ['154D', '实测轴荷'], ['2041公斤', '手册封面'], ['OMTA30581 H3', '整机序列号'],
  ]) {
    const response = await send(q);
    assert.equal(response.knowledgeSources.length, 0);
    assert.equal(response.diagnosticReply?.questions.length, 1);
    assert.ok(response.diagnosticReply?.questions[0].text.includes(want), response.choices[0].message.content);
  }
  const saved = messages.slice();
  messages.splice(4);
  const miss = await send('三条');
  assert.equal(miss.diagnosisTrace?.aiAttempts, 0);
  assert.deepEqual(miss.knowledgeSources, []);
  assert.match(miss.diagnosticReply!.understanding, /三联胎表值只适用于后轮/);
  messages.splice(0, messages.length, ...saved);
  const answer = await send('135001');
  assert.equal(answer.knowledgeSources[0]?.entryId, 'KB-JD-OMTA30581-H3-TP-P207-009');
  assert.equal(answer.knowledgeSources[0]?.usage, 'answer-evidence');
  assert.match(answer.diagnosticReply!.understanding, /整桥轴荷 2041 kg，原表基准胎压 83 kPa/);
  assert.match(answer.diagnosticReply!.understanding, /另查修正/);
  messages.splice(-2);
  const stop = await send('不知道');
  assert.deepEqual(stop.knowledgeSources, []);
  assert.match(stop.diagnosticReply!.understanding, /不能套用/);
  messages.splice(-2);
  const hazard = await send('轮胎开裂了，还能继续开吗？');
  assert.equal(hazard.coordination?.route, 'safe');
  assert.deepEqual(hazard.knowledgeSources, []);
  messages.splice(-2);
  const changed = await send('换了台8R 230，整机序列号240001');
  assert.doesNotMatch(changed.choices[0].message.content, /83 kPa/);
  assert.ok(!changed.knowledgeSources.some(row => row.entryId?.includes('OMTA30581')));
});

test('核对载荷指数、安装方式、跨机型限制及整机序列号边界', async () => {
  const identity = { machineType: '拖拉机', brand: '约翰迪尔', model: '7R 210' };
  const front = '随车手册北美版 OMTA30581 H3，整机序列号140000，前轮第42组320/85R38单胎，载荷指数143，速度级别A8，实测轴荷1814kg，基准胎压是多少？';
  assert.equal(retrieve(front, 5, identity)[0]?.entryId, 'KB-JD-OMTA30581-H3-TP-P206-001');
  for (const q of [front.replace('140000', '140001'), front.replace('140000', '135000'), front.replace('北美版', '欧洲版'),
    front.replace('第42组', '第43组')]) assert.ok(!retrieve(q, 5, identity).some(row => row.entryId?.includes('-TP-')));
  for (const model of ['7R 310', '7R 350', '7210R']) {
    assert.ok(!retrieve(front, 5, { ...identity, model }).some(row => row.entryId?.includes('-TP-')));
  }
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const header = '欧洲版随车手册 OMTA30775 G3，整机序列号240001，';
  for (const [q, expected] of [
    ['后轮三联胎，载荷指数137，最大额定胎压下每条轮胎最大载荷多少？', /每条轮胎最多承载 1886 kg/],
    ['双胎，载荷指数190，最大额定胎压下每条轮胎最大载荷多少？', /6820 kg.*179 和胎侧指数/],
    ['后轮第47组380/90R50三联胎，载荷指数151，速度级别A8，实测轴荷3856kg，原表基准胎压是多少？', /3856 kg，原表基准胎压 41 kPa/],
  ] as const) {
    const response = await service(parseDiagnosticRequest({ ...identity, model: '8R 230', messages: [{ role: 'user', content: header + q }] }));
    assert.equal(response.knowledgeSources.length, 1);
    assert.match(response.diagnosticReply!.understanding, expected);
    assert.equal(response.knowledgeSources[0]?.usage, 'answer-evidence');
  }
});

test('6M 只按随车手册的印次和出厂爬行传动分表，信息不足时逐项核对', async () => {
  let calls = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { calls++; throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const first = '欧洲版随车手册 OMAL232873 01OCT25。PowrQuad 40 km/h 版 24/24，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  for (const diagnosisMode of ['auto', 'knowledge_only']) {
    type History = { role: 'user' | 'assistant'; content: string }[];
    const ask = (history: History, content: string, model = '6110M') => service(parseDiagnosticRequest({
      brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode, messages: [...history, { role: 'user', content }],
    }));
    const history: History = [];
    for (const [content, field] of [[first, 'ISSUE'], ['J5', '出厂']]) {
      const step = await ask(history, content);
      assert.equal(step.diagnosticReply.questions.length, 1);
      assert.ok(step.diagnosticReply.questions[0].text.includes(field));
      assert.doesNotMatch(step.diagnosticReply.understanding, /表列 \d/);
      history.push({ role: 'user', content }, { role: 'assistant', content: step.choices[0].message.content });
    }
    for (const [answer, expected, id, locator] of [
      ['出厂就有', '1.5 km/h', 'P100-003', 'PDF物理第100页，印刷第50D-10页'],
      ['出厂时没有', '1.6 km/h', 'P103-087', 'PDF物理第103页，印刷第50D-13页'],
    ]) {
      const found = await ask(history, answer);
      assert.equal(found.knowledgeSources.length, 1);
      const row = found.knowledgeSources[0];
      assert.equal(row.sourceId, 'SRC-JD-OMAL232873-J5-EU');
      assert.equal(row.entryId, 'KB-JD-6M-OMAL232873-J5-SRI-' + id);
      assert.ok(found.diagnosticReply.understanding.includes(expected));
      assert.ok(found.diagnosticReply.sourceNote.includes(locator));
      assert.match(row.answerScope!, /4045G 或 4045U，仅开放式驾驶台 MY20 起/);
      assert.equal(found.diagnosisTrace?.aiAttempts, 0);
    }
    assert.doesNotMatch((await ask(history, '不知道')).diagnosticReply.understanding, /表列 \d/);
    const danger = await ask(history, '刹车失灵，现在完全刹不住');
    assert.equal(danger.coordination?.route, 'safe');
    assert.equal(danger.diagnosisTrace?.retrievalCount, 0);
    assert.equal(danger.diagnosisTrace?.aiAttempts, 0);
    assert.equal(danger.knowledgeSources.length, 0);
    assert.match(danger.diagnosticReply.understanding, /不要继续开.*不要试刹.*停车/);
    const shared = await ask([], '欧洲版随车手册 OMAL219616 L4。PowrReverser 30 km/h 版 16/16，SRI=700毫米，普通档 A1档，跑多快？');
    assert.equal(shared.knowledgeSources[0].entryId, 'KB-JD-6M-OMAL226029-A0-SRI-P96-001');
    assert.equal(shared.knowledgeSources[0].sourceId, 'SRC-JD-OMAL219616-L4-EU');
    assert.match(shared.diagnosticReply.sourceNote, /PDF物理第152、151页，印刷第45-4、45-3页/);
    const lowGear = '北美版随车手册 OMAL219652 L4。PowrQuad 30 km/h 版 16/16，SRI 925 mm，爬行挡 A1 挡，理论车速是多少？';
    const low = await ask([], lowGear, '6155M');
    assert.match(low.diagnosticReply.understanding, /0\.28 km\/h.*停稳.*离合器.*1000 rpm 禁止接合.*高牵引力/);
    assert.match(low.diagnosticReply.sourceNote, /PDF物理第163页，印刷第45-19页/);
    for (const [query, model] of [[lowGear, '6175M'], [lowGear.replace('A1 挡', 'AR1 挡'), '6155M']]) {
      assert.doesNotMatch((await ask([], query, model)).diagnosticReply.understanding, /表列 \d/);
    }
  }
  assert.equal(calls, 0);
});

test('2025R distinguishes export and North American power evidence, including a short serial follow-up', async () => {
  let calls = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { calls++; throw Error('local manual'); } },
    { config: { logDecisions: false } });
  const machine = { brand: '约翰迪尔', machineType: '拖拉机', model: '2025R' };
  function session() {
    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    return async (content: string) => {
      messages.push({role: 'user', content});
      const answer = await service(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only', messages }));
      messages.push({role: 'assistant', content: answer.choices[0].message.content});
      return answer.diagnosticReply!;
    };
  }
  for (const [book, serial, power, page] of [
    ['OMTR122882 E2', 'NP000001', '12.8', '131'], ['OMTR139957 J4', 'RS000001', '13.6', '132'],
    ['OMTR135773 E3', 'NP000001', '12.8', '138'], ['OMTR153282 K5', 'RS000001', '13.6', '146'],
  ]) {
    const ask = session();
    const first = await ask('我这台2025R动力输出轴多少马力？');
    assert.match(first.questions[0].text, /OMTR/);
    assert.doesNotMatch(first.understanding, /12\.8|13\.6/);
    assert.match((await ask(book)).questions[0].text, /序列号/);
    const answer = await ask(serial);
    assert.ok(answer.understanding.includes(power + ' kW'));
    assert.ok(answer.sourceNote.includes(book.split(' ')[0]));
    assert.ok(answer.sourceNote.includes('第' + page + '页'));
    assert.equal(answer.understanding.split(power + ' kW').length, 2);
  }
  const clarify = session();
  assert.match((await clarify('我这台2025R多少匹？')).questions[0].text, /发动机.*PTO/);
  await clarify('发动机');
  await clarify('OMTR122882 E2');
  const gross = await clarify('NP002321');
  assert.match(gross.understanding, /17\.8 kW.*23\.9 hp.*J1995/);
  for (const question of ['英文出口版操作手册 OMTR139957 J4，整机序列号 NP000091。PTO功率是多少？',
    '英文出口版操作手册 OMTR139957 E2，整机序列号 RS000001。PTO功率是多少？',
    '北美版操作手册 OMTR122882 E2，整机序列号 NP000091。PTO功率是多少？']) {
    const reply = await session()(question);
    assert.doesNotMatch(reply.understanding, /12\.8|13\.6/);
  }
  // A text match on the pump must not turn a specification request into
  // a contamination diagnosis. The torque unit gap also belongs to the
  // original row, even though the request contains “额定转速”.
  for (const mode of ['auto', 'knowledge_only'] as const) {
    for (const [book, serial, page] of [['OMTR139957 J4', 'RS000001', '132'], ['OMTR122882 E2', 'NP000001', '131']]) {
      for (const [topic, value, id] of [
        ['液压泵型式是什么', '齿轮泵', '024'], ['静液压泵是什么', 'Open Center', '025'],
        ['发动机在额定转速下的扭矩是多少', '未在 53.1 旁标出公制单位', '010'],
        ['额定转速是多少', '3200 rpm', '007'],
      ]) {
        const content = '2025R 英文出口操作手册 ' + book + '，整机序列号 ' + serial + '。' + topic + '？';
        const response = await service(parseDiagnosticRequest({
          ...machine, diagnosisMode: mode, messages: [{ role: 'user', content }],
        }));
        const answer = response.diagnosticReply!;
        assert.ok(answer.understanding.includes(value));
        assert.equal(answer.causes.length, 0);
        assert.ok(answer.sourceNote.includes('第' + page + '页'));
        assert.ok(answer.sourceNote.includes('P146-' + id));
      }
    }
  }
  const danger = session();
  await danger('2025R 的 PTO 功率是多少？');
  await danger('OMTR122882 E2');
  const stop = await danger('PTO 还在转能伸手清理吗？');
  assert.match(stop.understanding, /停止|停机|危险/);
  assert.doesNotMatch(stop.understanding, /12\.8|13\.6|整机序列号/);
  assert.equal(calls, 0);
});

test('Kubota topics match the publication, explicit drive column, warning label and cited table', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local manual'); } },
    { config: { logDecisions: false } });
  const us = '美国版随车操作手册 3C341-9971-1。';
  const machine = { brand: '久保田', machineType: '拖拉机', model: 'M7040SUD' };
  const ask = async (question: string) => (await service(parseDiagnosticRequest({
    ...machine, diagnosisMode: 'knowledge_only', messages: [{ role: 'user', content: question }],
  }))).diagnosticReply!;
  const engine = await ask(us + '发动机排量多少？');
  assert.match(engine.understanding, /3331 cm³/);
  assert.match(engine.sourceNote, /第20页.*P020-/);
  assert.equal(engine.causes.length, 0);
  for (const [config, value] of [['两驱', '1 至 5 mm'], ['四驱', '2 至 8 mm']]) {
    const answer = await ask(us + '实车' + config + '。前轮前束多少？');
    assert.ok(answer.understanding.includes(value));
    assert.match(answer.sourceNote, /第78页/);
  }
  for (const query of [us, us + '两驱和四驱。', '欧洲版随车手册 3C341-9971-1。四驱。',
    '美国版随车手册 3C341-9999-1。两驱。']) {
    assert.doesNotMatch((await ask(query + '前轮前束多少？')).understanding, /1 至 5 mm|2 至 8 mm/);
  }
  const decal = await ask(us + '安全标贴 3N300-9892-1 表示什么？');
  assert.match(decal.sourceNote, /第18页/);
  assert.ok(resolveScope('手册编号 3N300-9892-1', machine).manualNumbers?.includes('3N300-9892-1'));
  assert.doesNotMatch((await ask(us + '手册编号 3N300-9892-1，发动机排量？')).understanding, /3331/);
  assert.match((await ask(us + '油箱容量多大？')).understanding, /70 L/);
  for (const part of ['液压油箱', '机油箱', '备用油箱']) {
    assert.doesNotMatch((await ask(us + part + '容量多大？')).understanding, /70 L/);
  }
  const oil = await ask(us + '发动机机油多久换？');
  assert.match(oil.understanding, /50 小时.*400 小时/);
  const filter = await ask(us + '机油滤清器多久换？');
  assert.match(filter.understanding, /机油滤清器.*50 小时.*400 小时/);
  assert.notEqual(oil.sourceNote, filter.sourceNote);
  const coolant = await ask(us + '防冻液比例？');
  assert.match(coolant.understanding, /50%.*低于 50%.*不能/);
  assert.match(coolant.sourceNote, /第84页.*第85页/);
});


test('Kubota asks only for missing data, follows observations and interrupts a manual lookup for a live danger', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local manual'); } },
    { config: { logDecisions: false } });
  const us = '美国版随车操作手册 3C341-9971-1。';
  const machine = { brand: '久保田', machineType: '拖拉机', model: 'M7040SU' };
  function session() {
    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    return async (question: string) => {
      messages.push({role: 'user', content: question});
      const result = await service(parseDiagnosticRequest({ ...machine, diagnosisMode: 'knowledge_only', messages }));
      messages.push({role: 'assistant', content: result.choices[0].message.content});
      return result.diagnosticReply!;
    };
  }
  const ask = session();
  assert.match((await ask('这车的前轮前束多少？')).questions[0].text, /编号.*版本/);
  const missing = await ask('美国版 3C341-9971-1');
  assert.match(missing.questions[0].text, /两轮驱动.*四轮驱动/);
  assert.doesNotMatch(missing.understanding, /\bmm\b/);
  assert.match((await ask('四驱')).understanding, /2 至 8 mm/);
  const stop = session();
  await stop(us + '前轮前束多少？');
  const danger = await stop('还没停稳，水温太高了能不能开水箱盖？');
  assert.match(danger.understanding, /不要在热机或带压时开盖/);
  assert.doesNotMatch(danger.understanding, /前轮前束|至 8 mm/);
  const symptom = await session()(us + '我车现在没冒黑烟，动力不足，咋回事');
  assert.ok(symptom.causes.some(cause => cause.text.includes('空气滤清器') &&
    cause.evidenceIds.includes('KB-M7040SU-3C34199711-002')));
  assert.match(symptom.sourceNote, /第89页/);
  assert.doesNotMatch(symptom.sourceNote, /KB-M7040SU-3C34199711-004/);
  const smoke = await session()(us + '排气管冒黑烟，咋回事？');
  assert.match(smoke.sourceNote, /KB-M7040SU-3C34199711-004/);
  assert.match(smoke.questions[0].text, /冷车|负荷/);
  const fluids = session();
  const clarify = await fluids(us + '液压油箱多大？');
  assert.match(clarify.questions[0].text, /发动机机油.*变速箱油/);
  assert.doesNotMatch(clarify.understanding, /70 L|44 L|11 L/);
  assert.match((await fluids('变速箱油')).understanding, /44 L/);
  const separate = session();
  await separate(us + '液压油箱多大？');
  assert.match((await separate('单独的液压油箱')).understanding, /别套用变速箱/);
  const other = await session()(us + '提升器无力');
  assert.ok(!other.causes.some(cause => cause.evidenceIds.includes('KB-M7040SU-3C34199711-002')));
});

test('Automatically handle incomplete model, drive and power questions before any external request', async () => {
  let calls = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => {
    calls++; throw Error('unexpected external request');
  } }, { config: { logDecisions: false } });
  const session = (model: string) => {
    const messages: { role: 'assistant' | 'user'; content: string }[] = [];
    return async (content: string) => {
      messages.push({ role: 'user', content });
      const result = await service(parseDiagnosticRequest({
        machineType: '拖拉机', model, brand: model === '2025R' ? '约翰迪尔' : '久保田', diagnosisMode: 'auto', messages,
      }));
      messages.push({ role: 'assistant', content: result.choices[0].message.content });
      return result.diagnosticReply!;
    };
  };
  const us = '美国版 3C341-9971-1。';
  const wrong = await session('M7040')(us + '发动机排量是多少？');
  assert.match(wrong.understanding, /完整型号/);
  assert.doesNotMatch(wrong.understanding, /3331/);
  const drive = session('M7040SU');
  const choice = await drive(us + '两驱四驱，前轮前束多少？');
  assert.match(choice.questions[0].text, /两轮驱动.*四轮驱动/);
  assert.doesNotMatch(choice.understanding, /至 [58] mm/);
  const selected = await drive('实车四驱');
  assert.match(selected.understanding, /2 至 8 mm/);
  assert.match(selected.sourceNote, /第78页/);
  assert.match((await session('M7040SU')('美国版 3C341-9999-1。前轮前束多少？')).understanding, /编号.*不匹配/);
  const power = session('2025R');
  assert.match((await power('我这车多少匹？')).questions[0].text, /发动机.*PTO/);
  assert.match((await power('PTO')).questions[0].text, /OMTR/);
  assert.match((await power('OMTR122882 E2')).questions[0].text, /序列号/);
  assert.match((await power('NP000091')).understanding, /12\.8 kW/);
  assert.equal(calls, 0);
});

test('SyncroPlus 按随车印次回答倒挡，区分型号对应的发动机及排气配置', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('local only'); } },
    { config: { logDecisions: false } });
  const reverse = '欧洲版随车手册 OMAL213150 L4。SyncroPlus 30 km/h 版 12/4，SRI 700 mm，常规挡 AR 挡，理论车速是多少？';
  for (const diagnosisMode of ['auto', 'knowledge_only']) {
    const ask = (model: string, content: string) => service(parseDiagnosticRequest({
      brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode, messages: [{ role: 'user', content }],
    }));
    const selected = await ask('6115M', reverse);
    assert.equal(selected.diagnosisTrace?.aiAttempts, 0);
    assert.equal(selected.knowledgeSources.length, 1);
    const row = selected.knowledgeSources[0];
    assert.equal(row.entryId, 'KB-JD-6M-OMAL213126-L5-SRI-P100-025');
    assert.equal(row.sourceId, 'SRC-JD-OMAL213150-L4-EU');
    assert.match(row.answerScope!, /6115M.*4045HL497/);
    assert.doesNotMatch(row.answerScope!, /4045HL289/);
    assert.match(selected.diagnosticReply.understanding, /倒车表列 2\.9 km\/h（1\.8 mph）/);
    assert.match(selected.diagnosticReply.sourceNote, /PDF物理第110、109、429、430、431、434页，印刷第45-4、45-3、145-10、145-11、145-12、145-15页/);
    const forward = reverse.replace('AR 挡', 'A1 挡');
    const multi = await ask('6125M', forward);
    assert.match(multi.knowledgeSources[0].answerScope!, /4045HL496.*4045HL289，仅限无尾气净化系统/);
    const machine = { brand: '约翰迪尔', model: '6125M', machineType: '拖拉机' };
    for (const engineModel of ['4045HL496', '4045HL289', '4045HL497']) {
      const exact = retrieve(forward, 5, { ...machine, engineModel });
      assert.equal(exact.some(hit => hit.entryId === multi.knowledgeSources[0].entryId), engineModel !== '4045HL497');
    }
    const marker = await ask('6115M', reverse.replace('L4', 'L5'));
    assert.match(marker.diagnosticReply.questions[0].text, /ISSUE/);
    assert.equal(marker.knowledgeSources.length, 0);
  }
});

test('6MC 和 6RC 的合表不互借配置，规格有冲突时只提示核对', async () => {
  let calls = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { calls++; throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const book = '欧洲版随车手册 OMAL226282 A0。';
  const auto = book + 'AutoQuad PLUS 40 km/h 版 24/24，出厂配爬行变速箱，SRI 700 mm，常规挡 A1 挡，理论车速是多少？';
  for (const diagnosisMode of ['auto', 'knowledge_only']) {
    const ask = (model: string, content: string) => service(parseDiagnosticRequest({
      brand: '约翰迪尔', model, machineType: '拖拉机', diagnosisMode, messages: [{ role: 'user', content }],
    }));
    const rc = await ask('6095RC', auto);
    const mc = await ask('6095MC', auto.replace('AutoQuad', 'PowrQuad'));
    for (const result of [rc, mc]) {
      assert.equal(result.knowledgeSources[0].entryId, 'KB-JD-6MC-RC-OMAL226282-A0-SRI-P90-035');
      assert.match(result.diagnosticReply.understanding, /前进表列 1\.5 km\/h.*AutoQuad PLUS 仅用于 RC/);
    }
    for (const name of ['AutoQuad', 'ＡｕｔｏＱｕａｄ']) {
      const invalid = await ask('6095MC', auto.replace('AutoQuad', name));
      assert.equal(invalid.knowledgeSources.length, 0);
      assert.doesNotMatch(invalid.diagnosticReply.understanding, /表列 \d|mph/);
    }
    for (const cell of ['725 mm，爬行挡 CR4', '750 mm，常规挡 A1']) {
      const pending = await ask('6095MC', book + 'PowrQuad PLUS 30 km/h 版 16/16，SRI ' + cell + ' 挡，理论车速是多少？');
      assert.equal(pending.knowledgeSources.length, 0);
      assert.equal(pending.diagnosticReply.supportLevel, 'none');
      assert.match(pending.diagnosticReply.understanding, /表速与同册传动规格范围不一致/);
      assert.doesNotMatch(pending.diagnosticReply.understanding, /表列 \d|mph|rpm/);
    }
  }
  assert.equal(calls, 0);
});

test('按用户口述逐步核实轮距信息，区分重载轮辋和普通轮辋，事故打断查表', async () => {
  let calls = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { calls++; throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const q = '欧洲／出口版随车手册 OMAL212524 L4。法兰后桥，2 位轮辋，后胎 VF 650/60R38，交付时的后轮距是多少？';
  for (const diagnosisMode of ['auto', 'knowledge_only']) {
    const make = (model: string) => {
      const history: { role: 'user' | 'assistant'; content: string }[] = [];
      return async (content: string, append = true) => {
        const input = { role: 'user' as const, content };
        const out = await service(parseDiagnosticRequest({
          brand: '约翰迪尔', machineType: '拖拉机', model, diagnosisMode, messages: [...history, input],
        }));
        if (append) history.push(input, { role: 'assistant', content: out.choices[0].message.content });
        return out;
      };
    };
    const turn = make('6125R');
    const pick = await turn(q);
    assert.equal(pick.knowledgeSources.length, 0);
    assert.match(pick.diagnosticReply.questions[0].text, /重载表/);
    const unsure = await turn('不知道', false);
    assert.doesNotMatch(unsure.diagnosticReply.understanding, /\d+ mm/);
    assert.equal(unsure.diagnosticReply.questions.length, 0);
    const danger = await turn('现在爆胎了，咋办', false);
    assert.equal(danger.coordination?.route, 'safe');
    assert.match(danger.diagnosticReply.understanding, /安全停车/);
    for (const [answer, size] of [['普通', '1812'], ['补充：重载', '1830']]) {
      const ok = await turn(answer, false);
      assert.equal(ok.knowledgeSources.length, 1);
      assert.match(ok.knowledgeSources[0].locator!, /^PDF物理第318页，印刷第65-47页/);
      assert.equal(ok.knowledgeSources[0].sourceId, 'SRC-JD-OMAL212524-L4-EU');
      assert.ok(ok.diagnosticReply.understanding.includes(size + ' mm'));
    }
    const front = make('6105M');
    for (const [s, field] of [['我想知道前面两个轮子隔着多远啊', '胎侧'], ['10.5/80-18 -I3，1号', '前桥'], ['二段式前桥，2 位标准轮辋', '手册']]) {
      const step = await front(s);
      assert.equal(step.knowledgeSources.length, 0);
      assert.equal(step.diagnosticReply.questions.length, 1);
      assert.ok(step.diagnosticReply.questions[0].text.includes(field));
    }
    const first = await front('OMAL213126 L5');
    assert.match(first.diagnosticReply.understanding, /10\.5\/80-18 -I3.*1758 mm/);
    assert.equal(first.knowledgeSources[0].entryId, 'KB-JD-6M-OMAL213126-L5-RIM-P195-002');
    const bad = q.replace('2 位轮辋', '2 位普通轮辋');
    for (const invalid of [bad + '能上路吗？', bad + '能装吗？', bad.replace('交付时', '位置 3'),
      bad.replace('普通', '普通或重型'), bad.replace('法兰后桥', '二段式前桥'), bad.replace('L4', 'X1')]) {
      const reject = await make('6125R')(invalid);
      assert.equal(reject.knowledgeSources.length, 0);
      assert.doesNotMatch(reject.diagnosticReply.understanding, /\d+ mm/);
    }
    const mc = await make('6105MC')('欧洲／出口版随车手册 OMAL222851 G6。法兰后桥，2 位普通轮辋，后胎 16.9R30，位置 2，后轮距是多少？');
    assert.match(mc.diagnosticReply.understanding, /位置 2 禁止安装/);
    assert.doesNotMatch(mc.diagnosticReply.understanding, /\d+ mm/);
    assert.equal(mc.knowledgeSources[0].sourceId, 'SRC-JD-OMAL222851-G6-EU');
    assert.match(mc.knowledgeSources[0].locator!, /^PDF物理第254页/);
    const dash = await make('6115R')('北美版随车手册 OMAL212532 L4。法兰后桥，16 位普通轮辋，后胎 480/70R-38，位置 1，后轮距是多少？');
    assert.match(dash.diagnosticReply.understanding, /480\/70R-38.*1916 mm.*原印胎号/);
    assert.match(dash.knowledgeSources[0].locator!, /^PDF物理第301页/);
  }
  assert.equal(calls, 0);
});

test('7R 九册按随车版本选取载荷证据，分清单条轮胎载荷和整桥基准胎压', async () => {
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const identity = { brand: '约翰迪尔', model: '7R 210', machineType: '拖拉机' };
  const markets = { NA: '北美版', EU: '欧洲版', EXPORT: '英文出口版' };
  for (const [book, issue, market, lo, hi, page] of [
    ['OMTA17289', 'H0', 'NA', 110101, 125000, 208],
    ['OMTA17292', 'H0', 'EXPORT', 110101, 125000, 213],
    ['OMTA17295', 'H0', 'EU', 110101, 125000, 213],
    ['OMTA22619', 'G1', 'NA', 125001, 130000, 200],
    ['OMTA22621', 'G1', 'EU', 125001, 130000, 205],
    ['OMTA22622', 'G1', 'EXPORT', 125001, 130000, 203],
    ['OMTA28689', 'G2', 'EU', 130001, 135000, 206],
    ['OMTA28701', 'G2', 'EXPORT', 130001, 135000, 203],
    ['OMTA28704', 'G2', 'NA', 130001, 135000, 201],
  ] as const) {
    const vehicle = market === 'EU' ? { ...identity, model: '7R 230' } : identity;
    const header = '随车手册' + markets[market] + ' ' + book + ' ' + issue + '，整机序列号' + lo + '，';
    const query = header + '单胎，负荷指数 137，最大额定胎压下每条轮胎的最大载荷是多少？';
    const id = 'KB-JD-OMTA30581-H3-LOAD-P203-001';
    const source = ['SRC-JD', book, issue, market].join('-');
    if (market === 'EU') assert.ok(!retrieve(query, 3, identity).some(row => row.entryId === id));
    for (const invalid of [query.replace(issue, 'Z6'), query.replace(String(lo), String(hi + 1)),
      query.replace(String(lo), String(lo - 1)), query.replace(markets[market], market === 'NA' ? '欧洲版' : '北美版')]) {
      assert.ok(!retrieve(invalid, 3, vehicle).some(row => row.entryId === id), invalid);
    }
    for (const diagnosisMode of ['auto', 'knowledge_only']) {
      const result = await service(parseDiagnosticRequest({ ...vehicle, diagnosisMode, messages: [{ role: 'user', content: query }] }));
      assert.deepEqual(result.knowledgeSources.map(row => [row.entryId, row.sourceId, row.usage]), [[id, source, 'answer-evidence']]);
      assert.equal(result.diagnosisTrace?.aiAttempts, 0);
      assert.match(result.diagnosticReply!.understanding, /每条轮胎最多承载 2300 kg/);
      assert.ok(result.diagnosticReply?.sourceNote.includes('物理第' + page + '页，印刷第80-2页'));
    }
  }
  const content = '随车手册英文出口版 OMTA28701 G2，整机序列号130001，前轮第42组380/85R34单胎，载荷指数146，速度级别A8，实测轴荷5900kg，原表基准胎压是多少？';
  const result = await service(parseDiagnosticRequest({ ...identity, model: '7R 230', messages: [{ role: 'user', content }] }));
  assert.equal(result.knowledgeSources[0]?.entryId, 'KB-JD-OMTA28701-G2-TP-P206-001');
  assert.match(result.diagnosticReply!.understanding, /整桥轴荷 5900 kg，原表基准胎压 241 kPa/);
  assert.ok(result.diagnosticReply?.sourceNote.includes('物理第206页，印刷第80A-1页'));
});

test('口述轴荷不清时只追问缺项，确认实测重量后在本地按原册查表', async () => {
  let attempts = 0;
  const service = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { attempts++; throw Error('unexpected'); } },
    { config: { logDecisions: false } });
  const machine = { brand: '约翰迪尔', model: '7R 230', machineType: '拖拉机' };
  const start = '随车手册英文出口版 OMTA28701 G2，整机序列号130001，前轮第42组380/85R34单胎，载荷指数146，速度级别A8，';
  const ask = (messages: { role: 'user' | 'assistant'; content: string }[]) =>
    service(parseDiagnosticRequest({ ...machine, messages, diagnosisMode: 'auto' }));
  for (const phrase of ['轴荷不清', '实测轴荷还没称过', '整桥轴荷：不确定', '轴荷还没测']) {
    const first = { role: 'user' as const, content: start + phrase + '，原表基准胎压是多少？' };
    const pending = await ask([first]);
    assert.equal(pending.diagnosticReply?.questions.length, 1);
    assert.match(pending.diagnosticReply!.questions[0].text, /实测轴荷/);
    assert.deepEqual(pending.knowledgeSources, []);
    const reply = { role: 'assistant' as const, content: pending.choices[0].message.content };
    const stop = await ask([first, reply, { role: 'user', content: '不知道' }]);
    assert.deepEqual(stop.knowledgeSources, []);
    assert.doesNotMatch(stop.choices[0].message.content, /kPa/);
    const answer = await ask([first, reply, { role: 'user', content: '5900公斤' }]);
    assert.equal(answer.knowledgeSources[0]?.sourceId, 'SRC-JD-OMTA28701-G2-EXPORT');
    assert.match(answer.diagnosticReply!.understanding, /5900 kg，原表基准胎压 241 kPa/);
    assert.ok(answer.diagnosticReply?.sourceNote.includes('物理第206页，印刷第80A-1页'));
  }
  assert.equal(attempts, 0);
  for (const phrase of ['实测轴荷5900kg，轴荷不清', '轴荷不清，整车重5900公斤', '轴荷不清，大概5900公斤', '轴荷不清，实测桥荷5900kg']) {
    assert.ok(!retrieve(start + phrase + '，原表基准胎压是多少？', 3, machine).some(row => row.entryId?.includes('-TP-')));
  }
});
