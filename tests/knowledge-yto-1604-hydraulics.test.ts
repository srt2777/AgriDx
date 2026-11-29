import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagramReference } from '../server/diagnosis/reply';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('YTO hydraulic diagram citations follow the model printed on each source page', () => {
  loadKnowledgeBase();
  const get = (question: string, model: string) => retrieve(question, 15, {
    brand: '东方红', model, machineType: '拖拉机',
  });
  const questions = [
    ['提升分配器中位，悬挂机具逐渐下沉，图上闭锁油路怎么核对？', 'NEUTRAL-HOLD', '下降口 M'],
    ['提升分配器在提升位但农具不升，回油和进缸路径怎么核对？', 'RAISE-BYPASS', '回油阀'],
    ['提升分配器在下降位但不能下降，图上下降油路怎么核对？', 'LOWER-PATH', '下降速度控制阀'],
  ];
  for (const [question, suffix, expected] of questions) {
    const id = `KB-YTO-HYD2015-${suffix}`;
    const figure = diagramReference(question, get(question, '1604'));
    assert.equal(figure?.chunk.entryId, id);
    assert.ok(figure.text.includes(expected));
    assert.ok(!get(question, '1804').some(chunk => chunk.entryId === id));
  }
  const pumpQuestion = '原厂的提升泵和低压控制泵分别是什么型号？';
  for (const model of ['1604', '1804']) {
    const figure = diagramReference(pumpQuestion, get(pumpQuestion, model));
    assert.equal(figure?.chunk.entryId, 'KB-YTO-HYD2015-PUMP-IDENTITY');
    assert.match(figure.text, /CBT-F430-AFXR.*CBT-F410-AFXL/);
  }
});
