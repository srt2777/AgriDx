import { decodeArchiveHierarchy } from '../../server/knowledge/archive-index.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { loadArchive, type ArchiveSource, type ArchiveEntry } from '../../server/knowledge/archive';
import { hashArchiveParts, snapshotSha256FromDigests } from '../../server/knowledge/snapshot-sha';
import { KB_ROOT, KB_VERSION_FILE, computeKbState, validateKbVersion } from '../kb-version.mjs';
import { projectEntry, sha, type Part } from './records';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const pretty = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const dataPaths = ['知识库', 'docs/tractor-knowledge', 'server/knowledge', 'shared', 'scripts/kb-version.mjs', 'scripts/knowledge-handoff'];

function revision() {
  if (git('status', '--porcelain', '--untracked-files=all', '--', ...dataPaths))
    throw new Error('知识库或加载器存在未提交的变动，请从干净的提交导出。');
  return { commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'),
    knowledgeTree: git('rev-parse', 'HEAD:知识库') };
}

async function writeLines(directory: string, name: string, rows: Iterable<unknown>) {
  const hash = createHash('sha256');
  let count = 0;
  function* blocks() {
    let block = '';
    for (const row of rows) {
      block += JSON.stringify(row) + '\n';
      count++;
      if (block.length > 128 * 1024) { yield Buffer.from(block); block = ''; }
    }
    if (block) yield Buffer.from(block);
  }
  const gzip = createGzip({ level: 6 });
  gzip.on('data', chunk => hash.update(chunk));
  await pipeline(Readable.from(blocks()), gzip, fs.createWriteStream(path.join(directory, name), { flags: 'wx' }));
  return { sha256: hash.digest('hex'), rows: count };
}

// A change record may mention pre-existing, superseded or rejected IDs.
// These are navigation links only, never a reason to change the review flag.
function reviewIndex(ids: Set<string>) {
  const byId = new Map<string, string[]>();
  const files: Record<string, string> = {};
  const names = git('ls-files', '-z', '--', '知识库/改动记录').split('\0').filter(s => /\.(md|jsonl?)$/.test(s));
  for (const file of names) {
    const body = read(file);
    const mentioned = new Set<string>();
    for (const match of body.matchAll(/(?<![0-9A-Za-z-])[0-9A-Z]+(?:-[0-9A-Z]+)+(?![0-9A-Za-z-])/g))
      if (ids.has(match[0])) mentioned.add(match[0]);
    if (mentioned.size) files[file] = sha(body);
    for (const id of mentioned) {
      const paths = byId.get(id) ?? [];
      paths.push(file);
      byId.set(id, paths);
    }
  }
  return { byId, files };
}

function sourceRecord(source: ArchiveSource & { sha256?: string }) {
  const metadata = { source, digest: sha(JSON.stringify(source)) };
  if (!/\.(?:pdf|html?)$/i.test(source.path)) return metadata;
  const filepath = fs.realpathSync(source.path);
  if (!filepath.startsWith(fs.realpathSync('知识库') + path.sep) || !source.sha256 ||
      sha(fs.readFileSync(filepath)) !== source.sha256) throw new Error('原件哈希不符 ' + source.source_id);
  return { ...metadata, storedOriginal: source.sha256 };
}

