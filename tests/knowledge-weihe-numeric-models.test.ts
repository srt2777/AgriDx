import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';

const prefix = 'KB-WEIHE-804RU-';
const root = '知识库/整理后的知识库/农用拖拉机知识库';
const entries = fs.readFileSync(root + '/entries.jsonl', 'utf8').trim().split('\n')
  .map(line => JSON.parse(line) as { entry_id: string; title: string; models?: string[] })
  .filter(entry => entry.entry_id.startsWith(prefix));

loadKnowledgeBase();

test('潍河三款车型按品牌和完整型号逐项检索俄文手册选页', () => {
  assert.equal(entries.length, 15);
  for (const item of entries) {
    for (const model of ['804', '904', '1004']) {
      const found = retrieve('潍河' + model + ' ' + item.title, 30, {});
      assert.ok(found.some(chunk => chunk.entryId === item.entry_id && chunk.sourceUrl?.includes('804_9041004.pdf') &&
        chunk.locator?.includes('印刷第') && chunk.applicability === 'matched'), item.entry_id + '/' + model);
    }
  }
  assert.deepEqual(resolveScope('Weihe 904 传动系油位如何测定', {}).models, ['904']);
  assert.deepEqual(resolveScope('约翰迪尔904 风扇皮带', {}).models, ['904']);
});

test('纯数字型号须区分品牌、后缀、排放和驾乘配置', () => {
  for (const identity of ['型号904', '型号804', '型号1004', '约翰迪尔904', '东方红1004', '潍河804(G4)',
    '潍河WH804', '潍河704', '潍河904国四', '潍河904 mm']) {
    const hits = retrieve(identity + ' 风扇皮带的张力如何检查和调整', 50, {});
    assert.ok(!hits.some(chunk => chunk.entryId?.startsWith(prefix)), identity);
  }
  for (const identity of ['潍河804没有驾驶室', '潍河804防翻架']) {
    const hits = retrieve(identity + ' 驾驶室空气滤芯的检查、清洁与更换周期', 50, {});
    assert.ok(!hits.some(chunk => chunk.entryId === prefix + '012'), identity);
  }
  const unbranded = retrieve('型号904 风扇皮带的张力如何检查和调整', 50, {});
  assert.ok(!unbranded.some(chunk => chunk.sourceId === 'SRC-JD-904105412041354-OMSJ16422-L4-CN'));
  const hits = retrieve('潍河804两驱前桥主销润滑', 50, {});
  assert.ok(!hits.some(chunk => chunk.entryId === prefix + '005'));
});
