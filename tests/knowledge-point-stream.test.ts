import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeKnowledgePoints, type KnowledgePoint, type KnowledgePoints } from '../shared/knowledge-points';
import { indexPoints } from '../src/features/knowledge/point-index';
import { readPointStream } from '../src/features/knowledge/point-stream';

const revision = { kbVersion: '2026.12.1', snapshotSha256: '1'.repeat(64), archivedEntries: 2051, learningEntries: 2 };
const data: KnowledgePoints = {
  kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256,
  groups: [
    { collection: 'archive', label: '甲，"厂"\n厂', entries: Array.from({ length: revision.archivedEntries },
      (_, i): KnowledgePoint => ['KB-001-' + i, '发动机 🔧 ① ' + i + '，,]}\r\n["]\\']) },
    { collection: 'archive', label: '空组', entries: [] },
    { collection: 'learning', label: '通识', entries: [['AA', '制动'], ['BB', '变速箱']] },
  ],
};
const encoded = encodeKnowledgePoints(data);
const decode = (text: string) => readPointStream(new Response(text), revision, new AbortController().signal);

test('分段点云仍可作为原始 JSON 读取，连续编号、特殊字符和跨段 UTF-8 不改变分组或顺序', async () => {
  const bytes = new TextEncoder().encode(encoded);
  assert.deepEqual(JSON.parse(encoded), data);
  let cursor = 0;
  const response = new Response(new ReadableStream({
    pull(controller) {
      if (cursor >= bytes.length) return controller.close();
      const end = cursor + 1 + cursor % 673;
      controller.enqueue(bytes.subarray(cursor, end));
      cursor = end;
    },
  }));
  assert.deepEqual(await readPointStream(response, revision, new AbortController().signal), indexPoints(data));
  assert.deepEqual(await decode(JSON.stringify(data)), indexPoints(data));
  assert.deepEqual(await decode(JSON.stringify(data, null, 2)), indexPoints(data));
  assert.deepEqual(await decode(encoded + '\n'), indexPoints(data));
  const empty = { ...data, groups: [] };
  assert.deepEqual(await readPointStream(new Response(encodeKnowledgePoints(empty)),
    { ...revision, archivedEntries: 0, learningEntries: 0 }, new AbortController().signal), indexPoints(empty));
});

test('拒绝点云中断、跨块重复编号、版本错配、多余内容和缺失分隔符', async () => {
  for (const broken of [
    encoded.slice(0, -3), encoded.slice(0, -30), encoded + '\n]}',
    encoded.replace('KB-001-2050', 'KB-001-0'), encoded.replace('BB', 'KB-001-2'),
    encoded.replace(revision.kbVersion, '2026.11.2'),
    encoded.replace('\n,["KB-001-1024"', '\n["KB-001-1024"'),
    encoded.replace('\n,{"collection"', '\n{"collection"'),
    encoded.replace('["BB","变速箱"]', '["BB"," "]'), encoded.replace('["AA","制动"]', '[]'),
  ]) {
    assert.notEqual(broken, encoded);
    await assert.rejects(decode(broken));
  }
});

test('取消等待中的点云不会发布不完整的新图，错误会释放流的读锁', async () => {
  let canceled = false;
  const stalled = new ReadableStream<Uint8Array>({ cancel() { canceled = true; } });
  const controller = new AbortController();
  const reading = readPointStream(new Response(stalled), revision, controller.signal);
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.ok(canceled);
  assert.equal(stalled.locked, false);
  const malformed = new Response(Uint8Array.of(0xff));
  await assert.rejects(readPointStream(malformed, revision, new AbortController().signal));
  assert.equal(malformed.body!.locked, false);
});

test('热更新按新编号和顺序定位，跨块换位、更名、删除及错误回滚均保留旧快照', async () => {
  const old = indexPoints(data);
  const changed = structuredClone(data);
  const rows = changed.groups[0].entries;
  [rows[0], rows[2048]] = [rows[2048], rows[0]];
  rows[1024][1] = '合并后的“制动”术语';
  rows.splice(50, 1);
  rows.push(['KB-002-0', '最后一条维护知识']);
  const replace = () => readPointStream(new Response(encodeKnowledgePoints(changed)),
    revision, new AbortController().signal, old);
  assert.deepEqual(await replace(), indexPoints(changed));
  rows[2049] = rows[0];
  await assert.rejects(replace(), /repeated/);
  assert.deepEqual(old, indexPoints(data));
});

test('热更新沿用完整的未变化分组，末块修改、扩容和截短都不能污染前一版', async () => {
  const before = structuredClone(data);
  before.groups[0].entries.at(-1)![0] = 'lowercase';
  const old = indexPoints(before);
  const next = structuredClone(before);
  const replace = (text = encodeKnowledgePoints(next)) => readPointStream(new Response(text),
    { ...revision, archivedEntries: next.groups[0].entries.length }, new AbortController().signal, old);
  const same = await replace();
  assert.equal(same.groups[0], old.groups[0]);
  assert.equal(same.groups[2], old.groups[2]);
  next.groups[0].entries[2049][1] = '刚刚核实';
  const renamed = await replace();
  assert.notEqual(renamed.groups[0], old.groups[0]);
  assert.deepEqual(renamed, indexPoints(next));
  next.groups[0].entries.length = 2048;
  const shorter = await replace();
  assert.deepEqual(shorter, indexPoints(next));
  assert.equal(shorter.groups[0].uppercaseIds, true);
  next.groups[0].entries.push(['NEW', '新条目'], ['newer', '另一条']);
  assert.deepEqual(await replace(), indexPoints(next));
  assert.deepEqual(await replace(JSON.stringify(next)), indexPoints(next));
  next.groups[0].entries[2049] = next.groups[0].entries[63];
  await assert.rejects(replace(), /repeated/);
  assert.deepEqual(old, indexPoints(before));
});

