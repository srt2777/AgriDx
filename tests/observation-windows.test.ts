import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observationKeys, prioritizeObservations } from '../agent/learning/observation-windows';

const row = (text: string, score = 16, key: string | undefined = 'a') => ({ text, score, key });
const cues = observationKeys({ family: 'lift', observed: { load: '空载能提升，挂上农具后提升异常' } });

test('现场短语只在原表同组近分候选中调整顺序，保留原始词法分和身份', () => {
  const first = row('- 故障现象：提升器有振动。\n- 可能原因：空载能升，带载无力。');
  const second = row('- 故障现象：空载能提升带载无力。', 14);
  const unrelated = row('- 故障现象：空载能提升带载无力。', 15, 'b');
  const rows = [first, unrelated, second];
  prioritizeObservations(rows, cues, x => x.key, x => x.score);
  assert.deepEqual(rows, [second, unrelated, first]);
  assert.equal(rows[0], second);
  assert.equal(rows[0].score, 14);
});

test('检索主题、未确认条件、排除项和低分项不能靠描述相似性越过原有证据', () => {
  const top = row('- 故障现象：悬挂架离地高度不符合要求。');
  const hint = row('- 检索主题：空载能提升带载无力');
  const denied = row('- 故障现象：不是空载能升，不是带载无力。');
  const excluded = row('- 故障现象：空载能提升带载无力。', 15, '');
  const weak = row('- 故障现象：空载能提升带载无力。', 4);
  const original = [top, hint, denied, excluded, weak];
  const rows = original.slice();
  prioritizeObservations(rows, cues, x => x.key || undefined, x => x.score);
  assert.deepEqual(rows, original);
  assert.deepEqual(observationKeys({ family: 'start', observed: {} }), []);
  assert.deepEqual(observationKeys({ family: 'smoke', observed: { exhaust: '未见黑烟' } }), []);
});

test('局部多尺度窗口优先同一段的共同表现，单个主题重复不会加权', () => {
  const far = row('- 故障现象：起动机' + '声音'.repeat(20) + '转速很低');
  const repeat = row('- 故障现象：起动机起动机起动机');
  const near = row('- 故障现象：起动机转速很低。');
  const rows = [far, repeat, near];
  const terms = observationKeys({ family: 'start', observed: { crank: '起动机转得慢' } });
  prioritizeObservations(rows, terms, x => x.key, x => x.score);
  assert.deepEqual(rows, [near, far, repeat]);
});

test('区分起动机未转、空转、低转速和转动时发动机不着火，疑似和排除项不加分', () => {
  const cases = [
    ['起动机未转', '起动机不工作。'],
    ['起动机空转，未带动发动机', '起动机能空转却带不动发动机。'],
    ['起动机转得慢', '起动机转动过慢。'],
    ['起动机能转，发动机没着', '起动机转动但发动机不着火。'],
  ];
  for (const [crank, expected] of cases) {
    const rows = cases.map(([, symptom]) => row('- 故障现象：' + symptom)).reverse();
    const terms = observationKeys({ family: 'start', observed: { crank } });
    prioritizeObservations(rows, terms, x => x.key, x => x.score);
    assert.equal(rows[0].text, '- 故障现象：' + expected);
  }
  assert.deepEqual(observationKeys({ family: 'start', observed: { crank: '只听到响声，没看到转动' } }), []);
  assert.deepEqual(observationKeys({ family: 'power', observed: { when: '带负荷时没劲', exhaust: '未见黑烟' } }),
    ['powerLoss', 'load', 'engine']);
});
