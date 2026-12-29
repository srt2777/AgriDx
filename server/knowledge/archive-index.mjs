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

/** Read every shard once, preserving the exact main-file bytes outside
 * the entries array. The preview still consumes one JSON document. */
function readHierarchy(indexDirectory, read) {
  const [first, ...parts] = archiveHierarchyFiles(indexDirectory);
  const base = read(first);
  if (!parts.length) return { before: base, after: '', links: [] };
  const end = base.lastIndexOf(']');
  const date = /"updated_at"\s*:\s*"(\d{4}-\d\d-\d\d)"/.exec(base.slice(0, 1024));
  if (!date || !/^\]\s*}\s*$/.test(base.slice(end)) || !/"entries"\s*:\s*\[/.test(base)) {
    throw new SyntaxError('分层导航主文件格式异常');
  }
  const lf = base.includes('\r\n') ? '\r\n' : '\n';
  let latest = date[1];
  const links = [];
  for (const name of parts) {
    const contents = read(name);
    const part = JSON.parse(contents);
    if (part?.schema_version !== 1 || Object.keys(part).sort().join() !== 'entries,schema_version,updated_at' ||
        typeof part.updated_at !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(part.updated_at) ||
        !Array.isArray(part.entries) || !part.entries.length ||
        part.entries.some(row => typeof row?.entry_id !== 'string' || !row.entry_id || !Array.isArray(row.components))) {
      throw new SyntaxError('分层导航分片内容异常 ' + name);
    }
    latest = part.updated_at > latest ? part.updated_at : latest;
    // Preserve the old stringify/parse round trip even for numeric
    // extensions with negative zero or overflow. Ordinary links contain
    // only strings, arrays and objects.
    const rows = /[:,[]\s*(?:-|[0-9.]+[eE]|[0-9]{309})/.test(contents)
      ? JSON.parse(JSON.stringify(part.entries)) : part.entries;
    for (const row of rows) links.push(row);
  }
  const body = base.slice(0, end).trimEnd();
  const stamp = date.index + date[0].lastIndexOf(date[1]);
  const before = body.slice(0, stamp) + latest + body.slice(stamp + date[1].length);
  return { before, after: base.slice(body.length), lf, links };
}

function* hierarchyText({ before, after, links, lf }) {
  yield before;
  if (!links.length) return;
  let comma = before.endsWith('[') ? '' : ',';
  for (let n = 0; n < links.length; n += 4096) {
    const text = JSON.stringify({ entries: links.slice(n, n + 4096) }, null, 2)
      .slice('{\n  "entries": [\n'.length, -'\n  ]\n}'.length);
    yield comma + lf + (lf === '\n' ? text : text.replace(/\n/g, lf));
    comma = ',';
  }
  yield after;
}

export function iterateArchiveHierarchy(indexDirectory, read = name =>
  fs.readFileSync(path.join(indexDirectory, name)).toString('utf8')) {
  return hierarchyText(readHierarchy(indexDirectory, read));
}

export function readArchiveHierarchy(indexDirectory, read) {
  return [...iterateArchiveHierarchy(indexDirectory, read)].join('');
}

/** Hash the same byte sequence while keeping just the parsed rows. A
 * marker proves the final bracket belongs to the root entries array. Fall
 * back to the exact combined JSON for nonstandard base documents. */
export function decodeArchiveHierarchy(indexDirectory, read, digest) {
  const parts = readHierarchy(indexDirectory, read);
  const sha = digest(hierarchyText(parts));
  const { before, after, links } = parts;
  if (!links.length) return { value: JSON.parse(before), sha };
  if (!/""\s*:/.test(before)) {
    const comma = before.endsWith('[') ? '' : ',';
    const value = JSON.parse(before + comma + '{"":true}' + after);
    if (Array.isArray(value.entries) && value.entries.at(-1)?.[''] === true) {
      value.entries.pop();
      for (const row of links) value.entries.push(row);
      return { value, sha };
    }
  }
  return { value: JSON.parse([...hierarchyText(parts)].join('')), sha };
}
