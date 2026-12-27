import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ArchiveEntry } from '../../server/knowledge/archive';
import { archiveEntryFiles } from '../../server/knowledge/archive-index.mjs';

// Keep an independent parse of every raw row. Holding all JSON strings and
// parsed objects alongside the live index doubles peak memory on large books.
export function* rawArchiveRows(): Generator<ArchiveEntry> {
  const index = '知识库/整理后的知识库/农用拖拉机知识库';
  for (const file of archiveEntryFiles(index)) {
    const part = readFileSync(path.join(index, file)).toString('utf8');
    const rows = part.split(/\r?\n/);
    if (rows.at(-1) === '') rows.pop();
    for (const line of rows) yield JSON.parse(line);
  }
}
