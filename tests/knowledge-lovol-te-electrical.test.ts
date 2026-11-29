import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagramReference } from '../server/diagnosis/reply';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('Lovol TE electrical references identify the checked table and stay within its model list', () => {
  loadKnowledgeBase();
  const sourceId = 'SRC-LOVOL-TE-SM-03-4-2015-EN';
  const prefix = 'KB-LOVOL-TE-SM034-EL-';
  const questions = [
    ['英文手册交流发电机完全不发电，有哪些原因？', 'CHARGE-NO-OUTPUT', '整流二极管', '表3-11第1项'],
    ['手册里水温表持续指低温或高温的原因有何区别？', 'TEMP-GAUGE', '短路', '表3-13第1、2项'],
    ['手册里机油压力表指示异常有哪些原因？', 'OIL-GAUGE', '传感器', '表3-13第3项'],
  ];
  for (const [question, id, term, locator] of questions) {
    for (const model of ['TE254', 'TE304', 'TE354']) {
      const rows = retrieve(question, 15, { brand: '雷沃', model, machineType: '拖拉机' });
      const sourceRows = rows.filter(row => row.entryId?.startsWith(prefix));
      const figure = diagramReference(question, sourceRows);
      assert.equal(figure?.chunk.entryId, prefix + id);
      assert.equal(figure.chunk.sourceId, sourceId);
      assert.ok(figure.chunk.locator?.includes(locator));
      assert.ok(figure.text.includes(term));
      assert.equal(figure.chunk.emissionStageUnknown, true);
    }
    const wrongSeries = retrieve(question, 15, { brand: '雷沃', model: 'TA854', machineType: '拖拉机' });
    assert.ok(wrongSeries.every(row => !row.entryId?.startsWith(prefix)));
  }
});
