import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

interface Revision {
  reviewedSha256: string;
  originalSha256: string;
  changes: { line: number; reviewedLines: number; original: string }[];
}

// The ledger's two fixed commits supply the reviewed and original bytes. Its
// line numbers are relative to one ID, so unrelated additions need no offsets.
// CI can replay these changes in a shallow checkout or a source tarball.
// With full Git history: node --import tsx tests/helpers/verify-manual-edition-history.ts
const ledger = JSON.parse(readFileSync(new URL('./historical-manual-editions-20261122.json', import.meta.url), 'utf8')) as {
  files: Record<string, Record<string, Revision>>;
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function restoreRecord(current: string, revision: Revision, id: string): string {
  assert.equal(sha(current), revision.reviewedSha256, `Reviewed record changed: ${id}`);
  const lines = current.split(/(?<=\n)/);
  for (const change of revision.changes.slice().reverse()) {
    lines.splice(change.line - 1, change.reviewedLines, change.original);
  }
  const original = lines.join('');
  assert.equal(sha(original), revision.originalSha256, `Original bytes differ: ${id}`);
  return original;
}

/** Read-only historical view for the October proofs. The running archive reads the working files directly. */
export function beforeNovemberEditionReview(file: string, contents: string): string {
  const text = contents.replace(/\r\n/g, '\n');
  const records = ledger.files[file.replaceAll('\\', '/')];
  if (!records) return text;
  let pattern = /^## ([^｜\n]+)｜[\s\S]*?(?=^## |(?![\s\S]))/gm;
  if (file.endsWith('entries.jsonl')) pattern = /^\{[ \t]*"entry_id":[ \t]*"([^"\n]+)"[^\n]*$/gm;
  if (file.endsWith('sources.json')) pattern = /^ {2}\{\n {4}"source_id": "([^"\n]+)",[\s\S]*?^ {2}\}/gm;
  const seen = new Set<string>();
  const original = text.replace(pattern, (record: string, id: string) => {
    if (!Object.hasOwn(records, id)) return record;
    assert.ok(!seen.has(id), `Duplicate reviewed record: ${id}`);
    seen.add(id);
    return restoreRecord(record, records[id], `${id} (${file})`);
  });
  for (const id of Object.keys(records)) assert.ok(seen.has(id), `Missing reviewed record: ${id}`);
  return original;
}

export function readBeforeNovemberEditionReview(file: string): string {
  return beforeNovemberEditionReview(file, readFileSync(file, 'utf8'));
}
