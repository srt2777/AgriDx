import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { createDiagnosticService } from '../server/diagnosis/service';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';
import { indexTrialReports, readTrialReportNumbers } from '../server/knowledge/trial-reports';
import type { ArchiveSource } from '../server/knowledge/archive';

const primary = 'SRC-TRIAL-YTO-SK604-LT19GK0071';
const entryId = 'KB-TRIAL-YTO-SK604-LT19GK0071-S1R2';
const device = { machineType: '拖拉机', brand: '东方红', model: 'SK604' };
const diagnose = createDiagnosticService({ hasAnyConfigured: () => true, chat: async () => {
  assert.fail('A lookup of a reviewed trial record should stay local');
} }, { config: { logDecisions: false } });

before(() => loadKnowledgeBase());

test('a registered trial and an appraisal that adopts it identify the same original row', async () => {
  for (const report of ['LT19GK0071', 'GT201941086', 'ＧＴ２０１９４１０８６', 'GT201941086 和 LT19GK0071']) {
    const question = '东方红 SK604 的 ' + report + ' 中，①号样机的提升器发生了什么？';
    const scope = resolveScope(question, device);
    assert.deepEqual(scope.models, ['sk604']);
    assert.deepEqual(scope.trial?.sourceIds, [primary]);
    assert.deepEqual(scope.trial?.sampleNumbers, [1]);
    assert.equal(scope.identityConflict, false);
    const answer = await diagnose({ ...device, diagnosisMode: 'auto', history: [{ role: 'user', content: question }] });
    assert.equal(answer.coordination?.route, 'local');
    assert.equal(answer.diagnosisTrace?.aiAttempts, 0);
    assert.deepEqual(answer.knowledgeSources.map(row => row.entryId), [entryId]);
    assert.equal(answer.knowledgeSources[0].sourceId, primary);
    assert.deepEqual(answer.knowledgeSources[0].pages, { pdf: '9、8、3、10', printed: '7、6、1、8' });
    const facts = answer.diagnosticReply?.understanding ?? '';
    for (const term of ['41909393', '467.7 h', '分配器卡阀', '只写“更换”', '具体换件', '试验后', '9.93 kN', '2.05 s', '16 mm']) {
      assert.ok(facts.includes(term), term);
    }
    assert.equal(answer.diagnosticReply?.supportLevel, 'reference_only');
  }
});

test('a different report, model or sample cannot supply the SK604 trial row', async () => {
  for (const question of [
    '报告编号 2009KSS047，①号样机提升器不提升，原表写了什么？',
    '报告 LT19GK0072，①号样机的提升器发生了什么？',
    'LT19GK0071-A 报告，①号样机的提升器发生了什么？',
    'LT19GK0071A 报告，①号样机的提升器发生了什么？',
    '报告编号 AB202109999，①号样机的提升器发生了什么？',
    'GT201941086 和 2009KSS047 同时作为①号样机提升器故障的来源吗？',
    'LT19GK0071 中的②号样机，提升器怎么处理？',
    'LT19GK0071 中的 2 号样机，提升器怎么处理？',
    'LT19GK0071 的 2 号机，提升器发生了什么？',
    'LT19GK0071 中①号样机的整机号是41909392，提升器发生了什么？',
  ]) {
    const answer = await diagnose({ ...device, diagnosisMode: 'auto', history: [{ role: 'user', content: question }] });
    assert.deepEqual(answer.knowledgeSources, [], question);
    assert.equal(answer.diagnosticReply?.supportLevel, 'none');
    assert.equal(answer.diagnosisTrace?.aiAttempts, 0);
  }
  for (const [model, question] of [
    ['SK604', '②号样机的提升器发生过什么？'], ['SK604', '41909392 的提升器是不是分配器卡阀？'],
    ['SK604', '实车整机编号41909999，提升器不动是什么原因？'], ['SK604', '实机编号41909999，提升器不动是什么原因？'],
    ['SK504-2', '试验样机的提升器发生过什么？'],
    ['LX804', '试验报告 LT19GK0071 的提升器是什么故障？'],
  ]) assert.ok(!retrieve(question, 5, { ...device, model }).some(hit => hit.entryId === entryId), question);
  const field = await diagnose({ ...device, diagnosisMode: 'auto',
    history: [{ role: 'user', content: '我的东方红 SK604 提升器不提升，是不是要直接更换整个分配器？' }] });
  assert.match(field.diagnosticReply?.understanding ?? '', /样机.*无法判定卡阀.*没有直接更换整个分配器的依据/);
});

