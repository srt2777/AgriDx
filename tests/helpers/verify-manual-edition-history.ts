import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeNovemberEditionReview } from './historical-manual-editions-20261122';

// Independent audit of the ledger against both named Git blobs, even if the working archive has since changed.
const ledger = JSON.parse(readFileSync(new URL('./historical-manual-editions-20261122.json', import.meta.url), 'utf8'));
const blob = (commit: string, file: string) => {
  assert.match(commit, /^[a-f0-9]{40}$/);
  return execFileSync('git', ['show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
};

function protectedHash(file: string, text: string): string {
  if (file.endsWith('/entries.jsonl')) {
    // The October 29 set had 6,125 rows; eight Wuzheng notices were already retired before .80.
    text = text.split('\n').slice(0, 6117).join('\n') + '\n';
  } else if (file.endsWith('/sources.json')) {
    const next = text.indexOf(',\n  {\n    "source_id": "SRC-NH-T1254B-T1404B-91783224"');
    assert.ok(next > 0, 'October source boundary missing');
    text = text.slice(0, next) + '\n]\n';
  }
  return createHash('sha256').update(text).digest('hex');
}

for (const file of Object.keys(ledger.files)) {
  const original = protectedHash(file, blob(ledger.baselineCommit, file));
  const replayed = beforeNovemberEditionReview(file, blob(ledger.reviewedCommit, file));
  assert.equal(protectedHash(file, replayed), original, file);
  console.log(original, file);
}
