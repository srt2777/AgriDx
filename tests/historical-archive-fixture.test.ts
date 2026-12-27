import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packArchive } from './helpers/read-only-archive';

test('历史批次夹具在跨块筛选时保留顺序、缺省字段与独立分册证据', () => {
  const chunks = Array.from({ length: 259 }, (_, i) => ({
    entryId: 'K' + i, sourceId: i === 127 || i === 128 || i === 258 ? 'target' : 'other',
    source: '主册', heading: '条目 ' + i, text: '型号说明 ' + i, model: undefined,
    editionEvidence: [{ source: '分册', heading: '证据', text: '对应页 ' + i, models: ['M' + i] }],
  }));
  const fixture = packArchive(chunks);
  const expected = structuredClone(chunks);
  chunks[127].editionEvidence[0].models[0] = 'changed';
  assert.equal(fixture.length, expected.length);
  assert.deepEqual(fixture.filter(x => x.sourceId === 'target'), [expected[127], expected[128], expected[258]]);
  assert.equal(fixture.find(k => k.entryId === 'absent'), undefined);
  assert.ok(fixture.some(k => k.entryId === 'K0'));
  const first = fixture.find(k => k.sourceId === 'target');
  assert.ok(Object.isFrozen(first));
  assert.deepEqual(first, expected[127]);
  assert.deepEqual(fixture.filter(() => true), expected);
  assert.deepEqual([...fixture], expected);
});
