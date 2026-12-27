import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { archiveHierarchyFiles, readArchiveHierarchy } from '../server/knowledge/archive-index.mjs';

const link = id => ({ entry_id: id, components: [{ component_id: 'engine', part_ids: [] }] });
const format = (data, crlf) => (JSON.stringify(data, null, 2) + '\n').replace(/\n/g, crlf ? '\r\n' : '\n');
const base = { schema_version: 1, updated_at: '2026-01-01', components: [{ id: 'engine', name: '发动机' }], entries: [link('A')] };
const part = { schema_version: 1, updated_at: '2026-01-02', entries: [link('B')] };

function fixture(t, crlf = false) {
  const root = mkdtempSync(path.join(tmpdir(), 'agridx-hierarchy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(path.join(root, 'hierarchy.json'), format(base, crlf));
  return root;
}

test('追加导航和原整表字节一致，保留历史文件空白及单文件兼容性', t => {
  for (const crlf of [false, true]) {
    const root = fixture(t, crlf);
    assert.equal(readArchiveHierarchy(root), format(base, crlf));
    mkdirSync(path.join(root, 'hierarchy.d'));
    writeFileSync(path.join(root, 'hierarchy.d/part-000002.json'), format({ ...part, entries: [link('C')] }, !crlf));
    assert.throws(() => archiveHierarchyFiles(root), /缺号/);
    writeFileSync(path.join(root, 'hierarchy.d/part-000001.json'), format(part, crlf));
    assert.equal(readArchiveHierarchy(root), format({ ...base, updated_at: part.updated_at,
      entries: [link('A'), link('B'), link('C')] }, crlf));
    assert.equal(readFileSync(path.join(root, 'hierarchy.json'), 'utf8'), format(base, crlf));
  }
});

test('导航分片拒绝空行、替换组件词表、非文件和错号', t => {
  const root = fixture(t);
  const dir = path.join(root, 'hierarchy.d');
  mkdirSync(dir);
  for (const invalid of [{ ...part, entries: [] }, { ...part, entries: [{}] }, { ...part, components: [] }, null]) {
    writeFileSync(path.join(dir, 'part-000001.json'), format(invalid, false));
    assert.throws(() => readArchiveHierarchy(root), SyntaxError);
  }
  mkdirSync(path.join(dir, 'part-000002.json'));
  assert.throws(() => archiveHierarchyFiles(root), /无效/);
});

test('Python 采集增量由同一逻辑导航载入，不覆写历史文件', t => {
  const root = fixture(t);
  mkdirSync(path.join(root, 'hierarchy.d'));
  writeFileSync(path.join(root, 'hierarchy.d/part-000001.json'), format(part));
  const program = [
    'import json, sys',
    'sys.path.insert(0, "知识库/工具")',
    'from archive_index import archive_hierarchy, append_hierarchy_links',
    'root = sys.argv[1]',
    'append_hierarchy_links(root, [json.loads(sys.argv[2])], "2026-01-03")',
    'print(json.dumps(archive_hierarchy(root)))',
  ].join('\n');
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const run = spawnSync(python, ['-X', 'utf8', '-c', program, root, JSON.stringify(link('C'))], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), JSON.parse(readArchiveHierarchy(root)));
  assert.deepEqual(JSON.parse(run.stdout).entries.map(x => x.entry_id), ['A', 'B', 'C']);
  assert.equal(readFileSync(path.join(root, 'hierarchy.json'), 'utf8'), format(base));
});
