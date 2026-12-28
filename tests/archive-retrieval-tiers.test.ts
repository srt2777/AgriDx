import assert from 'node:assert/strict';
import fs from 'node:fs';
import { observeSnapshotReads } from './helpers/snapshot-read';
import path from 'node:path';
import { before, test } from 'node:test';
import { DiagnosisRouter } from '../server/diagnosis/router';
import { createDiagnosticService } from '../server/diagnosis/service';
import { referenceVerification } from '../server/knowledge/evidence';
import { requestedFaultCodes } from '../server/knowledge/fault-codes';
import {
  clearRetrievalCache,
  loadKnowledgeBase,
  retrieve,
  retrieveWithDiagnostics,
  retrievalStats,
  type KnowledgeChunk,
} from '../server/knowledge/retriever';
import { loadKnowledgeSnapshot, reloadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { archiveApplicability, configureIndexedModels, queryWithoutIdentity, resolveScope } from '../server/knowledge/scope';
import { buildContextRegistry } from '../agent/context-tools';
import { ToolExecutor } from '../agent/tools';

const lf = { machineType: '拖拉机', brand: '东方红', model: 'LF1504' };
const lfSource = 'SRC-YTO-LF1504-SMLF150449010';
const archive = (chunks: KnowledgeChunk[]) => chunks.filter(chunk => chunk.sourceId);

before(() => loadKnowledgeBase());

test('recognizes the original Deere export market labels and limits the joint Australia and New Zealand edition', () => {
  const context = { machineType: '拖拉机', brand: '约翰迪尔', model: '5075M' };
  const euQuestion = '约翰迪尔 5075M 欧洲出口版 OMSU63500 B3，整机外观图在原厂目录哪一页？';
  const eu = retrieve(euQuestion, 12, context).find(chunk => chunk.sourceId === 'SRC-JD-OMSU63500-B3-EU');
  assert.equal(eu?.applicability, 'matched');
  assert.equal(archiveApplicability(eu!, resolveScope(euQuestion.replace('欧洲出口版', '未确认是否是欧洲出口版'), context)), undefined);
  assert.equal(archiveApplicability(eu!, resolveScope(euQuestion.replace('欧洲出口版', '澳大利亚及新西兰版'), context)), undefined);

  const auQuestion = '约翰迪尔 5075M 澳大利亚及新西兰版 OMTR151712 L5，整机外观图在原厂目录哪一页？';
  const au = retrieve(auQuestion, 12, context).find(chunk => chunk.sourceId === 'SRC-JD-OMTR151712-L5-AU');
  assert.equal(au?.applicability, 'matched');
  assert.equal(archiveApplicability(au!, resolveScope(auQuestion + ' ' + auQuestion, context)), 'matched');
  assert.equal(archiveApplicability({ ...au!, version: 'OMTR151712 L5 澳大利亚版' }, resolveScope(auQuestion, context)), undefined);
  assert.equal(archiveApplicability(au!, resolveScope(auQuestion.replace('澳大利亚及新西兰版', '未确认是否是澳大利亚及新西兰版'), context)), undefined);
  assert.equal(archiveApplicability(au!, resolveScope(auQuestion.replace('澳大利亚及新西兰版', '澳大利亚及新西兰版，中国市场交付'), context)), undefined);
});

test('approved manual page text is recognized without inferring inspection or field validation', () => {
  assert.equal(referenceVerification('项目方审核通过。证据页文本已核验。附件核验仅限所列选页。'), 'verified');
  assert.equal(referenceVerification('项目方审核通过。证据页文本待核验。'), 'pending');
  assert.equal(referenceVerification('项目方审核通过。计划证据页文本已核验。'), 'unspecified');
  assert.equal(referenceVerification('证据页文本已核验。证据与原文不符。'), 'failed');
});

test('requires the correct MF300 steering configuration for parts and pressure evidence', () => {
  const context = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  const snapshot = loadKnowledgeSnapshot();
  const lookup = (id: string, query: string, machine = context) =>
    archiveApplicability(snapshot.getEntry(`KB-MF-300-1856559M1-FR-${id}`)!, resolveScope(query, machine));
  assert.equal(lookup('P319-003', '四驱没有安装辅助液压，转向器型号'), 'matched');
  assert.equal(lookup('P319-004', '四驱装有辅助液压，转向器型号'), 'matched');
  assert.equal(lookup('P319-004', '四驱未安装辅助液压，转向器型号'), undefined);
  assert.equal(lookup('P319-004', '四驱不确定是否装有辅助液压，转向器型号'), undefined);
  assert.equal(lookup('P319-004', '四驱配备辅助液压，这台又没有辅助液压，转向器型号'), undefined);
  assert.equal(lookup('P319-004', '四驱配备辅助液压，转向器型号', { ...context, model: 'MF383' }), undefined);
  assert.equal(lookup('P323-008', '转向泵与油箱一体，11A-01四缸转向试验压力'), 'matched');
  assert.equal(lookup('P323-008', '转向与辅助双泵，11A-01四缸转向试验压力'), undefined);
  assert.equal(lookup('P323-008', '尚未核实转向泵与油箱一体，11A-01四缸转向试验压力'), undefined);
  assert.equal(lookup('P323-008', '转向泵与油箱一体，11A-01试验压力', { ...context, model: 'MF398' }), undefined);
});

test('recognizes MF300 steering cylinder shims and tools in the parts context', () => {
  const machine = { machineType: '拖拉机', brand: '麦赛福格森', model: 'MF390' };
  const shim = '1856 559 M1 两驱 11A-09，垫片 1695 041 M1 厚度是多少？';
  const tool = '1856 559 M1 两驱转向缸 M-F454 双定位轴装在哪？';
  for (const [question, expected] of [[shim, 'P337-018'], [tool, 'P339-004']]) {
    assert.equal(resolveScope(question, machine).identityConflict, false);
    assert.ok(retrieve(question, 12, machine).some(chunk =>
      chunk.entryId === `KB-MF-300-1856559M1-FR-${expected}` && chunk.applicability === 'matched'));
  }
});

test('a one-result Agent lookup retains the exact model and original manual entry', async () => {
  const agent = new ToolExecutor(buildContextRegistry());
  const result = await agent.execute('search_knowledge', {
    query: '变速箱里的油位怎么看？油尺在哪里？',
    context: { brand: '约翰迪尔', model: '4105' },
    limit: 1,
  });
  assert.ok(result.ok, result.content);
  const [hit] = JSON.parse(result.content).chunks;
  assert.equal(hit.entryId, 'KB-JD-4105-OM-OMLV19957-136');
  assert.equal(hit.applicability, 'matched');
  const detail = await agent.execute('get_knowledge_entry', { entryId: hit.entryId, sourceId: hit.sourceId });
  assert.ok(detail.ok, detail.content);
  const entry = JSON.parse(detail.content);
  assert.equal(entry.locator, hit.locator);
  assert.deepEqual(entry.models, ['4105']);
  assert.match(entry.content, /油尺/);
});

test('LF1504 overheating recalls its cooling safety reference without borrowing another LF manual', () => {
  const found = retrieve('东方红 LF1504 水温过高', 12, lf);
  const cooling = found.find(chunk => chunk.entryId === 'KB2000-20261015-YTOLF1504-010');
  assert.ok(cooling, 'the existing hot-coolant-cap safety card is a component reference');
  assert.equal(cooling.sourceId, lfSource);
  assert.equal(cooling.retrieval?.tier, 'component');
  assert.equal(cooling.retrieval.referenceOnly, true);
  assert.ok(cooling.retrieval.basis.length > 0);
  assert.ok(archive(found).every(chunk => chunk.sourceId === lfSource));
  assert.ok(found.every(chunk => !chunk.retrieval || chunk.retrieval.tier !== 'general' || chunk.retrieval.referenceOnly));
});

test('series retrieval requires explicit manual model coverage and retains emission boundaries', () => {
  const found = retrieve('不能起动应先区分起动机是否转动', 12, {
    machineType: '拖拉机', brand: '约翰迪尔', model: '6E-1204(G4)',
  });
  const manual = found.find(chunk => chunk.entryId === 'KB-JD-6E-G4-OMTR115296-004');
  assert.ok(manual);
  assert.ok(manual.models?.some(model => model.replace(/\s/g, '') === '6E-1204(G4)'));
  assert.equal(manual.retrieval?.tier, 'series');
  for (const model of ['6E-1604(G4)', '6E-1204(G3)', '6E-1204-X(G4)']) {
    const incompatible = retrieve('不能起动应先区分起动机是否转动', 20, {
      machineType: '拖拉机', brand: '约翰迪尔', model,
    });
    assert.ok(!archive(incompatible).some(chunk => chunk.sourceId === manual.sourceId), model);
  }
  const nationalFour = retrieve('东方红 LF1504 国四 水温过高', 20, lf);
  assert.ok(!archive(nationalFour).some(chunk => chunk.sourceId === lfSource));
});

test('diagnostics distinguish a known manual with no topic result from an unavailable model manual', () => {
  const known = retrieveWithDiagnostics('量子纠缠', 6, lf);
  assert.equal(known.manualAvailable, true);
  assert.equal(known.outcome, 'no_results');
  assert.deepEqual(known.chunks, []);
  const absent = retrieveWithDiagnostics('量子纠缠', 6, { ...lf, model: 'LF99999' });
  assert.equal(absent.manualAvailable, false);
  assert.equal(absent.outcome, 'no_manual');
  assert.deepEqual(archive(absent.chunks), []);
});

test('a shared fault number requires its controller prefix before retrieving exact manual evidence', async t => {
  const cards = loadKnowledgeSnapshot().chunks.filter(chunk =>
    chunk.sourceId === lfSource && chunk.entryType === '维护/故障知识' && chunk.entryId && chunk.heading.includes('｜'));
  const [powerShift, autoPowr] = cards;
  assert.ok(powerShift && autoPowr);
  const original = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = original(...args);
    const relevant = [[powerShift, 'PTP 000177.17、P242F'], [autoPowr, 'PTI 177.17']] as const;
    return relevant.filter(([card]) => String(args[0]) === path.resolve(card.source))
      .reduce<string | Buffer>((text, [card, code]) => {
        const input = String(text);
        const newline = input.includes('\r\n') ? '\r\n' : '\n';
        const heading = `## ${card.heading}${newline}`;
        return input.replace(heading, `${heading}${newline}- 故障码：${code}${newline}`);
      }, data);
  });
  t.after(() => { mock.mock.restore(); reloadKnowledgeSnapshot(); });
  const untouched = loadKnowledgeSnapshot().chunks.find(card =>
    card.entryId && card.sourceId && card.source !== powerShift.source && card.source !== autoPowr.source)!;
  const refreshed = reloadKnowledgeSnapshot();
  assert.equal(refreshed.getEntry(untouched.entryId!), untouched);
  assert.notEqual(refreshed.getEntry(powerShift.entryId!), powerShift);
  assert.ok(refreshed.getEntry(powerShift.entryId!)?.text.includes('PTP 000177.17'));
  assert.ok(!powerShift.text.includes('PTP 000177.17'));

  const executor = new ToolExecutor(buildContextRegistry());
  const ambiguous = await executor.execute('search_knowledge', { query: '故障码 177.17 是什么', context: lf, limit: 1 });
  const ambiguousBody = JSON.parse(ambiguous.content);
  assert.deepEqual(ambiguousBody.chunks, []);
  assert.deepEqual(ambiguousBody.faultCodeAmbiguity, [{ number: '177.17', controllers: ['PTI', 'PTP'] }]);
  assert.deepEqual(retrieve('177.17', 6, lf), []);
  const diagnose = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => { throw new Error('ambiguous code invoked provider'); } },
    { config: { logDecisions: false } });
  const reply = await diagnose({ ...lf, history: [{ role: 'user', content: '故障码 177.17 是什么' }], diagnosisMode: 'ai_assisted' });
  assert.equal(reply.diagnosisTrace?.aiAttempts, 0);
  assert.deepEqual(reply.diagnosticReply?.questions, [{ text: '请核对仪表上 177.17 前面的控制器前缀。', options: ['PTI', 'PTP'] }]);

  for (const [query, card] of [['PTP 177.17', powerShift], ['故障码 pti 177.17 是什么意思', autoPowr]] as const) {
    assert.deepEqual(retrieve(query, 5, lf).map(chunk => chunk.entryId), [card.entryId]);
  }
  const powertrain = retrieve('P242F', 5, lf);
  assert.deepEqual(powertrain.map(chunk => chunk.entryId), [powerShift.entryId]);
  assert.deepEqual(powertrain[0].faultCodes, ['PTP 000177.17', 'P242F']);
  assert.deepEqual(retrieve('如何排查？', 5, { ...lf, faultCodes: ['PTI 177.17'] }).map(chunk => chunk.entryId), [autoPowr.entryId]);
  assert.deepEqual(retrieve('故障码 ECU 177.17', 5, lf), []);
  assert.deepEqual(retrieve('故障码 177.18', 5, lf), []);
  assert.deepEqual(retrieve('PTP 177.17', 5, { ...lf, model: 'LF99999' }), []);
  assert.ok(retrieve('水温过高 177.17 摄氏度', 5, lf).length);
});

