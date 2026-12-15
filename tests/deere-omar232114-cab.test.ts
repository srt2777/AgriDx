import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagramReference } from '../server/diagnosis/reply';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('欧洲 L7 驾驶室口语查询保留机型与页码，混入试车请求时不按查表回答', () => {
  loadKnowledgeBase();
  const header = '欧洲版随车手册 OMAR232114 L7，整机序列号 000001。';
  for (const [question, id, page] of [
    ['方向盘怎么伸缩？', '105-003', '25-15'],
    ['喇叭怎么按？', '106-001', '25-16'],
    ['车载电台常电是哪根线？', '107-007', '25-17'],
    ['附件插座哪个脚搭铁？', '109-006', '25-19'],
    ['驾驶室插座保险丝多少安？', '109-007', '25-19'],
  ] as const) {
    const query = header + question;
    const search = (model: string) => retrieve(query, 5, { brand: '约翰迪尔', model, machineType: '拖拉机' });
    const rows = search('7630');
    const match = diagramReference(query, rows);
    assert.equal(match?.chunk.entryId, 'KB-JD-7630-L7-P' + id, question);
    assert.ok(match?.chunk.locator?.includes('印刷第' + page + '页'));
    assert.equal(diagramReference(header + '试车时' + question, rows), undefined);
    assert.ok(!search('8330').some(row => row.entryId === match?.chunk.entryId));
  }
});