test('a corroborating report must declare a verified link to the same model primary source', () => {
  const original: ArchiveSource = { source_id: 'SRC-ORIGINAL', brand: '东方红', model: 'SK604', models: ['SK604'],
    version: 'LT19GK0071', document_type: '可靠性试验报告', path: 'trial.md', url: 'test', scope_boundary: '样机' };
  const appraisal: ArchiveSource = { ...original, source_id: 'SRC-APPRAISAL', version: 'GT201941086',
    document_type: '推广鉴定报告', cites_trial_source_id: original.source_id, verified_pdf_pages: { 12: '第六节采信 LT19GK0071。' } };
  const registry = indexTrialReports([original, appraisal]);
  assert.deepEqual(readTrialReportNumbers('GT201941086 和 LT19GK0071', registry).allowed, [original.source_id]);
  assert.deepEqual(readTrialReportNumbers('报告号 LT19GK0071-A', registry).allowed, []);
  assert.equal(readTrialReportNumbers('图中 GT1204-1 拖拉机', registry).allowed, undefined);
  assert.throws(() => indexTrialReports([original, { ...appraisal, models: ['SK504-2'] }]), /采信/);
  assert.throws(() => indexTrialReports([original, { ...appraisal, verified_pdf_pages: {} }]), /采信/);
  assert.throws(() => indexTrialReports([original, { ...appraisal, cites_trial_source_id: 'SRC-OTHER' }]), /采信/);
});

test('cross-model appraisal scope and a signed correction preserve the identity of the trial', () => {
  const original: ArchiveSource = { source_id: 'SRC-ORIGINAL', brand: '雷沃', model: 'M1404-X', models: ['M1404-X'],
    version: 'NJJC20180802-BK', document_type: '可靠性试验报告', path: 'trial.md', url: 'test', scope_boundary: '样机',
    trial_samples: { '1': '63321TX51J3105162' }, superseded_trial_numbers: ['NJJC201800802-BK'],
    verified_pdf_pages: { 1: '盖章更正，NJJC201800802-BK 改为 NJJC20180802-BK。' } };
  const appraisal: ArchiveSource = { source_id: 'SRC-APPRAISAL', brand: '雷沃', model: 'M1404-5X', models: ['M1404-5X'],
    version: 'GT202037225', document_type: '推广鉴定报告', path: 'appraisal.md', url: 'test', scope_boundary: '评价',
    cites_trial_source_id: original.source_id, cited_trial_model: 'M1404-X',
    verified_pdf_pages: { 9: '第六节采信 M1404-X 样机的 NJJC20180802-BK。' } };
  const registry = indexTrialReports([original, appraisal]);
  assert.deepEqual(readTrialReportNumbers('GT202037225 和 NJJC201800802-BK', registry).allowed, [original.source_id]);
  assert.throws(() => indexTrialReports([original, { ...appraisal, cited_trial_model: 'M1404-X1' }]), /采信/);
  assert.throws(() => indexTrialReports([original, { ...appraisal, verified_pdf_pages: { 9: '采信 M1404-X1 的 NJJC20180802-BK。' } }]), /采信/);
  assert.throws(() => indexTrialReports([{ ...original, verified_pdf_pages: { 1: '仅列 NJJC20180802-BK。' } }]), /误印/);
});

test('the fault row matches the documented machine, hour and event without transferring the trial to the appraised model', () => {
  const wanted = 'KB-TRIAL-WD-WG2604-202001032-S1R3';
  const machine = { machineType: '拖拉机', brand: '沃得', model: 'WG2604' };
  const hits = (query: string, model = 'WG2604') => retrieve(query, 5, { ...machine, model }).map(x => x.entryId);
  assert.deepEqual(hits('JS2020TJ01046 的 1 号样机在 430.5 小时提升抖动，原因是什么？'), [wanted]);
  assert.deepEqual(hits('202001032 的 2 号样机提升抖动，原因是什么？'), []);
  assert.deepEqual(hits('202001032 的 1 号样机在 110.5 小时提升抖动，原因是什么？'), []);
  assert.deepEqual(hits('JS2020TJ01046 的 1 号样机在 430.5 小时提升抖动，原因是什么？', 'WG2404'), []);
  assert.deepEqual(hits('报告号 202001033 的 1 号样机在 430.5 小时提升抖动，原因是什么？'), []);
  for (const number of ['报告编号 20200103', '试验号 2020010319', '202001033 的', '2020010320 报告的']) {
    assert.deepEqual(hits(number + ' 1号样机在 430.5 小时提升抖动，发生了什么？'), []);
  }
  assert.equal(resolveScope('我查零件号 123456789，机罩怎么关？', machine).trial, undefined);
});