test('instrument display codes use their precise model table and retain legacy text search', t => {
  const card = loadKnowledgeSnapshot().chunks.find(chunk =>
    chunk.sourceId === lfSource && chunk.entryType === '维护/故障知识' && chunk.entryId && chunk.heading.includes('｜'));
  assert.ok(card);
  const original = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = original(...args);
    if (String(args[0]) !== path.resolve(card.source)) return data;
    const input = String(data);
    const newline = input.includes('\r\n') ? '\r\n' : '\n';
    const heading = `## ${card.heading}${newline}`;
    return input.replace(heading, `${heading}${newline}- 故障码：ERROR-8、ERROR-ENG、ERROR-41${newline}`);
  });
  t.after(() => { mock.mock.restore(); reloadKnowledgeSnapshot(); });
  reloadKnowledgeSnapshot();
  for (const query of ['东方红 LF1504 显示 error‑8', '故障码 ERROR-41 是什么', 'ERROR-ENG']) {
    assert.deepEqual(retrieve(query, 5, lf).map(chunk => chunk.entryId), [card.entryId]);
  }
  assert.deepEqual(retrieve('仪表故障怎么查', 5, { ...lf, faultCodes: ['ERROR-41'] })
    .map(chunk => chunk.entryId), [card.entryId]);
  assert.deepEqual(retrieve('故障码 ERROR-88', 5, lf), []);
  assert.ok(!archive(retrieve('ERROR-8', 5, { ...lf, model: 'LF99999' })).some(chunk => chunk.entryId === card.entryId));
  const legacy = retrieve('ERROR-ENG', 12, { brand: '久保田', model: 'M5-091' });
  assert.ok(legacy.some(chunk => chunk.entryId === 'KB-KB-M5-20261016-108'));
});