async function main() {
  const [, , destination, ...rest] = process.argv;
  if (!destination || rest.length || !path.isAbsolute(destination)) throw new Error('请指定仓库外尚不存在的绝对目录。');
  const parent = fs.realpathSync(path.dirname(destination));
  const output = path.join(parent, path.basename(destination));
  const relative = path.relative(fs.realpathSync('.'), output);
  if (!(relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) || fs.existsSync(output))
    throw new Error('拒绝覆盖已有路径或写入仓库。');
  const base = revision();
  const kb = JSON.parse(read(KB_VERSION_FILE));
  validateKbVersion(kb, computeKbState());
  const { chunks, sources, indexTexts, iterateEntryParts } = loadArchive(undefined, { configureModels: false });
  const hierarchy = decodeArchiveHierarchy(KB_ROOT, file => read(path.join(KB_ROOT, file)), hashArchiveParts);
  // Each non-empty, non-final part already ends with LF. Never concatenate
  // the index or reopen it between digest and row projection.
  function* normalizedParts() {
    for (const part of iterateEntryParts()) yield part.replace(/\r\n/g, '\n');
  }
  const snapshot = snapshotSha256FromDigests({
    'hierarchy.json': hierarchy.sha, 'entries.jsonl': hashArchiveParts(normalizedParts()),
    'sources.json': sha(indexTexts['sources.json'].replace(/\r\n/g, '\n')),
  });
  const navigation = hierarchy.value as { entries: {entry_id: string; components: Part[]}[]; components: unknown };
  const components = new Map<string, Part[]>();
  for (const row of navigation.entries) components.set(row.entry_id, row.components);
  if (!snapshot || components.size !== chunks.length || navigation.entries.length !== chunks.length ||
      kb.counts.archive !== chunks.length || kb.counts.sources !== sources.length) throw new Error('归档快照数量不符。');
  const catalog = new Map(sources.map(source => [source.source_id, sourceRecord(source)]));
  const review = reviewIndex(new Set(chunks.map(c => c.entryId!)));
  const counts = { formal: chunks.length, sources: sources.length, views: 0,
    entriesWithVerifiedEvidence: 0, entriesWithReviewLinks: review.byId.size, codedViews: 0,
    byLane: { quarantine: 0, evidence: 0, reference: 0 }, byVerification: {} as Record<string, number> };
  function* entryLines() {
    for (const part of normalizedParts()) {
      for (const line of part.split('\n')) if (line.trim()) yield line;
    }
  }
  function* records() {
    let i = 0;
    for (const line of entryLines()) {
      const entry: ArchiveEntry = JSON.parse(line);
      const record = projectEntry(entry, chunks[i++], catalog, components.get(entry.entry_id) ?? [], review.byId.get(entry.entry_id) ?? []);
      if (record.views.some(x => x.lane === 'evidence')) counts.entriesWithVerifiedEvidence++;
      for (const view of record.views) {
        counts.views++;
        counts.byLane[view.lane]++;
        if (view.lookup.faultCodes.length) counts.codedViews++;
        const check = view.review.verification;
        counts.byVerification[check] = (counts.byVerification[check] ?? 0) + 1;
      }
      yield record;
    }
    if (i !== chunks.length) throw new Error('归档条数变化。');
  }
  const stage = fs.mkdtempSync(path.join(parent, '.agridx-export-'));
  try {
    const files = {
      'sources.jsonl.gz': await writeLines(stage, 'sources.jsonl.gz', catalog.values()),
      'entries.jsonl.gz': await writeLines(stage, 'entries.jsonl.gz', records()),
    };
    const readerFiles = ['scripts/knowledge-handoff/records.ts', 'scripts/knowledge-handoff/export.ts', 'server/knowledge/rim-tread.ts'];
    const exporter = Object.fromEntries(readerFiles.map(file => [file, sha(read(file))]));
    const manifest = { schema: 'agridx-evidence-v1', git: base, kbVersion: kb.kb_version,
      snapshotSha256: snapshot, kbContent: kb.content_hash, counts, files, exporter,
      reviewFiles: review.files, components: navigation.components, trainingPermission: 'not-assessed' };
    const content = pretty(manifest);
    if (JSON.stringify(base) !== JSON.stringify(revision())) throw new Error('导出期间提交发生变动。');
    // Exclusive mkdir prevents even a concurrent publisher from replacing a
    // previous snapshot. Readers require the manifest, committed last.
    fs.mkdirSync(output, { mode: 0o700 });
    for (const file of Object.keys(files)) fs.renameSync(path.join(stage, file), path.join(output, file));
    fs.writeFileSync(path.join(output, 'manifest.json'), content, { flag: 'wx' });
    console.log(pretty({ output, commit: base.commit, kbVersion: kb.kb_version,
      snapshotSha256: snapshot, manifestSha256: sha(content), counts }));
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
await main();
