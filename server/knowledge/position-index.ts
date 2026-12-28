/** Snapshot offsets are appended in row order. Most IDs and printed cell
 * keys have exactly one offset. Allocate a list only on the second hit.
 * Different views of a single row may offer the same table key. */
export class PositionIndex {
  private readonly entries = new Map<string, number | number[]>();

  add(key: string, position: number) {
    const hit = this.entries.get(key);
    if (hit === undefined) this.entries.set(key, position);
    else if (typeof hit === 'number') {
      if (hit !== position) this.entries.set(key, [hit, position]);
    } else if (hit[hit.length - 1] !== position) hit.push(position);
  }

  first(key: string): number | undefined {
    const hit = this.entries.get(key);
    return typeof hit === 'number' ? hit : hit?.[0];
  }

  positions(key: string): readonly number[] {
    const hit = this.entries.get(key);
    return typeof hit === 'number' ? [hit] : hit ?? [];
  }
}

/** Direct-only rows have their own indexes. Retain their contribution to
 * candidate counts so brand/model selection and tie-breaking stay identical,
 * while storing just the offsets eligible for open questions. */
export class ScopePosting {
  total = 0;
  readonly positions: number[] = [];

  add(position: number, direct: boolean) {
    this.total++;
    if (!direct) this.positions.push(position);
  }
}

export function addToScope(map: Map<string, ScopePosting>, key: string, position: number, direct: boolean) {
  let list = map.get(key);
  if (!list) {
    list = new ScopePosting();
    map.set(key, list);
  }
  list.add(position, direct);
}

const empty = new ScopePosting();

export function scopePositions(brand: string | undefined, models: readonly string[],
  brands: ReadonlyMap<string, ScopePosting>, machines: ReadonlyMap<string, ScopePosting>,
  pending: ScopePosting, learning: readonly number[]): readonly number[] {
  let selected = brand ? brands.get(brand) ?? empty : undefined;
  let best = selected?.total ?? Infinity;
  let usePending = false;
  for (const model of models) {
    const exact = machines.get(model) ?? empty;
    const count = exact.total + pending.total;
    if (count < best) {
      selected = exact;
      best = count;
      usePending = true;
    }
  }
  const hits = selected?.positions ?? [];
  if (!learning.length && (!usePending || !pending.positions.length)) return hits;
  // The same position may belong both to a pending series and to the
  // selected model. Candidates always enter scoring in snapshot order.
  const result = new Set(hits);
  if (usePending) for (const position of pending.positions) result.add(position);
  for (const position of learning) result.add(position);
  return [...result].sort((a, b) => a - b);
}
