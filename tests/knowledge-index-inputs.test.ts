import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexedBody, snapshotModelKeys } from '../server/knowledge/index-inputs';

test('正文保留空行、行尾和非元数据行，仅排除原有标签和完整的引用编号', () => {
  const lines = ['', '适用范围：限 6100', '- 资料来源: 甲', '- 处理：核对 SRC-JD-12 和 KB-JD-7。',
    '- 状态：留档', '- 验证状态：已核', '- 故障证据：见原表', '标题 KB-1a', '再查 HH-12', '',
    '原始译文', '来源：', '行尾\r', '适用配置的描述', '该机的状态：未变化', ''];
  for (const end of ['\n', '\r\n']) {
    for (let a = 0; a <= lines.length; a++) {
      for (let b = a; b <= lines.length; b++) {
        const text = lines.slice(a, b).join(end);
        const expected = text.split('\n')
          .filter(line => !/^(?:- )?(?:证据|故障证据|来源|来源编号|资料来源|原始|定位|适用|状态|验证状态)[^：:]*[：:]/.test(line))
          .join('\n').replace(/\b(?:SRC|KB|KB2000|TF1000|NH|ZL|LV|DF|HH)-[A-Z0-9-]+\b/g, '');
        assert.equal(indexedBody(text), expected);
      }
    }
  }
});

test('同一代索引按冻结机型表或原始机型准确复用，保留顺序与别名去重', () => {
  const models = ['A', 'a', 'B'];
  const normalize = (row: { models?: string[]; model?: string }) =>
    (row.models?.length ? row.models : [row.model || '']).map(x => x.toLowerCase());
  const keys = snapshotModelKeys(normalize);
  assert.deepEqual(keys({ models }), ['a', 'b']);
  models[1] = 'D';
  assert.deepEqual(keys({ models }), ['a', 'd', 'b']);
  Object.freeze(models);
  const one = keys({ models, model: 'series' });
  assert.deepEqual(one, ['a', 'd', 'b']);
  assert.equal(keys({ models, model: 'other' }), one);
  assert.notEqual(snapshotModelKeys(normalize)({ models }), one);
  assert.equal(keys({ model: 'ABC' }), keys({ model: 'ABC', models: [] }));
  assert.deepEqual(keys({ model: 'DF' }), ['df']);
  assert.deepEqual(keys({ model: 'DF', models: ['E'] }), ['e']);
});
