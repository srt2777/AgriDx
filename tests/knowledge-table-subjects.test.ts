import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareSubjects, tableSubjects } from '../shared/table-subjects';

test('resolved subjects reuse only an identical valid figure from the same entry', () => {
  const text = '- 检索对象： 前轮 ＋型号、Ａ１\r\n- 图表边界：后轮＋型号、Ａ１｜b\n- 图表查值： 前轮 ＋型号、Ａ１｜a';
  const a = tableSubjects(text);
  assert.deepEqual(a.figures, [[['后轮'], ['型号', 'a1']], [['前轮'], ['型号', 'a1']]]);
  assert.equal(a.required, a.figures[1]);
  assert.notEqual(a.required, tableSubjects(text).required);
  const { required, figures } = JSON.parse(JSON.stringify(a));
  assert.notEqual(required, figures[1]);
  assert.equal(shareSubjects(required, figures), figures[1]);
  assert.equal(shareSubjects(undefined, figures), undefined);
  assert.equal(shareSubjects(required, figures.slice(0, 1)), required);
  for (const groups of [[['前轮'], ['a1', '型号']], [['前轮'], ['型号']], [['前轮']]]) {
    assert.equal(shareSubjects(groups, figures), groups);
  }
});

test('explicit subjects keep the previous policy on short or omitted terms', () => {
  const rows = [
    '- 检索对象：A＋B、 、Ｃ', '- 图表查值：A＋B、 、Ｃ｜a', '- 图表查值：单项｜b',
    '- 图表边界：无空白＋  ｜c', '- 图表查值：无分隔＋无值', '- 图表查值：有效＋组合｜ok',
  ];
  assert.deepEqual(tableSubjects(rows.join('\n')), {
    required: [['a'], ['b', 'c']], figures: [[['有效'], ['组合']]],
  });
  assert.deepEqual(tableSubjects('- 检索对象：  ＋｜'), { required: [[], ['|']], figures: [] });
  assert.deepEqual(tableSubjects('普通文本'), { required: undefined, figures: [] });
});
