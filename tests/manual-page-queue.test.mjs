import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planManualPages } from '../scripts/knowledge-review/manual-page-queue.mjs';

const a = 'a'.repeat(64), b = 'b'.repeat(64);
function ledger() {
  return {
    schema: 1, asOf: '2026-12-28',
    manuals: [
      [b, '东风', 'B', '乙', 'V2', [[3, 0, 0, 0]]],
      [a, '东方红', 'A', '甲', 'V1', [
        [8, 0, 0, 0], [9, 0, 2, 0], [10, 0, 1, 0, true], [11, 1, 0, 0],
        [12, 1, 3, 0], [13, 0, 0, 2], [15, 2, 0, 0], [16, 3, 0, 0], [17, 4, 0, 0],
      ]],
    ],
    duplicatePages: { [a]: [[3, 1]] },
    sharedContentPages: { [a]: [[5, '12-1']] },
    footerOnlyPages: { [a]: [15] },
  };
}

test('segmented manuals pack short ranges without crossing a source or reviving excluded pages', () => {
  const input = ledger();
  const output = planManualPages(input, { size: 4, limit: 2 });
  assert.deepEqual(output.totals, {
    files: 2, physicalPages: 20, citedPages: 3, fullySplitPages: 1,
    text: 9, partial: 1, ocr: 2, review: 3, excluded: 5,
  });
  assert.equal(output.takePages, 6);
  assert.equal(output.totalBatches, 3);
  assert.deepEqual(output.batches.map(item => item.ranges), [[[1, 2], [4, 4], [6, 6]], [[7, 8]]]);
  assert.ok(output.batches.every(item => item.sha256 === a && item.edition === 'V1'));
  assert.deepEqual(planManualPages(input, { queue: 'partial' }).batches[0].ranges, [[9, 9]]);
  assert.deepEqual(planManualPages(input, { queue: 'ocr' }).batches[0].ranges, [[11, 12]]);
  assert.deepEqual(planManualPages(input, { brands: ['东风'] }).batches[0].ranges, [[1, 3]]);
  assert.throws(() => planManualPages(input, { brands: ['东风', '未登记'] }), /未匹配/);
  assert.deepEqual(input, ledger());
});

test('a checkpoint replays the same batch and rejects a different input or selection', () => {
  const input = ledger();
  const first = planManualPages(input, { size: 2, limit: 1 });
  const options = { size: 2, limit: 2, cursor: first.nextCursor };
  const second = planManualPages(input, options);
  assert.deepEqual(planManualPages(input, options), second);
  const last = planManualPages(input, { ...options, cursor: second.nextCursor });
  assert.equal(last.nextCursor, null);
  assert.deepEqual([...first.batches, ...second.batches, ...last.batches],
    planManualPages(input, { size: 2 }).batches);
  for (const change of [{ brands: ['东风'] }, { size: 3 }, { queue: 'ocr' }, { cursor: 'broken' }]) {
    assert.throws(() => planManualPages(input, { ...options, ...change }), /断点/);
  }
  input.manuals[0][5][0][2]++;
  assert.throws(() => planManualPages(input, options), /断点/);
});

test('reject invalid runs, duplicate original files and out of range page markers', () => {
  for (const invalid of [
    data => data.manuals.push(data.manuals[0]),
    data => data.manuals[0][5].push([2, 0, 0, 0]),
    data => data.manuals[0][5].push([4, 0, 0, 0, true]),
    data => data.duplicatePages[a].push([18, 1]),
  ]) {
    const data = ledger();
    invalid(data);
    assert.throws(() => planManualPages(data));
  }
});
