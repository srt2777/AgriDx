import { test } from 'node:test';
import assert from 'node:assert/strict';
import summary, { knowledgeCounts, testTable } from '../scripts/lib/github-test-summary.mjs';

test('GitHub 归档目标仅取归档条目，拒绝渲染未经校验的版本和数量', () => {
  const record = { kb_version: '2026.12.1', counts: { archive: 200001, learning: 7000 } };
  assert.match(knowledgeCounts(record), /200,001 \| 299,999 \| 7,000/);
  assert.match(knowledgeCounts({ ...record, counts: { archive: 501000, learning: 1 } }), /501,000 \| 0 \| 1/);
  assert.throws(() => knowledgeCounts({ ...record, kb_version: '2026.12.1\n::notice::untrusted' }));
  assert.throws(() => knowledgeCounts({ ...record, counts: { archive: -1, learning: 2 } }));
});

test('GitHub 失败标注只取安全文件和行号，消息、路径和跳过项都不变成指令', async () => {
  const event = { type: 'test:fail', data: { file: 'C:\\private\\agent-consultation.test.ts', line: 15,
    name: '::warning::user-input', details: { type: 'test' } } };
  const output = [];
  for await (const item of summary([event, { ...event, data: { ...event.data, skip: true } },
    { ...event, data: { ...event.data, file: 'x%0a::warning::input.test.ts' } }])) output.push(item);
  assert.equal(output.length, 1);
  assert.match(output[0], /^::error file=tests\/agent-consultation.test.ts,line=15::/);
  assert.doesNotMatch(output[0], /private|user-input|warning/);
  assert.match(testTable({ passed: 20, failed: 1, cancelled: 1, skipped: 2, todo: 0 }, new Map()), /20 \| 1 \| 1 \| 2 \| 0/);
});
