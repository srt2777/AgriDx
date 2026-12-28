import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { electronicManualCounts, archiveVersionState, checkKbVersion, computeKbState, nextKbVersion, validateKbVersion } from '../scripts/kb-version.mjs';
import { validateLatestChangelog } from '../scripts/check-version.mjs';

test('committed kb-version.json matches knowledge content', () => {
  assert.match(checkKbVersion(), /^20\d{2}\.\d{2}\.\d+$/);
});

test('version hashing keeps logical shard order, line boundaries and exact UTF-8 content', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agridx-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function expectState(logical) {
    const normalized = logical.replace(/\r\n/g, '\n');
    assert.deepEqual(archiveVersionState(dir), {
      count: normalized.split('\n').filter(Boolean).length,
      digest: createHash('sha256').update(normalized, 'utf8').digest('hex'),
    });
  }
  const index = path.join(dir, 'entries.jsonl');
  writeFileSync(index, '');
  expectState('');
  const first = '\uFEFF{"标题":"前桥🚜"}\r\n\n \n{"资料":1}\r';
  writeFileSync(index, first);
  expectState(first);
  const parts = path.join(dir, 'entries.d');
  mkdirSync(parts);
  writeFileSync(path.join(parts, 'part-000003.jsonl'), '末行');
  writeFileSync(path.join(parts, 'part-000002.jsonl'), '');
  writeFileSync(path.join(parts, 'part-000001.jsonl'), '中间\r\n\r\n无换行');
  expectState(first + '\n中间\r\n\r\n无换行\n末行');
  writeFileSync(path.join(parts, 'part-000003.jsonl'), '末行\n');
  expectState(first + '\n中间\r\n\r\n无换行\n末行\n');
});

test('changed content without a kb_version bump fails', () => {
  const state = computeKbState();
  const record = { kb_version: '2026.10.1', ...state, content_hash: { ...state.content_hash, entries: 'x' } };
  assert.throws(() => validateKbVersion(record, state), /entries/);
  assert.throws(() => validateKbVersion({ ...state, kb_version: '3.7.2' }, state), /YYYY\.MM\.N/);
});

test('kb_version increments within a month and resets on a new month', () => {
  assert.equal(nextKbVersion('2026.10.1', '2026-10-21'), '2026.10.2');
  assert.equal(nextKbVersion('2026.10.4', '2026-11-01'), '2026.11.1');
  assert.equal(nextKbVersion(undefined, '2026-10-21'), '2026.10.1');
});

test('latest changelog requires batch and kind; incomplete evidence warns daily and blocks release', () => {
  const batches = { batches: [{ id: 'b-1', version: '3.7.2' }] };
  const ok = '# log\n\n## 3.7.2 — d\n\n- x\n- 更新类型：maintenance；批次：b-1。验证：通过。\n\n## 3.7.1 — d\n';
  assert.equal(validateLatestChangelog(ok, batches), '3.7.2');
  assert.throws(() => validateLatestChangelog(ok.replace('b-1', 'b-2'), batches), /批次/);
  assert.throws(() => validateLatestChangelog(ok.replace('更新类型：maintenance；', ''), batches), /更新类型/);
  const warnings = [];
  validateLatestChangelog(ok.replace('验证：通过。', ''), batches, { warn: message => warnings.push(message) });
  assert.match(warnings[0], /验证/);
  assert.throws(() => validateLatestChangelog(ok.replace('验证：通过。', ''), batches, { release: true }), /验证/);
});

test('电子手册按目录和章节原始链接计数，无物理页，重复表格引用只记一次', () => {
  const root = 'https://example.com/manuals/a';
  const record = { url: root, storage_type: 'link_and_html_source_record', verified_html_chapters: {
    r1: { url: root + '/sec1#t1' }, r2: { url: root + '/sec1#t2' }, r3: { url: root + '/sec2' },
  } };
  assert.deepEqual(electronicManualCounts([record, record, { url: root + '.pdf', manual_pdf_pages: 15 }]),
    { electronic_manuals: 1, electronic_chapters: 2 });
});
