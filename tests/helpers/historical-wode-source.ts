import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Restore only the dated extension to this source for the immutable October
// checksums. Compute the prior receipt hash from its preserved bytes.
export function beforeWodeFaultReview(records: string): string {
  return records.replace(/^ {2}\{\n {4}"source_id": "SRC-WD-WF1404-1804-2022",[\s\S]*?^ {2}\}/m, current => {
    const source = JSON.parse(current);
    const bytes = readFileSync(source.path, 'utf8').replace(/\r\n/g, '\n');
    const marker = '\n## 2026-11-20 第八章选页复核\n';
    const offset = bytes.indexOf(marker);
    if (offset < 0) return current;
    assert.equal(bytes.lastIndexOf(marker), offset);
    const original = Buffer.from(bytes.slice(0, offset));
    const digest = createHash('sha256').update(original).digest('hex');
    return current
      .replace(`"sha256": "${source.sha256}"`, `"sha256": "${digest}"`)
      .replace(`"bytes": ${source.bytes},`, `"bytes": ${original.length},`)
      .replace(/^ {6}"2[56]": "2026-12-23增核：第二章主要配套农机具，按行及共用栏核对，存疑项另列。",?\n/gm, '')
      .replace(/^ {6}"7[1-3]": "2026-11-20增核：[^"]*(",?)\n/gm, '')
      .replace(/("7[04567]": "[^"\n]*) 2026-11-20增核：[^"]*/g, '$1')
      .replace(/,\n {4}\},\n {4}"updated_at"/, '\n    },\n    "updated_at"');
  });
}

export function beforeWodeFaultCard(text: string): string {
  const firstNewSection = text.indexOf('\n## KB-WD-WF22-FT-001｜');
  return firstNewSection < 0 ? text : text.slice(0, firstNewSection);
}
