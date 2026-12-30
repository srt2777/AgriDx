import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupReleases, type Release } from '../src/features/updates/release-groups';

function item(version: string, overrides: Partial<Release> = {}): Release {
  return {
    version, id: version, date: '2026-12-05', summary: '更新手册', kind: 'knowledge', draft: false, legacy: false,
    details: '新增手册来源', prs: [], compatibility: null, deployment: null, verification: null, knowledge: null,
    ...overrides,
  };
}

test('only continuous patches of a single topic on one date fold, and every original entry stays reachable', () => {
  const list = [item('4.2.12'), item('4.2.11'), item('4.2.10'), item('4.2.8'), item('4.2.7', { date: null }),
    item('4.2.6', { date: '2026-12-04' }), item('4.2.5', { draft: true }), item('4.2.4', { kind: 'feature', summary: '智能诊断' }),
    item('4.2.3', { kind: 'feature', summary: '细化追问' }), item('4.2.2', { kind: 'feature', summary: '图谱和追问' }),
    item('4.2.1'), item('4.2.0'), item('4.1.559'), item('2.0.0', { legacy: true })];
  const groups = groupReleases(list);
  assert.deepEqual(groups.map(g => g.records.length), [3, 1, 1, 1, 2, 1, 1, 1, 1]);
  assert.deepEqual(groups.flatMap(g => g.records), list.filter(i => !i.legacy && !i.draft));
  assert.equal(groupReleases(list, { grouped: false, includeLegacy: true }).length, list.length - 1);
  const filtered = groupReleases(list, { search: ' 手册 ' });
  assert.ok(filtered.every(group => group.records.length === 1));
  assert.deepEqual(groupReleases(list, { search: 'v4.2.1' }).map(g => g.records[0].id), ['4.2.1']);
  assert.deepEqual(groupReleases(list, { search: '4.2.11' }).map(g => g.records[0].id), ['4.2.11']);
});