test('点云加载进度只统计已读的数据块，末尾不完整不报告全部读取', async () => {
  const seen: number[] = [];
  const track = (value: string) => readPointStream(new Response(value), revision,
    new AbortController().signal, undefined, count => seen.push(count));
  await track(encoded);
  const total = revision.archivedEntries + revision.learningEntries;
  assert.ok(seen.length > 1 && seen[0] > 0 && seen[0] < total);
  assert.equal(seen.at(-1), total);
  seen.length = 0;
  await assert.rejects(track(encoded.trimEnd().slice(0, -2)));
  assert.ok(seen.every(count => count < total));
});

test('大库跨组逐条查重并保留哈希相同的不同编号，异常计数不触发超大分配', async () => {
  // More equal starting positions than the direct probe window.
  const collisions = [
    53595, 200101, 356341, 455856, 561075, 573672, 632369, 650685, 669071, 778043,
    903787, 960924, 978854, 1048996, 1063053, 1079637, 1133383, 1155365, 1229876, 1250627,
    1302660, 1425310, 1442754, 1492562, 1502789, 1518477, 1548317, 1859676, 1890485, 1967968,
    1985473, 2005192, 2058392, 2301645, 2324316, 2338828, 2356616, 2415198, 2419630, 2455094,
  ].map(n => 'KB-X-' + n);
  const names = [...collisions, 'KB-X-𠀀', 'KB-X-𠀁'];
  const archivedEntries = 32768;
  const expected = { ...revision, archivedEntries, learningEntries: 1 };
  const large: KnowledgePoints = { ...data, groups: [
    { collection: 'archive', label: '甲', entries: Array.from({ length: archivedEntries },
      (_, i): KnowledgePoint => [names[i] ?? 'KB-A-' + i, '原文']) },
    { collection: 'learning', label: '乙', entries: [['TK-N-0', '通识']] },
  ] };
  const check = (unique: string) => {
    large.groups[1].entries[0][0] = unique;
    return readPointStream(new Response(encodeKnowledgePoints(large)), expected, new AbortController().signal);
  };
  assert.equal((await check('TK-N-0')).groups[0].ids.length, archivedEntries);
  for (const id of [names[0], names[38], names[41], 'KB-A-32000']) await assert.rejects(check(id), /repeated/);
  await assert.rejects(readPointStream(new Response(encoded), { ...revision, archivedEntries: Number.MAX_SAFE_INTEGER },
    new AbortController().signal), /totals/);
});

test('大品牌标题按块保存，点选、翻页和热更新仍按原始行顺序取回完整文本', async () => {
  const { PointTitles } = await import('../src/features/knowledge/point-titles');
  const { findPoints, resolvePoint } = await import('../src/features/knowledge/point-index');
  const data: KnowledgePoints = {
    kbVersion: revision.kbVersion, snapshotSha256: revision.snapshotSha256,
    groups: [{ collection: 'archive', label: '试验机', entries: Array.from({ length: 6273 },
      (_, i): KnowledgePoint => ['KB-M-' + i, '车轮🚜 ' + Math.floor(i / 8) + (i % 7 ? ' 暖机前' : ' １２Ｆ 后桥')]) }],
  };
  const rows = data.groups[0].entries;
  rows[0][1] = '车轮🚕 型号';
  rows[1][1] = '车轮🚜 型号';
  rows[2][1] = '车轮';
  rows[514][1] = 'A'.repeat(65536);
  const read = (previous?: ReturnType<typeof indexPoints>) => readPointStream(new Response(encodeKnowledgePoints(data)),
    { ...revision, archivedEntries: rows.length, learningEntries: 0 }, new AbortController().signal, previous);
  const first = await read();
  const titles = first.groups[0].titles;
  assert.ok(titles instanceof PointTitles);
  assert.equal(titles.length, rows.length);
  for (let i = 0; i < rows.length; i++) assert.equal(titles.at(i), rows[i][1], 'title ' + i);
  assert.equal(titles.at(rows.length), undefined);
  const page = findPoints(first.groups, '12F', 44, 13);
  const matches = rows.filter(([, title]) => title.includes('１２Ｆ'));
  assert.equal(page.total, matches.length);
  assert.deepEqual(page.rows, matches.slice(572, 585).map(([id, title]) => ({ id, title, label: '试验机' })));
  assert.equal((await read(first)).groups[0], first.groups[0]);
  const previous = rows[5352][1];
  rows[5352][1] = '改版后的同编号标题';
  rows.length = 5563;
  const updated = await read(first);
  assert.equal(resolvePoint(updated.groups, 'KB-M-5352')?.title, rows[5352][1]);
  assert.equal(resolvePoint(first.groups, 'KB-M-5352')?.title, previous);
  assert.equal(resolvePoint(updated.groups, 'KB-M-5563'), undefined);
  assert.equal(resolvePoint(updated.groups, 'KB-M-5562')?.title, rows[5562][1]);
  assert.equal(titles.prefix(5121).at(5120), rows[5120][1]);
  assert.equal(titles.prefix(5121).at(5121), undefined);
});
