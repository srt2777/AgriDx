import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { iterateArchiveEntryParts, readArchiveHierarchy } from '../server/knowledge/archive-index.mjs';
import { isMain, main, rootDir } from './lib/process.mjs';

// 知识库独立版本：YYYY.MM.N，与项目 SemVer 分开。内容哈希变了而 kb_version 未升即报错。
export const KB_ROOT = '知识库/整理后的知识库/农用拖拉机知识库';
export const KB_VERSION_FILE = `${KB_ROOT}/kb-version.json`;
const FILES = {
  entries: `${KB_ROOT}/entries.jsonl`,
  sources: `${KB_ROOT}/sources.json`,
  hierarchy: `${KB_ROOT}/hierarchy.json`,
  entry_roles: `${KB_ROOT}/entry-roles.jsonl`,
  role_review_queue: `${KB_ROOT}/role-review-queue.jsonl`,
  learning_index: 'docs/tractor-knowledge/index.jsonl',
  learning_expansion: 'docs/tractor-knowledge/expansion-5000/index.jsonl',
  learning_small_tractor: 'docs/tractor-knowledge/small-tractor/index.jsonl',
  learning_public_sources: 'docs/tractor-knowledge/small-tractor/sources.json',
  learning_terminology: 'docs/tractor-knowledge/expansion-875/index.jsonl',
  terminology_source: 'docs/tractor-knowledge/expansion-875/source-concepts.json',
};
// Windows checkout may use CRLF; hash the repository's LF text.
const text = (dir, rel) => readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n');
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex');

function markdownFiles(dir, rel) {
  return readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(item => {
    const child = `${rel}/${item.name}`;
    if (item.isDirectory()) return markdownFiles(dir, child);
    return item.name.endsWith('.md') ? [child] : [];
  });
}

// Hash the logical JSONL stream in order. Part boundaries already include
// the joining LF, so CRLF normalization is local even for a trailing CR.
// Match split('\n').filter(Boolean), including whitespace-only records.
export function archiveVersionState(indexDirectory) {
  const hash = createHash('sha256');
  let count = 0;
  for (const raw of iterateArchiveEntryParts(indexDirectory)) {
    const part = raw.replace(/\r\n/g, '\n');
    hash.update(part, 'utf8');
    let start = 0;
    while (start < part.length) {
      const end = part.indexOf('\n', start);
      if (end !== start) count++;
      if (end < 0) break;
      start = end + 1;
    }
  }
  return { count, digest: hash.digest('hex') };
}

// An electronic chapter may serve hundreds of separate table coordinates.
// Count the manual once and the document URL once, independently of PDFs.
export function electronicManualCounts(sources) {
  const manuals = new Set();
  const chapters = new Set();
  for (const source of sources) {
    if (source.storage_type !== 'link_and_html_source_record' || !source.verified_html_chapters) continue;
    const root = source.url.replace(/\/+$/, '');
    for (const chapter of Object.values(source.verified_html_chapters)) {
      if (!chapter.url?.startsWith(root + '/')) continue;
      manuals.add(root);
      chapters.add(chapter.url.split('#')[0]);
    }
  }
  return { electronic_manuals: manuals.size, electronic_chapters: chapters.size };
}

export function computeKbState(dir = rootDir) {
  const entries = archiveVersionState(path.join(dir, KB_ROOT));
  const content_hash = Object.fromEntries(Object.entries(FILES).map(([key, rel]) =>
    [key, key === 'entries' ? entries.digest : sha(key === 'hierarchy'
      ? readArchiveHierarchy(path.join(dir, KB_ROOT)).replace(/\r\n/g, '\n') : text(dir, rel))]));
  const md = markdownFiles(dir, KB_ROOT).sort();
  content_hash.markdown = sha(md.map(rel => `${rel}\n${sha(text(dir, rel))}`).join('\n'));
  const learningMd = markdownFiles(dir, 'docs/tractor-knowledge').sort();
  content_hash.learning_markdown = sha(learningMd.map(rel => `${rel}\n${sha(text(dir, rel))}`).join('\n'));
  const lineCount = rel => text(dir, rel).split('\n').filter(Boolean).length;
  const sources = JSON.parse(text(dir, FILES.sources));
  const counts = {
    archive: entries.count,
    learning: lineCount(FILES.learning_index) + lineCount(FILES.learning_expansion) + lineCount(FILES.learning_terminology) + lineCount(FILES.learning_small_tractor),
    sources: sources.length,
    ...electronicManualCounts(sources),
    markdown_files: md.length,
  };
  return { counts, content_hash };
}

export function validateKbVersion(record, state) {
  if (!/^20\d{2}\.(0[1-9]|1[0-2])\.[1-9]\d*$/.test(record?.kb_version ?? '')) {
    throw new Error('kb-version.json 的 kb_version 须为 YYYY.MM.N（N 从 1 起）。');
  }
  const changed = Object.keys(state.content_hash).filter(key => record.content_hash?.[key] !== state.content_hash[key]);
  const countChanged = Object.keys(state.counts).filter(key => record.counts?.[key] !== state.counts[key]);
  if (changed.length || countChanged.length) {
    throw new Error(`知识库内容已变化（${[...changed, ...countChanged].join('、')}），但 kb-version.json 未更新；运行 node scripts/kb-version.mjs --bump。`);
  }
  return record.kb_version;
}

export function nextKbVersion(current, today) {
  const month = today.slice(0, 7).replace('-', '.');
  const [y, m, n] = (current ?? '').split('.');
  return `${month}.${current && `${y}.${m}` === month ? Number(n) + 1 : 1}`;
}

export function checkKbVersion(dir = rootDir) {
  const record = JSON.parse(readFileSync(path.join(dir, KB_VERSION_FILE), 'utf8'));
  const version = validateKbVersion(record, computeKbState(dir));
  console.log(`[kb-version] ${version}：知识库内容哈希一致。`);
  return version;
}

function bump(dir = rootDir) {
  const file = path.join(dir, KB_VERSION_FILE);
  let previous = {};
  try { previous = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first release */ }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  const project = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  const record = { schema: 1, kb_version: nextKbVersion(previous.kb_version, today), released: today,
    project_version: project, ...computeKbState(dir) };
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`[kb-version] ${previous.kb_version ?? '无'} → ${record.kb_version}`);
}

if (isMain(import.meta.url)) main(() => (process.argv.includes('--bump') ? bump() : checkKbVersion()), 'kb-version');
