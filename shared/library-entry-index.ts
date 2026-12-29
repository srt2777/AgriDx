/** Sorted, immutable ranges for opening one citation. The numerical position
 * refers to the original interleaved library, never to the sorted array. */
export interface EntryRange {
  first: string;
  digest: string;
}
export const ENTRY_RANGE_SIZE = 8192;

export function indexLibraryEntries(ids: readonly string[], emit: (rows: [string, number][]) => string): EntryRange[] {
  // Use the same UTF-16 order in the exporter and reader, independent of locale.
  const order = Array.from(ids.keys()).sort((a, b) => ids[a] < ids[b] ? -1 : ids[a] > ids[b] ? 1 : 0);
  const ranges: EntryRange[] = [];
  let previous = '';
  for (let i = 0; i < order.length; i += ENTRY_RANGE_SIZE) {
    const rows = order.slice(i, i + ENTRY_RANGE_SIZE).map((position): [string, number] => {
      const id = ids[position];
      if (!id || id <= previous) throw new Error('Duplicate or empty library entry ID');
      previous = id;
      return [id, position];
    });
    ranges.push({ first: rows[0][0], digest: emit(rows) });
  }
  return ranges;
}

export async function locateLibraryEntry(
  ranges: EntryRange[], count: number, id: string, read: (digest: string) => Promise<unknown>,
): Promise<number> {
  // Only the small range manifest is resident. Validate each block before using
  // its offset, then the caller checks the materialized evidence against the ID.
  let index = ranges.length - 1;
  while (index >= 0 && ranges[index].first > id) index--;
  if (index < 0) return -1;
  const rows = await read(ranges[index].digest);
  const size = Math.min(ENTRY_RANGE_SIZE, count - index * ENTRY_RANGE_SIZE);
  if (!Array.isArray(rows) || rows.length !== size || rows[0]?.[0] !== ranges[index].first) {
    throw new Error('Incomplete library ID range');
  }
  let previous = '', match = -1;
  const next = ranges[index + 1]?.first;
  const seen = new Set<number>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
        row[0] <= previous || (next && row[0] >= next) || !Number.isSafeInteger(row[1]) ||
        row[1] < 0 || row[1] >= count || seen.has(row[1])) {
      throw new Error('Invalid library ID range');
    }
    previous = row[0];
    seen.add(row[1]);
    if (previous === id) match = row[1];
  }
  return match;
}
