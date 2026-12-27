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
