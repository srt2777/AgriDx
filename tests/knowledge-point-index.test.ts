import assert from 'node:assert/strict';
import test from 'node:test';
import { findPoints, pointPage, scanPoints, indexPoints, pointIdAt, pointIndexOf, resolvePoint } from '../src/features/knowledge/point-index';
import type { KnowledgePoints } from '../shared/knowledge-points';

const points: KnowledgePoints = {
  kbVersion: '2026.12.1', snapshotSha256: 'e'.repeat(64),
  groups: [
    { collection: 'archive', label: '约翰迪尔', entries: [
      ['KB-001', '发动机 ７２１０Ｒ'], ['KB-102', '参看 KB－001'], ['KB-300', '手册 kb﹣001'],
      ['KB-103', '手册 kb-001'], ['KB-105', '温度 ０℃'], ['KB-106', 'Ⅰ、Ⅱ 两档'],
    ] },
    { collection: 'learning', label: '通识', entries: [['Mixed-Id', '英文 Starter'], ['ＫＢ－００１', '发动机']] },
    { collection: 'archive', label: '没有记录', entries: [] },
  ],
};

test('每个点的搜索结果和拾取编号与原始索引一一对应，过滤后重新编号', () => {
  const index = indexPoints(points);
  for (const collection of ['all', 'archive', 'learning']) {
    const groups = index.groups.filter(group => collection === 'all' || group.collection === collection);
    const expected = points.groups.filter(group => collection === 'all' || group.collection === collection)
      .flatMap(group => group.entries.map(([id, title]) => ({ id, title, label: group.label })));
    expected.forEach(({ id }, i) => {
      assert.equal(pointIndexOf(groups, id), i);
      assert.deepEqual(resolvePoint(groups, id), {
        ...expected[i], index: i, collection: groups.find(g => g.ids.includes(id))?.collection,
      });
      assert.equal(pointIdAt(groups, i), id);
    });
    assert.equal(pointIndexOf(groups, 'missing'), -1);
    assert.equal(pointIdAt(groups, expected.length), undefined);
    const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
    for (const query of ['Kb-001', 'kb－001', 'kB-', 'ＫＢ', 'K', 'kb﹣', '0001', 'ＥN', '约翰迪尔', '发动机',
      ' 7210r ', '0°C', 'Ⅱ', 'mixed-id', 'start', '手册', '通识', 'KB-10', '−', 'İ', 'ß', '  ']) {
      const needle = normalize(query.trim());
      const matches = expected.filter(row => needle && Object.values(row).some(text => normalize(text).includes(needle)));
      for (let page = 0; page <= Math.ceil(matches.length / 2); page++) {
        assert.deepEqual(findPoints(groups, query, page, 2), {
          total: matches.length, rows: matches.slice(2 * page, 2 * page + 2),
        }, collection + ' ' + query);
      }
    }
  }
});

test('分片扫描保留位边界、整组匹配和跨组顺序，翻页不再扫描标题', () => {
  let reads = 0;
  const groups = ['东方红', '久保田', '约翰迪尔'].map((label, index) => {
    const ids = Array.from({ length: 1300 }, (_, i) => 'ROW-' + index + '-' + i);
    const titles = new Proxy(ids.map((id, i) =>
      [0, 30, 31, 32, 33, 63, 511, 512, 513, 1023, 1024, 1299].includes(i) ? '久保田 ' + id : id), {
      get(target, prop, receiver) { if (typeof prop === 'string' && /^\d+$/.test(prop)) reads++; return Reflect.get(target, prop, receiver); },
    });
    return { label, ids, titles, uppercaseIds: true, collection: 'archive' as const };
  });
  const expected = groups.flatMap(g => g.ids.filter((_, i) => g.label === '久保田' || g.titles[i].includes('久保田')));
  reads = 0;
  const cursor = scanPoints(groups, '久保田');
  let step = cursor.next();
  assert.equal(step.done, false);
  assert.ok(reads <= 512);
  while (!step.done) step = cursor.next();
  assert.equal(step.value.total, expected.length);
  reads = 0;
  for (const limit of [1, 9, 31, 512]) {
    for (let page = 0; page <= Math.ceil(expected.length / limit); page++) {
      const { rows, total } = pointPage(groups, step.value, page, limit);
      assert.equal(total, expected.length);
      assert.deepEqual(rows.map(row => row.id), expected.slice(page * limit, (page + 1) * limit));
    }
  }
  assert.equal(reads, expected.length * 4);
});

test('标题筛选逐项等于原文检索，允许任意长度，兼容跨前缀查询和补充平面', () => {
  const samples = ['前轮距 １５００ mm', '同一行🚜举升', '同一行🚛制动', '𠀀滑移', 'ＡＢＣ－４５', 'fiﬂ', 'Ⅰ档，Ⅱ档',
    '左右制动／脚踏板', '启动电机 ８.８ kW', '发动机 E\u0301tude', 'Ａ', 'İ', '温度 0℃', '英文 Manual 1.2 版本', '𠀀𠀁', '转向灯'];
  const entries: [string, string][] = Array.from({ length: 4231 }, (_, i) =>
    ['ID-' + i, '前检查项 ' + samples[i % samples.length] + ' — ' + i]);
  const groups = indexPoints({ ...points, groups: [{ collection: 'archive', label: '机型甲', entries }] }).groups;
  for (const query of [...samples, '项 左右', '— 4187', 'ID-12', 'ABC-45', '电机 8', 'é', '°C', '𠀁', '行🚛', '前检查项', '轮胎']) {
    const expected = entries.filter(row => row.some(value => value.normalize('NFKC').toLowerCase()
      .includes(query.normalize('NFKC').toLowerCase())));
    const actual = findPoints(groups, query, 0, entries.length);
    assert.equal(actual.total, expected.length, query);
    assert.deepEqual(actual.rows.map(r => [r.id, r.title]), expected, query);
  }
});