test('three-field displays preserve zeros and require a unique card for the exact model', async t => {
  const cards = loadKnowledgeSnapshot().chunks.filter(chunk =>
    chunk.sourceId === lfSource && chunk.entryType === '维护/故障知识' && chunk.entryId && chunk.heading.includes('｜'));
  const [target, differentSystem, conflicting, duplicate] = cards;
  assert.ok(target && differentSystem && conflicting && duplicate);
  const original = fs.readFileSync;
  const codes = [[target, '1 / 013 / 01'], [differentSystem, '2/013/01'],
    [conflicting, '3/204/05'], [duplicate, '3/204/05']] as const;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = original(...args);
    return codes.filter(([card]) => String(args[0]) === path.resolve(card.source))
      .reduce<string | Buffer>((text, [card, code]) => {
        const input = String(text);
        const newline = input.includes('\r\n') ? '\r\n' : '\n';
        const heading = `## ${card.heading}${newline}`;
        return input.replace(heading, `${heading}${newline}- 故障码：${code}${newline}`);
      }, data);
  });
  t.after(() => { mock.mock.restore(); reloadKnowledgeSnapshot(); });
  reloadKnowledgeSnapshot();

  const executor = new ToolExecutor(buildContextRegistry());
  const response = await executor.execute('search_knowledge', {
    query: '东方红 LF1504 仪表跳出 1 ／ 013 ／ 01 是什么', context: lf, limit: 5,
  });
  assert.equal(response.ok, true);
  const hits = JSON.parse(response.content).chunks;
  assert.deepEqual(hits.map((chunk: KnowledgeChunk) => [chunk.entryId, chunk.faultCodes, chunk.applicability]),
    [[target.entryId, ['1/013/01'], 'matched']]);
  assert.deepEqual(retrieve('如何处理仪表报警？', 5, { ...lf, faultCodes: ['2 / 013 / 01'] }).map(chunk => chunk.entryId),
    [differentSystem.entryId]);
  for (const query of ['故障码 1/013/02 是什么', '3/204/05', '013/01', '1/013',
    '故障码 013/01 是什么意思', '故障码 1/013 是什么意思', '故障码 1/13/01', '故障码 1/013/1']) {
    assert.deepEqual(retrieve(query, 5, lf), [], query);
  }
  assert.deepEqual(retrieve('1/013/01', 5), []);
  assert.deepEqual(retrieve('1/013/01', 5, { ...lf, model: 'LF99999' }), []);
  assert.deepEqual(retrieve('怎么查？', 5, { ...lf, faultCodes: ['1 / 013'] }), []);
  assert.ok(retrieve('东方红 LF1504 水温过高，原单号 1/999/99', 5, lf).length);
  assert.equal(resolveScope('井关 TJW1233 故障码 3/204/05', { brand: 'ISEKI', model: 'TJW1233' }).identityConflict, false);
});

