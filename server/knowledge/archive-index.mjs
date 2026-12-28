import fs from 'node:fs';
import path from 'node:path';

export const ARCHIVE_ENTRY_INDEX = 'entries.jsonl';
export const ARCHIVE_ENTRY_PARTS = 'entries.d';
const entryPartName = /^part-\d{6}\.jsonl$/;

/** Keep the original index first, followed by numerically named parts. */
export function archiveEntryFiles(indexDirectory) {
  let parts;
  try {
    parts = fs.readdirSync(path.join(indexDirectory, ARCHIVE_ENTRY_PARTS), { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [ARCHIVE_ENTRY_INDEX];
    throw error;
  }
  const filenames = parts.filter(part => part.name.endsWith('.jsonl')).map(part => {
    if (!part.isFile() || !entryPartName.test(part.name)) {
      throw new Error(`无效的知识索引分片：${part.name}`);
    }
    return `${ARCHIVE_ENTRY_PARTS}/${part.name}`;
  }).sort();
  return [ARCHIVE_ENTRY_INDEX, ...filenames];
}

/** Preserve raw text in the unpartitioned archive and separate rows at part boundaries. */
export function* iterateArchiveEntryParts(indexDirectory) {
  const files = archiveEntryFiles(indexDirectory);
  for (const [index, file] of files.entries()) {
    // Decode the large CJK shards from a Buffer. This preserves UTF-8/BOM
    // semantics without the slow large-string path in Node's sync reader.
    const contents = fs.readFileSync(path.join(indexDirectory, file)).toString('utf8');
    yield contents && index + 1 < files.length && !contents.endsWith('\n') ? contents + '\n' : contents;
  }
}

/** Yield one logical JSONL record at a time. Keep whitespace-only lines
 * visible to consumers that validate JSON, as split(/\r?\n/).filter(Boolean) does. */
export function* iterateArchiveLines(indexDirectory) {
  for (const part of iterateArchiveEntryParts(indexDirectory)) {
    for (const line of part.split(/\r?\n/)) {
      if (line) yield line;
    }
  }
}

export function readArchiveEntryParts(indexDirectory) {
  return Array.from(iterateArchiveEntryParts(indexDirectory));
}

export function readArchiveEntries(indexDirectory) {
  return readArchiveEntryParts(indexDirectory).join('');
}

/** The original schema and component vocabulary stay in hierarchy.json.
 * Later batches append links, in archive order, without rewriting that file. */
export function archiveHierarchyFiles(indexDirectory) {
  let parts;
  try {
    parts = fs.readdirSync(path.join(indexDirectory, 'hierarchy.d'), { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return ['hierarchy.json'];
    throw error;
  }
  const names = parts.map(file => {
    if (!file.isFile() || !/^part-\d{6}\.json$/.test(file.name)) {
      throw new Error('无效的分层导航分片 ' + file.name);
    }
    return 'hierarchy.d/' + file.name;
  }).sort();
  for (const [i, name] of names.entries()) {
    if (name !== 'hierarchy.d/part-' + String(i + 1).padStart(6, '0') + '.json') {
      throw new Error('分层导航分片缺号 ' + name);
    }
  }
  return ['hierarchy.json', ...names];
}

/** Compose a single schema-1 document for all consumers, including the
 * graph fingerprint and the legacy preview. Don't parse the large base a
 * second time. Keep its whitespace (including trailing LF) and vocabulary. */
export function readArchiveHierarchy(indexDirectory, read = name =>
  fs.readFileSync(path.join(indexDirectory, name)).toString('utf8')) {
  const [first, ...parts] = archiveHierarchyFiles(indexDirectory);
  const base = read(first);
  if (!parts.length) return base;
  const end = base.lastIndexOf(']');
  const prefix = base.slice(0, 1024);
  const date = /"updated_at"\s*:\s*"(\d{4}-\d\d-\d\d)"/.exec(prefix);
  if (!date || !/^\]\s*}\s*$/.test(base.slice(end)) || !/"entries"\s*:\s*\[/.test(base)) {
    throw new SyntaxError('分层导航主文件格式异常');
  }
  const lf = base.includes('\r\n') ? '\r\n' : '\n';
  let latest = date[1];
  const blocks = [];
  for (const name of parts) {
    const part = JSON.parse(read(name));
    if (part?.schema_version !== 1 || Object.keys(part).sort().join() !== 'entries,schema_version,updated_at' ||
        typeof part.updated_at !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(part.updated_at) ||
        !Array.isArray(part.entries) || !part.entries.length ||
        part.entries.some(row => typeof row?.entry_id !== 'string' || !row.entry_id || !Array.isArray(row.components))) {
      throw new SyntaxError('分层导航分片内容异常 ' + name);
    }
    latest = part.updated_at > latest ? part.updated_at : latest;
    // Same indent as an unsplit hierarchy. Serialize only the new links.
    const serialized = JSON.stringify({ entries: part.entries }, null, 2)
      .slice('{\n  "entries": [\n'.length, -'\n  ]\n}'.length);
    blocks.push(lf === '\n' ? serialized : serialized.replace(/\n/g, lf));
  }
  const body = base.slice(0, end).trimEnd();
  const stamp = date.index + date[0].lastIndexOf(date[1]);
  return body.slice(0, stamp) + latest + body.slice(stamp + date[1].length) +
    (body.endsWith('[') ? '' : ',') + lf + blocks.join(',' + lf) + base.slice(body.length);
}
