import test from 'node:test';
import assert from 'node:assert/strict';
import { headingOverlap } from '../server/knowledge/heading-overlap';

test('heading overlap respects word boundaries, units, punctuation and the symptom exclusion list', () => {
  const generic = new Set(['显示', '正常', '异常']);
  const headings = ['发动机冷却液温度显示正常', '启动电机异常', '启 动', '手动 r/s 或 m/s',
    'xm/s r/s1', '1m/s r/s', 'm/s2', 'lx2620su', 'lx2620su / lx2620', 'a1a1', 'a1_a1', 'a.1', ''];
  const queries = [['异常', '显示', '正常'], ['电机'], ['启动'], ['冷却液'], ['冷却液', '冷却'],
    ['m/s'], ['r/s'], ['xm'], ['s1'], ['a'], ['1a'], ['a1'], ['lx2620'], ['2620'], []];
  for (const query of queries) {
    const matches = headingOverlap(query, generic);
    for (const heading of headings) {
      const words = [...heading.match(/[a-z0-9]{2,}/g) ?? [], ...heading.match(/(?<![a-z0-9])[mr]\/s(?![a-z0-9])/g) ?? []];
      for (const run of heading.match(/[\u4e00-\u9fa5]+/g) ?? []) {
        for (let i = 1; i < run.length; i++) words.push(run.slice(i - 1, i + 1));
      }
      const expected = words.some(token => query.includes(token) && !generic.has(token));
      assert.equal(matches(heading), expected, JSON.stringify({ heading, query }));
    }
  }
});