test('hydraulic test-port labels remain in the query without conflicting with tractor identity', () => {
  const context = { machineType: '拖拉机', brand: 'Belarus', model: '3522.5' };
  for (const query of [
    '前后悬挂同时举升乏力且无异响时测 M3 压力',
    '前后悬挂同时举升乏力且无异响时测压口 M3 怎么测',
    'hydraulic lift is weak at pressure test port M3',
  ]) {
    assert.equal(resolveScope(query, context).identityConflict, false, query);
    assert.ok(queryWithoutIdentity(query).includes('M3'), query);
  }
  for (const query of ['机型 M3 的前后悬挂压力怎么测', '机型 6E-1204(G4) 的测压口 M3 怎么测']) {
    assert.equal(resolveScope(query, context).identityConflict, true, query);
  }
});

test('a documented Cyrillic model alias matches through the Agent and diagnosis service', async t => {
  const indexRoot = path.resolve('知识库/整理后的知识库/农用拖拉机知识库');
  const before = loadKnowledgeSnapshot();
  const host = before.chunks.find(chunk => chunk.sourceId === lfSource && chunk.entryId)!;
  // A two-row insertion in the first file moves every following shard.
  // Compare both the reused object and the logical position across the shift.
  const unaffected = before.getEntry('KB-JD-6R-OMAL225902-L1-RIM-FND-P428-001');
  assert.ok(unaffected?.entryId);
  const position = before.chunks.indexOf(unaffected);
  const sourceFor = (id: string, model: string, version: string) => ({
    source_id: `SRC-TEST-${id}`, brand: 'Belarus', model, models: [model],
    title: '合成资料夹具', document_type: '拖拉机整机操作说明书', version, path: host.originalPath!,
    url: 'https://example.invalid/tractor-fixture.pdf', scope_boundary: '仅用于离线合成测试',
  });
  const target = sourceFor('3022DC1', '3022DC.1', '3022ДЦ.1-0000010 РЭ（2015 年）');
  const adjacent = sourceFor('30221', '3022.1', '合成版');
  const title = '辅助蓄电池充电灯不熄';
  const entryFor = (source: typeof target) => ({
    entry_id: source.source_id.replace('SRC-', 'KB-'), source_id: source.source_id,
    brand: source.brand, model: source.model, models: source.models,
    title, knowledge_path: host.source, locator: '合成资料PDF第1页',
    status: '原文已核验；未实车验证', entry_type: '维护/故障知识',
  });
  const targetEntry = entryFor(target);
  const adjacentEntry = entryFor(adjacent);
  const entries = [targetEntry, adjacentEntry];
  const read = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = read(...args);
    const file = String(args[0]);
    if (file === path.join(indexRoot, 'sources.json')) return JSON.stringify([...JSON.parse(String(data)), target, adjacent]);
    if (file === path.join(indexRoot, 'entries.jsonl')) return [String(data).trimEnd(), ...entries.map(entry => JSON.stringify(entry))].join('\n');
    if (file === path.join(indexRoot, 'hierarchy.json')) {
      const index = JSON.parse(String(data));
      index.entries.push(...entries.map(entry => ({
        entry_id: entry.entry_id, components: [{ component_id: 'electrical', part_ids: [] }],
      })));
      return JSON.stringify(index);
    }
    if (file === path.resolve(host.source)) {
      return [String(data).trimEnd(), ...entries.map(entry => [
        `## ${entry.entry_id}｜${entry.title}`, '', '- 故障现象：合成试验台辅助蓄电池充电灯不熄。',
        '- 可能原因：试验台信号状态异常。', '- 诊断步骤：检查合成试验台的记录。', '- 维修建议：联系试验台维护人员。',
      ].join('\n'))].join('\n\n');
    }
    return data;
  });
  t.after(() => { mock.mock.restore(); reloadKnowledgeSnapshot(); });
  const shifted = reloadKnowledgeSnapshot();
  assert.equal(shifted.getEntry(unaffected.entryId), unaffected);
  assert.ok(position >= 0);
  assert.equal(shifted.chunks[position + entries.length], unaffected);
  assert.notEqual(shifted.getEntry(host.entryId!), host);

  const executor = new ToolExecutor(buildContextRegistry());
  const diagnose = createDiagnosticService({
    hasAnyConfigured: () => false, chat: async () => { throw new Error('知识库模式不调用模型'); },
  }, { config: { logDecisions: false } });
  const symptom = `${title}怎么查`;
  const isAliasFixture = (entryId?: string) =>
    entryId === targetEntry.entry_id || entryId === adjacentEntry.entry_id;
  for (const identity of ['3022DC.1', '3022ДЦ.1', '3022дц.1', 'БЕЛАРУС-3022ДЦ.1', 'Belarus 3022ДЦ.1']) {
    const query = `${identity}${symptom}`;
    const result = await executor.execute('search_knowledge', { query, limit: 3 });
    assert.equal(result.ok, true, query);
    const matches = JSON.parse(result.content).chunks as KnowledgeChunk[];
    assert.equal(matches[0]?.entryId, targetEntry.entry_id, query);
    assert.deepEqual(matches.filter(chunk => isAliasFixture(chunk.entryId)).map(chunk => [chunk.entryId, chunk.applicability]),
      [[targetEntry.entry_id, 'matched']], query);
    assert.equal(queryWithoutIdentity(query).replace(/^[\s-]+/, ''), symptom, query);
    const reply = await diagnose({ history: [{ role: 'user', content: query }], diagnosisMode: 'knowledge_only' });
    assert.equal(reply.knowledgeSources[0]?.entryId, targetEntry.entry_id, query);
    assert.deepEqual(reply.knowledgeSources.map(source => source.entryId).filter(isAliasFixture), [targetEntry.entry_id], query);
  }
  const followup = await diagnose({ history: [{ role: 'user', content: symptom }, { role: 'user', content: '3022дц.1' }],
    diagnosisMode: 'knowledge_only' });
  assert.equal(followup.knowledgeSources[0]?.entryId, targetEntry.entry_id);
  const explicit = { brand: 'Belarus', model: '3022DC.1', machineType: '拖拉机' };
  assert.deepEqual(retrieve(`3022ДЦ.1${symptom}`, 3, explicit).map(chunk => chunk.entryId).filter(isAliasFixture), [targetEntry.entry_id]);
  assert.deepEqual(retrieve(`3022.1${symptom}`, 3).map(chunk => chunk.entryId).filter(isAliasFixture), [adjacentEntry.entry_id]);
  for (const model of ['3022ДЦ.10', '3022ДЦ.1.2', '3022DЦ.1', '3022ДВ.1', '3022DC.10', '3022.10']) {
    const query = `${model}${symptom}`;
    const result = retrieveWithDiagnostics(query, 3);
    assert.equal(result.manualAvailable, false, query);
    assert.equal(result.outcome, 'no_manual', query);
    assert.ok(result.chunks.every(chunk => chunk.entryType === '通识学习' &&
      chunk.diagnosticEvidence === false && !chunk.generalEvidence), query);
    assert.deepEqual(retrieve(query, 3, explicit), [], query);
  }
  const manualReference = `查阅 3022ДЦ.1-0000010 РЭ，${symptom}`;
  assert.deepEqual(resolveScope(manualReference, {}).models, []);
  assert.equal(resolveScope(`3022.1${symptom}`, explicit).identityConflict, true);
  assert.equal(resolveScope(`John Deere 3022ДЦ.1 ${symptom}`, explicit).identityConflict, true);
});

