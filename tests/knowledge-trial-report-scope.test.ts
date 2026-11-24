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
