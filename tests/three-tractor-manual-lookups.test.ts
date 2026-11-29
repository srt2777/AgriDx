import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiagnosticService } from '../server/diagnosis/service';
import { parseDiagnosticRequest } from '../server/diagnosis/request';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';

test('原册机型和控制器决定保险丝号，纯资料查询与维修请求分别处理', async () => {
  loadKnowledgeBase();
  const service = createDiagnosticService({ hasAnyConfigured: () => false, chat: async () => { throw Error('local'); } });
  async function ask(brand: string, model: string, query: string) {
    const request = parseDiagnosticRequest({ diagnosisMode: 'knowledge_only', machineType: '拖拉机', brand, model,
      messages: [{ role: 'user', content: [brand, model, query].join(' ') }] });
    return (await service(request)).diagnosticReply!;
  }
  for (const [query, value, page] of [
    ['变速箱控制器脱机，手册列了哪几只保险丝？', '43号', '第26页'],
    ['发动机控制器脱机和哪几号保险丝有关？', '15号', '第27页'],
    ['空调控制器脱机对应哪几号保险丝？', '47号', '第30页'],
    ['彩色显示脱机对应几号保险丝？', '14号', '第30页'],
  ]) {
    const reply = await ask('凯斯', 'Magnum2604', query);
    assert.ok(reply.understanding.includes(value) && reply.sourceNote.includes(page), query + reply.understanding);
  }
  const period = await ask('纽荷兰', 'T1404', '驾驶室外滤和内循环滤芯多久更换？');
  assert.ok(period.understanding.includes('十二个月') && period.sourceNote.includes('第14页'));
  const points = await ask('道依茨法尔', 'FL1804', '国三前驱桥转向节每侧有几个润滑点，手册怎么说？');
  assert.ok(points.understanding.includes('两个润滑点') && points.sourceNote.includes('第188页'));
  for (const [brand, model, prefix, wrongEdition, rightEdition] of [
    ['凯斯', 'Magnum2604', 'KB-CASEIH-MAGNUM-CN-2021-', '半动力换挡', '全动力换挡'],
    ['纽荷兰', 'T1554', 'KB-NH-T6000-CN-2021-', '全动力换档', '半动力换档'],
  ]) {
    const context = {brand, model};
    const question = '驾驶室滤芯保养';
    assert.ok(retrieve(wrongEdition + question, 5, context).every(x => !x.entryId?.startsWith(prefix)));
    assert.ok(retrieve('不是' + wrongEdition + '，是' + rightEdition + question, 5, context).some(x => x.entryId?.startsWith(prefix)));
  }
  const wrong = await ask('凯斯', 'Magnum2804', '发动机控制器脱机和哪几号保险丝有关？');
  assert.ok(!wrong.sourceNote.includes('KB-CASEIH-MAGNUM-CN-2021'));
  const mixed = await ask('凯斯', 'Magnum2604', '变速箱控制器脱机，对应哪几只保险丝，怎么短接？');
  assert.ok(!mixed.understanding.includes('43号'));
  assert.equal(resolveScope('Case IH Magnum2604', {}).brand, '凯斯');
  assert.equal(resolveScope('Deutz-Fahr FL2204', {}).brand, '道依茨法尔');
});

test('原厂规格表限定的前驱桥与明示驱动型式分别匹配', () => {
  loadKnowledgeBase();
  const model = { brand: '道依茨法尔', model: 'FL1804' };
  assert.deepEqual(resolveScope('前驱桥转向节润滑点', model).driveConfigurations, ['4WD']);
  assert.deepEqual(resolveScope('两驱前桥润滑点', model).driveConfigurations, ['2WD']);
  assert.deepEqual(resolveScope('蓄电池观察窗', model).driveConfigurations, []);
  assert.deepEqual(resolveScope('前驱桥转向节润滑点', { ...model, model: 'FL1804A' }).driveConfigurations, []);
});