test('numeric tractor models retain unknown suffixes in text and structured scope', async () => {
  const executor = new ToolExecutor(buildContextRegistry());
  const numericContext = { brand: '东方红', model: '1002', machineType: '拖拉机' };
  const title = '履带转向困难';
  const sourceId = 'SRC-YTO-1002-CASE202103050';
  const baseline = retrieve(`东方红 1002 ${title}`, 10);
  assert(baseline.some(chunk => chunk.sourceId === sourceId && chunk.applicability === 'matched'));
  assert.deepEqual(resolveScope(`东方红1002${title}`, {}).models, ['1002']);

  for (const [model, canonical] of [
    ['1002(G4)', '1002g4'], ['1002（G4）', '1002g4'], ['1002 G4', '1002g4'],
    ['1002（G4A）', '1002g4a'], ['1002 G4A', '1002g4a'], ['1002（G4）A', '1002g4a'],
    ['1002-M', '1002m'], ['1002X', '1002x'], ['1002A', '1002a'],
  ]) {
    const query = `东方红 ${model} ${title}`;
    assert.deepEqual(resolveScope(query, {}).models, [canonical], query);
    assert.deepEqual(resolveScope(title, { ...numericContext, model }).models, [canonical], model);
    assert.equal(resolveScope(query, numericContext).identityConflict, true, query);
    assert.ok(!retrieve(query, 10).some(chunk => chunk.sourceId === sourceId), query);
    assert.ok(!retrieve(title, 10, { ...numericContext, model }).some(chunk => chunk.sourceId === sourceId), model);
    const answer = await executor.execute('search_knowledge', { query, limit: 3 });
    assert.equal(answer.ok, true);
    assert.ok(JSON.parse(answer.content).chunks.every((chunk: KnowledgeChunk) => chunk.sourceId !== sourceId), query);
  }

  assert.deepEqual(resolveScope(`东方红1002国四${title}`, {}).emissions, ['国四']);
  assert.ok(!retrieve(`东方红1002国四${title}`, 10).some(chunk => chunk.sourceId === sourceId));
  assert.deepEqual(resolveScope('履带转向困难，转速 1002 r/min，报码：1002.17', {}).models, []);
  assert.deepEqual(resolveScope('履带转向困难，报码 1002', {}).models, []);
  assert.deepEqual(resolveScope('东方红 1002 履带转向困难，故障码 6065.17', {}).models, ['1002']);
  assert.deepEqual(requestedFaultCodes('故障码 ECU 1002.17，转速 1002 r/min', []),
    [{ number: '1002.17', controller: 'ECU', explicit: true }]);
});

