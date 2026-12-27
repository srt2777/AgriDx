import { assessSuggestedAction } from '../server/diagnosis/answerGuard';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { figureLabelKeys, figureLabelQuery, figureLabelReference } from '../server/knowledge/figure-legend';
import { resolveScope } from '../server/knowledge/scope';
import type { KnowledgeChunk } from '../server/knowledge/types';

const identity = { machineType: '拖拉机', brand: '约翰迪尔', model: '9230' };
const prefix = '约翰迪尔 9230，整机序列号 013000，随车手册 OMAR309179 F9 简体中文出口版，';
const question = prefix + '印刷第 155-3 页图里 K1 是什么？';
const label = (text: string) => figureLabelQuery(text, identity.model);

test('印刷页、PDF 页和图中标号各自精确匹配，K1 不被当成版次或机型', () => {
  assert.equal(label(question), '155-3:s:k1');
  assert.equal(label(prefix + 'PDF 物理第 339 页图中标号 K1 代表什么？'), '339:s:k1');
  assert.equal(label(prefix + '第 339 页图中标号 K1 代表什么？'), undefined);
  assert.equal(label(prefix + '图里 K1 是什么？'), undefined);
  const scope = resolveScope(question, identity);
  assert.deepEqual(scope.manualIssues, ['F9']);
  assert.deepEqual(scope.models, ['9230']);
  assert.equal(scope.machineSerial, '013000');
  assert.equal(resolveScope(question + '版次 K1', identity).manualIssues?.includes('K1'), true);
});

test('名称反查保留带引号的按钮名，螺钉规格不能替换真正声明的机型', () => {
  assert.equal(label(prefix + '图注里““确认”按钮”在哪一页？'), 'n:“确认”按钮');
  assert.equal(label(prefix + '第 40-3 页图中“有头螺钉，M22”是哪个标号？'), '40-3:n:有头螺钉,m22');
  assert.deepEqual(resolveScope(prefix + '图中“M20有头螺钉”在哪一页？', identity).models, ['9230']);
  const other = resolveScope(prefix + '图中“M20有头螺钉”在哪一页？机型 M20', identity);
  assert.ok(other.identityConflict || other.models.length > 1);
});

test('图示仅用于单独查图，维修、冲突和危险描述不落到图注答案', () => {
  for (const extra of ['怎么拆？', '要拧多少牛米？', '启动不了怎么办', '转向失控', '另有图中 A', '还要看 155-4']) {
    assert.equal(label(question + extra), undefined);
    assert.equal(label(extra + question), undefined);
  }
});

test('补充分册须从自身的摘要、页码和标号取得答案，不能继承主册页码', () => {
  const text = '图中 A 指“试验标记”。见《图示》。';
  const locator = 'PDF物理第51页，印刷第25-3页';
  const view = { entryId: 'KB-JD-TEST-L1-LEGEND-P48-A', entryType: '机型资料',
    applicability: 'matched', sourceId: 'S2', locator,
    text: '- 手册要点：' + text + '\n- 依据 S2｜' + locator + '｜A—试验标记' } as KnowledgeChunk;
  assert.equal(figureLabelReference(prefix + 'PDF第51页图中 A 是什么？', view, '9230')?.text, text);
  assert.equal(figureLabelReference(prefix + 'PDF第48页图中 A 是什么？', view, '9230'), undefined);
  assert.deepEqual(figureLabelKeys({ ...view, sourceId: 'S1' }), []);
  assert.deepEqual(figureLabelKeys({ ...view, locator: locator.replace('51', '48') }), []);
  assert.deepEqual(figureLabelKeys({ ...view, text: view.text.replace('A—', 'B—') }), []);
});

test('只允许独立的跨接软管图注，不能把部件名当作跨接操作许可', () => {
  assert.equal(assessSuggestedAction('图中 A 指“跨接软管”。见《液压系统预热》。').restricted, false);
  for (const question of ['跨接软管', '直接跨接继电器', '图中 A 指“跨接软管”并跨接启动', '图中 A 指“跨接软管”。跨接开关。']) {
    assert.equal(assessSuggestedAction(question).restricted, true);
  }
});
