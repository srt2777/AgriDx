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
const faultReview = JSON.parse(readFileSync(new URL('./historical-6m-faults-20261124.json', import.meta.url), 'utf8')) as {
  files: Record<string, { marker: string; records: Record<string, Revision> }>;
};
// Eight existing LG rows gained a precisely scoped citation or a second edition.
const lgReview = JSON.parse(readFileSync(new URL('./historical-lg-editions-20261124.json', import.meta.url), 'utf8')) as { entries: Record<string, Revision>; hierarchy: Record<string, Revision> };
// December's four original source records carry additional page checks.
// Validate both sides of each change before running the October proofs.
const parameterReview = JSON.parse(readFileSync(new URL('./historical-tractor-parameters-20261228.json', import.meta.url), 'utf8')) as {
  marker: string; records: Record<string, Revision>;
};
// Replay the later specification page notes before the speed-table notes.
const specifications = JSON.parse(readFileSync(new URL('./historical-jd-specifications-20261228.json', import.meta.url), 'utf8')) as typeof parameterReview;
const instruments = JSON.parse(readFileSync(new URL('./historical-yto-instruments-20261228.json', import.meta.url), 'utf8')) as typeof parameterReview;
const cells = JSON.parse(readFileSync(new URL('./historical-jd-cells-20261228.json', import.meta.url), 'utf8')) as typeof parameterReview;
// New original-file fingerprints and page notes were checked in the
// four-branch handoff. Replay these first, including three legacy records
// whose first field is brand. Never bypass the existing October digests.
const handoff = JSON.parse(readFileSync(new URL('./historical-handoff-20261228.json', import.meta.url), 'utf8')) as typeof parameterReview;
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

function restoreReviewedFile(file: string, text: string, records: Record<string, Revision>): string {
  let pattern = /^## ([^｜\n]+)｜[\s\S]*?(?=^## |(?![\s\S]))/gm;
  if (file.endsWith('entries.jsonl')) pattern = /^\{[ \t]*"entry_id":[ \t]*"([^"\n]+)"[^\n]*$/gm;
  if (file.endsWith('sources.json')) pattern = /^ {2}\{\n(?: {4}[^\n]*\n)*? {4}"source_id": "([^"\n]+)",?[\s\S]*?^ {2}\}/gm;
  if (file.endsWith('hierarchy.json')) pattern = /^ {4}\{\n {6}"entry_id": "([^"\n]+)",[\s\S]*?^ {4}\}/gm;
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

/** Restore each later review in reverse order for the read-only October proofs. */
export function beforeNovemberEditionReview(file: string, contents: string): string {
  const path = file.replaceAll('\\', '/');
  let text = contents.replace(/\r\n/g, '\n');
  if (path.endsWith('/机型知识卡/东方红_LF1504_20261016续补.md')) {
    // This card file is shared with a November batch. Keep the original October bytes.
    const november = text.indexOf('\n## KB-YTO-LF1504-044A｜');
    if (november >= 0) text = text.slice(0, november);
  }
  if (path.endsWith('/机型知识卡/雷沃_交机培训手册索引.md')) {
    const november = text.indexOf('\n\n## KB-LV-P5000-OP-WHEEL-TORQUE｜');
    if (november >= 0) text = text.slice(0, november);
  }
  if (path.endsWith('/sources.json')) {
    if (text.includes(handoff.marker)) text = restoreReviewedFile(path, text, handoff.records);
    if (text.includes(cells.marker)) text = restoreReviewedFile(path, text, cells.records);
    if (text.includes(instruments.marker)) text = restoreReviewedFile(path, text, instruments.records);
    if (text.includes(specifications.marker)) text = restoreReviewedFile(path, text, specifications.records);
    if (text.includes(parameterReview.marker)) text = restoreReviewedFile(path, text, parameterReview.records);
    const kubotaM5 = /^ {2}\{\n {4}"source_id": "SRC-KB-M5-3B79199724",[\s\S]*?^ {2}\}/m;
    // The December glossary review added one independently verified page to this legacy source.
    text = text.replace(kubotaM5, record => record.replace(
      ',\n      "2": "原厂术语表所在原件页，无印刷页码，校对形状、两列位置和原文。"', ''));
    const p5000 = /^ {2}\{\n {4}"source_id": "SRC-LV-P5000-TRAINING",[\s\S]*?^ {2}\}/m;
    text = text.replace(p5000, record => record.replace(
      ',\n      "32": "PDF物理第32页，印刷第32页，紧固车轮固定螺栓与配图",' +
      '\n      "36": "PDF物理第36页，印刷第36页，轮距的调整与轮辋、辐板安装示图",' +
      '\n      "8": "PDF物理第8页，印刷第8页，TFT组合仪表指示图示，第13至22号"', ''));
  }
  const change = faultReview.files[path];
  if (change && text.includes(change.marker)) text = restoreReviewedFile(path, text, change.records);
  if (path.endsWith('/entries.jsonl') && text.includes('KB-YTO-LG17-SVC-001')) text = restoreReviewedFile(path, text, lgReview.entries);
  if (path.endsWith('/hierarchy.json') && text.includes('KB-YTO-LG17-SVC-001')) text = restoreReviewedFile(path, text, lgReview.hierarchy);
  const previous = ledger.files[path];
  return previous ? restoreReviewedFile(path, text, previous) : text;
}

export function readBeforeNovemberEditionReview(file: string): string {
  return beforeNovemberEditionReview(file, readFileSync(file, 'utf8'));
}