test('Benye numeric model suffixes and brands stay distinct while measurements stay unscoped', () => {
  const models = ['504(G4)', '704(G4)', '804(G4)', '904(G4)'];
  const chunk: KnowledgeChunk = { source: 'fixture.md', heading: '转向困难', text: '合成接口测试',
    brand: '奔野', models, requiresExactModel: true, emissionStage: '国四' };
  const canonicalChunks = loadKnowledgeSnapshot().chunks;
  configureIndexedModels([...canonicalChunks, chunk]);
  try {
    for (const model of models) {
      const exact = resolveScope(`奔野${model}转向困难`, {});
      assert.equal(exact.brand, '奔野');
      assert.equal(archiveApplicability(chunk, exact), 'matched');
      const base = model.slice(0, 3);
      for (const suffix of ['(G4A)', '（G4A）', ' G4B', '-A(G4)', '-3(G4)', ' 国四']) {
        const question = `奔野${base}${suffix} 转向困难`;
        const unknown = resolveScope(question, {});
        assert.equal(unknown.brand, '奔野', question);
        assert.ok(unknown.models.some(identity => identity.startsWith(base)), question);
        assert.equal(archiveApplicability(chunk, unknown), undefined, question);
        assert.equal(resolveScope(question, { brand: '奔野', model }).identityConflict, true, question);
      }
      const crossBrand = resolveScope(`东风${model}转向困难`, { brand: '奔野', model });
      assert.equal(crossBrand.identityConflict, true);
      assert.equal(archiveApplicability(chunk, crossBrand), undefined);
    }
    assert.equal(archiveApplicability(chunk, resolveScope('Benye704(G4) 转向困难', {})), 'matched');
    for (const question of ['型号为704(G4)，已工作704小时', '奔野704(G4) 第704号线开路']) {
      assert.deepEqual(resolveScope(question, {}).models, ['704g4']);
      assert.match(queryWithoutIdentity(question), /704(?:小时|号线)/);
    }
    for (const question of ['发动机转速504 r/min', '转向压力904kPa', '总工时704h', '零件号804G4A',
      '油面高度504毫米', '第704号针脚开路', '每工作800h（小时）技术保养（1）完成400h技术保养']) {
      assert.deepEqual(resolveScope(question, {}).models, [], question);
    }
  } finally {
    configureIndexedModels(canonicalChunks);
  }
});

