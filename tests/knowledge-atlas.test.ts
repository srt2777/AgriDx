import assert from 'node:assert/strict';
import test from 'node:test';
import { shareComponentData } from '../src/features/knowledge/decode-view';
import { cloudSpace, prepareCloudSpace, rankedGroups } from '../src/pages/KnowledgePage/cloud-space';
import { pointIdAt, type PointColumns } from '../src/features/knowledge/point-index';
import type { CatalogBrand, CatalogComponent } from '../shared/knowledge-catalog';

const group = (label: string, n: number, collection: PointColumns['collection'] = 'archive'): PointColumns => ({
  collection, label, uppercaseIds: false,
  ids: Array.from({ length: n }, (_, i) => label + i),
  titles: Array.from({ length: n }, () => '同名但不同证据'),
});

test('后台分段排列与同步布局逐坐标一致，切换筛选后不会复用另一组的结果', async () => {
  const a = group('轮胎', 21_511);
  const b = group('液压', 7_001, 'learning');
  const groups = [a, b];
  const signal = new AbortController().signal;
  const ready = await prepareCloudSpace(groups, signal);
  assert.deepEqual(ready, cloudSpace(groups));
  assert.equal(ready.phases.length, ready.count * 2);
  for (let i = 0; i < ready.count; i++) {
    const [x, y, z] = ready.position.subarray(i * 3, i * 3 + 3);
    const wave = 2 * Math.atan2(y, x) - 7.1 * Math.sqrt(Math.hypot(x, y, z)) + z * 2;
    const spark = x * 87 + y * 151 + z * 59;
    assert.equal(ready.phases[i * 2], Math.round(wave * (128 / Math.PI)) & 255);
    assert.equal(ready.phases[i * 2 + 1], Math.round(spark * (128 / Math.PI)) & 255);
  }
  assert.equal(await prepareCloudSpace(groups, signal), ready);
  assert.deepEqual(await prepareCloudSpace([b], signal), cloudSpace([b], true));
  const stopped = AbortSignal.abort();
  await assert.rejects(prepareCloudSpace(groups, stopped), { name: 'AbortError' });
  await assert.rejects(prepareCloudSpace([a], stopped), { name: 'AbortError' });
});

test('按组聚焦保留同名条目的全部编号，分组顺序与点选编号一致', () => {
  const entries = [group('C', 10), group('B', 10), group('D', 30), group('A', 10, 'learning')];
  const groups = rankedGroups(entries);
  assert.deepEqual(groups.map(g => g.label), ['D', 'A', 'B', 'C']);
  assert.deepEqual(entries.map(g => g.label), ['C', 'B', 'D', 'A']);
  const all = cloudSpace(groups);
  assert.equal(all.count, 60);
  assert.equal(pointIdAt(groups, 30), 'A0');
  assert.equal(pointIdAt(groups, 40), 'B0');
  assert.equal(pointIdAt(groups, 59), 'C9');
  assert.ok(!all.anchors.has(groups[1]));
  const isolated = cloudSpace([groups[1]], true);
  assert.equal(isolated.count, 10);
  assert.ok(isolated.anchors.has(groups[1]));
  assert.equal(pointIdAt([groups[1]], 9), 'A9');
});

test('隐藏通识层不会平移品牌，五个标记对应最大的五个真实分组', () => {
  const archive = Array.from({ length: 14 }, (_, i) => group('品牌' + i, 10 + i));
  const all = cloudSpace([...archive, group('通识', 31, 'learning')]);
  const subset = cloudSpace(archive);
  assert.equal(subset.anchors.size, 5);
  assert.ok(subset.anchors.has(archive.at(-1)!));
  assert.ok(!subset.anchors.has(archive[0]));
  assert.deepEqual(all.position.slice(0, subset.position.length), subset.position);
  assert.ok(subset.position.every(Number.isFinite));
});

test('只在同一快照内复用内容完全相同的组件，零件与来源计数有区别时须分离', () => {
  const counts = { entryCount: 10, sourceCount: 3, faultCount: 2,
    roleCoverage: { symptom: 0, cause: 0, check: 0, action: 0, retest: 0, tagged: 0, untagged: 10 } };
  const component: CatalogComponent = { id: 'x', name: 'X', ...counts, unresolvedPartCount: 0,
    parts: [{ id: 'p', name: 'P', ...counts }] };
  const brands: CatalogBrand[] = [{ id: 'test', name: 'Test', ...counts, models: ['A', 'B', 'C', 'D'].map(id => ({
    id, name: id, scope: 'exact', machineType: '拖拉机', ...counts, components: [structuredClone(component)],
  })) }];
  const models = brands[0].models;
  models[2].components[0].parts[0].sourceCount++;
  models[3].components[0].entryTypes = ['维修'];
  const original = structuredClone(brands);
  shareComponentData(brands);
  assert.deepEqual(brands, original);
  assert.notEqual(models[0].components, models[1].components);
  assert.equal(models[0].components[0], models[1].components[0]);
  assert.notEqual(models[0].components[0], models[2].components[0]);
  assert.notEqual(models[0].components[0], models[3].components[0]);
  shareComponentData(original);
  assert.notEqual(models[0].components[0], original[0].models[0].components[0]);
});
