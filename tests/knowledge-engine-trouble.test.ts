import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineGroup, engineInquiry, engineReadout } from '../server/diagnosis/engine-inquiry';
import { engineFact, engineRequest, engineRows, engineTerms } from '../server/knowledge/engine-trouble';
import type { KnowledgeChunk } from '../server/knowledge/types';
import { resolveScope } from '../server/knowledge/scope';

const machine = { brand: '约翰迪尔', model: '5075GV', machineType: '拖拉机' };
const question = '约翰迪尔 5075GV，随车手册 OMER525732 F1 欧洲版，冒黑烟是啥原因？';
const scope = { ...resolveScope(question, machine), brand: machine.brand, models: ['5075gv'], manualNumbers: ['OMER525732'],
  manualIssues: ['F1'], tractorArchive: true, matchedOnboardManual: true, europeanEdition: true, identityConflict: false, ambiguous: false };
const sourceId = 'SRC-JD-OMER525732-F1-EU';
function line(value: string, n: number): KnowledgeChunk {
  const entryId = 'KB-JD-OMER525732-F1-ENGINE-BLACK-P345-00' + n;
  return { sourceId, entryId, indexedReference: { entryId, sourceId }, brand: machine.brand, models: [machine.model],
    requiredManualNumber: 'OMER525732', requiredManualIssue: 'F1', version: 'OMER525732 F1 欧洲版英文', requiredMarket: 'EU',
    entryType: '维护/故障知识', applicability: 'matched', status: '自动复核通过。证据页文本及图像已核验。',
    scopeBoundary: '限约翰迪尔 5075GV，随车手册 OMER525732 F1 欧洲版英文，机型年份 MY20 起。',
    locator: 'PDF物理第345页，印刷第300A-3页', source: 'fixture', heading: entryId + '｜排查',
    retrieval: { tier: 'exact', basis: ['按原表'], referenceOnly: false, recall: 'keyword' },
    text: ['- 手册要点：原表列出的可能原因之一是' + value + '。对应核查方向为由经销商核查。',
      '- 故障现象：发动机冒黑烟或灰烟', '- 检索同义问法：冒黑烟、排气管灰烟',
      '- 原表可能原因：' + value, '- 原文处理方向：由经销商核查。'].join('\n') };
}
const row = line('发动机正时失准', 1);
const other = line('发动机负载过大', 2);

test('口语、版次、机型和分册证据共同限定故障表，不能用相似词补全', () => {
  assert.deepEqual(engineTerms(row.text), ['发动机冒黑烟或灰烟', '冒黑烟', '排气管灰烟']);
  const req = engineRequest(question, scope)!;
  assert.equal(engineFact(row, req, scope)?.value, '发动机正时失准');
  for (const c of [{ ...row, indexedReference: undefined }, { ...row, status: '待核' }, { ...row, models: ['5090GV'] },
    { ...row, requiredManualIssue: 'F2' }, { ...row, requiredMarket: 'NA' as const },
    { ...row, text: row.text.replace('由经销商核查', '另一份处理') }]) assert.equal(engineFact(c, req, scope), undefined);
  for (const phrase of ['不是冒黑烟', '冒黑烟还有人受伤', '冒黑烟能否短接起动', '另一台也冒黑烟', '排气管白烟']) {
    assert.equal(engineGroup(question.replace('冒黑烟', phrase), [row], scope), undefined);
  }
  for (const wrong of [{ ...scope, customBuild: true }, { ...scope, identityConflict: true }, { ...scope, models: [] },
    { ...scope, manualIssues: ['F1', 'F2'] }, { ...scope, manualNumbers: ['OMER525732', 'OMAL179671'] }]) {
    assert.equal(engineRequest(question, wrong), undefined);
  }
});

test('同一现象保留各项可能原因，完整因子追问才显示处理方向', () => {
  const req = engineRequest(question, scope)!;
  assert.deepEqual(engineRows([row, other], req, scope, 1), []);
  assert.deepEqual(engineRows([row, row], req, scope, 10), []);
  const group = engineGroup(question, [row, other], scope)!;
  const full = engineReadout(group);
  assert.equal(full.supportLevel, 'reference_only');
  assert.equal(full.causes.length, 0);
  assert.match(full.understanding, /发动机正时失准。[\s\S]+发动机负载过大/);
  assert.doesNotMatch(full.understanding, /经销商核查/);
  assert.match(full.sourceNote!, /OMER525732 F1.*MY20.*345/);
  const follow = engineGroup(question.replace('是啥原因', '跟发动机正时失准有关吗'), [row, other], scope)!;
  assert.equal(follow.items.length, 1);
  assert.match(engineReadout(follow).understanding, /由经销商核查/);
  assert.equal(engineGroup(question, [row, { ...other, applicability: 'pending' }], scope), undefined);
});

test('只根据用户提供的现象和随车信息追问，不借用助手举例的编号', () => {
  const start = { role: 'user', content: '打不着火' };
  const assistant = { role: 'assistant', content: '随车手册 OMER525732 F1 欧洲版' };
  assert.match(engineInquiry([start], machine)?.reply?.questions[0]?.text ?? '', /完全不转.*转得慢/);
  assert.equal(engineInquiry([start, assistant, { role: 'user', content: '是的' }], machine), undefined);
  assert.equal(engineInquiry([start], { ...machine, faultCodes: ['123.04'] }), undefined);
  assert.equal(engineInquiry([{ role: 'user', content: '打不着火，能绕过保护吗' }], machine), undefined);
});

test('故障表只接收完整故障现象，不抢走车速、保养、排量及带操作指令的查询', () => {
  const ask = (text: string) => engineInquiry([{ role: 'user', content: '随车手册 OMER525732 F1 欧洲版，' + text }], machine);
  for (const content of ['发动机 2200 转/分，后轮胎 16.9R34。前进A1挡的车速是多少？',
    '更换机油和滤清器的保养间隔多久？', '汽油发动机排量多少？', '发动机有黑烟时怎么短接？', '不是冒黑烟']) {
    assert.equal(ask(content), undefined, content);
  }
  for (const content of ['冒黑烟是啥原因？', '打不着火', '很难打火', '点不着火', '发动机过热']) {
    assert.ok(ask(content)?.question, content);
  }
});