test('numeric measurements and service identifiers retain their meaning outside tractor model scope', () => {
  for (const query of [
    '发动机转速1002转/分钟，工作1002小时后转向困难',
    '发动机转速1002转每分钟',
    '泵在每分钟1002转时如何检查',
    '主轴1002 转 · 分⁻¹时有异响',
    '维护工时1002运行小时',
    '额定1002千瓦时如何读数',
    '间距1002毫米，重1002公斤',
    '参考扭矩1002牛·米，轴向力1002公斤力',
    '检查电流1002毫安、电压1002伏特和压力1002千帕',
    '累计工作1002h、油箱容量1002升',
    '第1002号线和第1002号针脚开路',
    '零件号1002，拖拉机整机号1002G4A',
  ]) {
    assert.deepEqual(resolveScope(query, {}).models, [], query);
    assert.equal(queryWithoutIdentity(query), query);
  }
  for (const query of ['东方红1002后桥漏油', '东方红1002升降故障', '东方红1002转向困难', '机型为1002']) {
    assert.deepEqual(resolveScope(query, {}).models, ['1002'], query);
  }
  const mixed = '型号为1002，已工作1002小时且第1002号线开路';
  assert.deepEqual(resolveScope(mixed, {}).models, ['1002']);
  assert.deepEqual(queryWithoutIdentity(mixed).match(/1002/g), ['1002', '1002']);
  assert.equal(resolveScope('工作1002小时后转向困难', { brand: '东方红', model: '1002' }).identityConflict, false);
});

