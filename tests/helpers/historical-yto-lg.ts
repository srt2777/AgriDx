import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Reconstruct only the 48 rows reviewed against the January 2017 LG manual.
// Fingerprint the approved present-day rows before projecting their October
// values so an unrelated change to the same row remains visible.
interface PartLink { component_id: string; part_ids: string[] }
interface EntryLink { entry_id: string; components: PartLink[] }
type LegacyRow = [string, string, number, number, string, string];
const fixture = JSON.parse(readFileSync(new URL('./historical-yto-lg.json', import.meta.url), 'utf8')) as {
  source: string;
  oldIndexGroups: [string, string, string][];
  oldHierarchyGroups: string[][];
  entries: Record<string, LegacyRow>;
  cards: Record<string, { historical: string; reviewed: string }>;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function octoberLgIndex(text: string) {
  return text.split('\n').map(line => {
    if (!line.includes(fixture.source)) return line;
    const row = JSON.parse(line) as Record<string, string>;
    const old = fixture.entries[row.entry_id];
    if (!old || row.source_id !== fixture.source) return line;
    assert.equal(sha(line), old[4], row.entry_id);
    const [source, status, scope] = fixture.oldIndexGroups[old[2]];
    const restore = { title: old[0], locator: old[1], source_id: source, status, scope_boundary: scope };
    for (const [key, value] of Object.entries(restore)) {
      const prefix = JSON.stringify(key) + ': ';
      line = line.replace(prefix + JSON.stringify(row[key]), prefix + JSON.stringify(value));
    }
    return line;
  }).join('\n');
}

export function octoberLgHierarchy(entries: EntryLink[]): EntryLink[] {
  return entries.map(entry => {
    const old = fixture.entries[entry.entry_id];
    if (!old) return entry;
    assert.equal(sha(JSON.stringify(entry.components)), old[5], entry.entry_id);
    return { ...entry, components: fixture.oldHierarchyGroups[old[3]].map(component_id => ({ component_id, part_ids: [] })) };
  });
}

export function octoberLgCardHash(file: string, actual: string): string {
  const pair = fixture.cards[file];
  return pair?.reviewed === actual ? pair.historical : actual;
}
