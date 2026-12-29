import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addToScope, PositionIndex, ScopePosting, scopePositions } from '../server/knowledge/position-index';

test('posting lists keep offset zero, alternate editions, missing keys and ambiguous hits', () => {
  const index = new PositionIndex();
  for (const [i, keys] of [['a', 'a'], ['b'], ['b', 'b', 'a'], ['a', 'a'], ['c']].entries()) {
    for (const key of keys) index.add(key, i);
  }
  assert.equal(index.first('a'), 0);
  assert.equal(index.first('z'), undefined);
  assert.deepEqual(index.positions('z'), []);
  assert.deepEqual(index.positions('a'), [0, 2, 3]);
  assert.deepEqual(index.positions('b'), [1, 2]);
  assert.deepEqual(index.positions('c'), [4]);
});

test('open queries select the same ordered positions as complete brand and model lists', () => {
  const oldBrand = new Map<string, number[]>(), oldModel = new Map<string, number[]>();
  const brands = new Map<string, ScopePosting>(), models = new Map<string, ScopePosting>();
  const add = (map: Map<string, number[]>, key: string, i: number) => {
    const hits = map.get(key) ?? [];
    hits.push(i);
    map.set(key, hits);
  };
  const pending = new ScopePosting();
  const allPending: number[] = [];
  const direct = new Set<number>();
  for (let i = 0; i < 1512; i++) {
    const brand = 'b' + (i % 4);
    const machine = 'm' + (i % 16);
    const specific = (i % 7) < 4 || i % 5 === 2;
    if (specific) direct.add(i);
    add(oldBrand, brand, i);
    addToScope(brands, brand, i, specific);
    for (const key of new Set([machine, i % 6 ? 'shared' : 'infrequent'])) {
      add(oldModel, key, i);
      addToScope(models, key, i, specific);
    }
    if (i % 11 === 0) {
      allPending.push(i);
      pending.add(i, specific);
    }
  }
  for (const brand of [undefined, ...oldBrand.keys(), 'unknown']) {
    for (const chosen of [[], ['unknown'], ['m0'], ['shared', 'infrequent'], ['m1', 'm0'], ['m0', 'm1'], ['m3', 'unknown']]) {
      for (const learning of [[], [1512, 1513], [1, 11, 22, 1513].filter(offset => !direct.has(offset))]) {
        let candidates = brand ? oldBrand.get(brand) ?? [] : undefined;
        for (const name of chosen) {
          const all = [...(oldModel.get(name) ?? []), ...allPending];
          if (!candidates || all.length < candidates.length) candidates = all;
        }
        const expected = [...new Set([...(candidates ?? []), ...learning])].filter(p => !direct.has(p)).sort((a, b) => a - b);
        assert.deepEqual(scopePositions(brand, chosen, brands, models, pending, learning), expected);
      }
    }
  }
});
