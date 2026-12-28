import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CatalogEntry, KnowledgeCatalog } from '../shared/knowledge-catalog';
import { catalogJsonParts } from '../shared/catalog-json';
import { catalogResponse } from '../src/dev-preview/catalog-response';

function fixture(size: number): KnowledgeCatalog {
  const entries = Array.from({ length: size }, (_, i) => ({
    entryId: String(i), title: '手册 · 🛠️', content: '"entries":[]\n带"引号"和反斜杠 \\ \ud800',
    other: undefined, pages: { pdf: String(i + 1), printed: 'C 13' },
  })) as unknown as CatalogEntry[];
  return { totals: {}, brands: [{ name: '品牌', models: [] }], skipped: undefined, selected: {
    brand: '品牌', model: 'M', component: undefined, entries, gaps: ['未查完'], driveConfiguration: '4WD',
  }, snapshotSha256: 'abc' } as unknown as KnowledgeCatalog;
}

test('大目录按需返回完整 JSON，跨分段、转义和汉字均与原生字节序列一致', async () => {
  for (const n of [0, 1, 127, 128, 129, 256, 257, 513, 4510]) {
    const sample = fixture(n);
    const expected = JSON.stringify(sample);
    assert.equal([...catalogJsonParts(sample, JSON.stringify(sample.brands))].join(''), expected);
    const response = catalogResponse(sample);
    assert.equal(response.headers.get('content-type'), 'application/json');
    assert.equal(await response.text(), expected);
  }
});

test('取消一次读取和改写已读字节均不破坏下一次请求或另一代目录', async () => {
  const first = fixture(600);
  first.brands[0].name = '原'.repeat(400_000);
  const reader = catalogResponse(first).body!.getReader();
  const prefix = await reader.read();
  const section = await reader.read();
  assert.ok(prefix.value && section.value);
  assert.ok(section.value.length <= 1024 * 1024);
  section.value.fill(0);
  await reader.cancel();
  assert.equal(await catalogResponse(first).text(), JSON.stringify(first));
  const second = fixture(1);
  assert.equal(await catalogResponse(second).text(), JSON.stringify(second));
});