test('component and general candidates never become direct repair evidence through a high score', () => {
  const reviewed: KnowledgeChunk = {
    source: 'fixture.md', heading: 'TEST-TIER-001｜起动困难', text: '合成接口测试，不是维修资料。',
    entryId: 'TEST-TIER-001', sourceId: 'SOURCE-TIER-001',
    indexedReference: { entryId: 'TEST-TIER-001', sourceId: 'SOURCE-TIER-001' },
    brand: '东方红', model: 'LF904S', entryType: '维护/故障知识', applicability: 'matched',
    locator: '合成PDF第1页', version: '合成版', scopeBoundary: '仅用于合成LF904S测试', status: '已核验',
    relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false },
    diagnosticMetadata: { coverage: { symptom: true, causes: true, checks: true, repair: true }, riskLevel: 'low' },
  };
  for (const tier of ['component', 'general'] as const) {
    const result = DiagnosisRouter.decide({
      query: '起动困难怎么办', currentQuery: '起动困难怎么办',
      scope: { brand: '东方红', model: 'LF904S' }, clarificationNeeded: false, llmConfigured: true,
      retrieved: [{ ...reviewed, retrieval: { tier, basis: ['合成层级限制'], referenceOnly: true } }],
    });
    assert.equal(result.candidates?.[0].directEligible, false, tier);
    assert.notEqual(result.reason, 'direct_reference', tier);
    assert.notEqual(result.evidenceLevel, 'direct_reference', tier);
  }
});

test('retrieval cache deeply clones tier explanations and reload invalidates the same generation', () => {
  clearRetrievalCache();
  const first = retrieve('东方红 LF1504 水温过高', 12, lf);
  const expected = structuredClone(first);
  assert.ok(first.some(chunk => chunk.retrieval?.basis.length));
  first.find(chunk => chunk.retrieval)!.retrieval!.basis.push('must not enter cache');
  assert.deepEqual(retrieve('东方红 LF1504 水温过高', 12, lf), expected);
  const generation = retrievalStats().generation;
  reloadKnowledgeSnapshot();
  assert.deepEqual(retrieve('东方红 LF1504 水温过高', 12, lf), expected);
  assert.equal(retrievalStats().generation, generation + 1);
});

test('failed highest-ranked references are removed before top-k selection', t => {
  const query = '东方红 LF1504 起动机不转';
  const originalFirst = retrieve(query, 1, lf)[0];
  assert.ok(originalFirst?.entryId && originalFirst.sourceId === lfSource);
  const entriesPath = path.resolve('知识库/整理后的知识库/农用拖拉机知识库/entries.jsonl');
  const read = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = read(...args);
    if (String(args[0]) !== entriesPath) return data;
    return String(data).split(/\r?\n/).map(line => {
      if (!line.trim()) return line;
      const entry = JSON.parse(line) as { entry_id: string; status: string };
      return entry.entry_id === originalFirst.entryId
        ? JSON.stringify({ ...entry, status: '核验失败；已核验' }) : line;
    }).join('\n');
  });
  t.after(() => { mock.mock.restore(); reloadKnowledgeSnapshot(); });
  reloadKnowledgeSnapshot();
  assert.equal(referenceVerification(loadKnowledgeSnapshot().chunks.find(chunk => chunk.entryId === originalFirst.entryId)!.status), 'failed');
  const found = retrieve(query, 1, lf);
  assert.equal(found.length, 1, 'an admissible candidate should fill the vacated slot');
  assert.notEqual(found[0].entryId, originalFirst.entryId);
  assert.ok(found.every(chunk => referenceVerification(chunk.status) !== 'failed'));
});
