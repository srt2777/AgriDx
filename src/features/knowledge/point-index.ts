import type { KnowledgePointGroup, KnowledgePoint, KnowledgePoints } from '../../../shared/knowledge-points';
import { PACK_TITLES_AT, PointTitles, titleAt, titleProbes, normalizePoint as normalize, type TitleColumn } from './point-titles';

export interface PointColumns extends Pick<KnowledgePointGroup, 'collection' | 'label'> {
  ids: string[];
  titles: TitleColumn;
  uppercaseIds: boolean;
}
export type PointIndex = Omit<KnowledgePoints, 'groups'> & { groups: PointColumns[] };

/** When live updates keep rows in place, the old drawing and the new one
 * can share immutable strings. Never reuse an ID or title by position alone. */
export function appendPoints(group: PointColumns, entries: KnowledgePoint[], previous?: PointColumns) {
  const offset = group.ids.length;
  if (Array.isArray(group.titles) && offset + entries.length >= PACK_TITLES_AT) {
    group.titles = new PointTitles(group.titles);
  }
  for (let i = 0; i < entries.length; i++) {
    const [id, title] = entries[i];
    const at = offset + i;
    const unchanged = previous?.ids[at] === id;
    group.ids[at] = unchanged ? previous.ids[at] : id;
    const prior = unchanged && Array.isArray(previous.titles) ? previous.titles[at] : undefined;
    group.titles.push(prior === title ? prior : title);
    if (group.uppercaseIds && !/^[A-Z0-9._-]+$/.test(id)) group.uppercaseIds = false;
  }
}

/** Retain two columns of references, shared with the renderer. */
export function indexPoints({ groups, ...revision }: KnowledgePoints, previous?: PointIndex): PointIndex {
  return { ...revision, groups: groups.map(({ collection, label, entries }, i) => {
    const group: PointColumns = { collection, label, ids: [], titles: [], uppercaseIds: true };
    appendPoints(group, entries, previous?.groups[i]);
    return group;
  }) };
}

/** Resolve one ID without allocating a second graph-sized lookup table. */
export function resolvePoint(groups: readonly PointColumns[], id: string) {
  let offset = 0;
  for (const group of groups) {
    const local = group.ids.indexOf(id);
    if (local !== -1) return { index: offset + local, id, title: titleAt(group.titles, local)!, label: group.label, collection: group.collection };
    offset += group.ids.length;
  }
  return undefined;
}

export function pointIndexOf(groups: readonly PointColumns[], id: string) {
  return resolvePoint(groups, id)?.index ?? -1;
}

export function pointIdAt(groups: readonly PointColumns[], index: number) {
  for (const group of groups) {
    if (index < group.ids.length) return group.ids[index];
    index -= group.ids.length;
  }
  return undefined;
}

/** Store only offsets. A cancelled search cannot pin an obsolete graph.
 * A dense result costs one bit per point plus a small directory of blocks. */
const BLOCK = 512;
interface MatchBlock { group: number; start: number; end: number; bits?: Uint32Array }
export interface PointHits { total: number; blocks: MatchBlock[] }

export function* scanPoints(groups: readonly PointColumns[], query: string): Generator<void, PointHits> {
  const needle = normalize(query.trim());
  const hits: PointHits = { total: 0, blocks: [] };
  if (!needle) return hits;
  const idQuery = /^[a-z0-9._-]+$/.test(needle) ? needle.toUpperCase() : '';
  const hasDash = needle.includes('-');
  const probes = titleProbes(needle);
  for (const [group, { label, ids, titles, uppercaseIds }] of groups.entries()) {
    if (normalize(label).includes(needle)) {
      hits.total += ids.length;
      if (ids.length) hits.blocks.push({ group, start: 0, end: hits.total });
      yield;
      continue;
    }
    for (let start = 0; start < ids.length; start += BLOCK) {
      const stop = Math.min(ids.length, start + BLOCK);
      let bits: Uint32Array | undefined;
      for (let i = start; i < stop; i++) {
        const id = ids[i];
        if (!(uppercaseIds ? idQuery && id.includes(idQuery) : normalize(id).includes(needle))) {
          if (!Array.isArray(titles) && !titles.mayContain(i, probes)) continue;
          const title = titleAt(titles, i)!;
          if (hasDash && !/[-﹣－]/.test(title)) continue;
          if (!normalize(title).includes(needle)) continue;
        }
        bits ??= new Uint32Array(BLOCK / 32);
        const offset = i - start;
        bits[offset >>> 5] |= 1 << (offset & 31);
        hits.total++;
      }
      if (bits) hits.blocks.push({ group, start, end: hits.total, bits });
      yield;
    }
  }
  return hits;
}

export function pointPage(groups: readonly PointColumns[], hits: PointHits, page: number, limit: number) {
  const rows: { id: string; title: string; label: string }[] = [];
  const offset = page * limit;
  let previous = 0;
  for (const { group, start, end, bits } of hits.blocks) {
    if (end > offset) {
      const { ids, titles, label } = groups[group];
      // A brand match selects the entire group, including distant pages.
      const first = bits ? 0 : Math.max(0, offset - previous);
      const stop = bits ? Math.min(BLOCK, ids.length - start) : ids.length;
      for (let n = first; n < stop && rows.length < limit; n++) {
        if (bits && !(bits[n >>> 5] & (1 << (n & 31)))) continue;
        if (!bits || previous++ >= offset) rows.push({ id: ids[start + n], title: titleAt(titles, start + n)!, label });
      }
      if (rows.length === limit) break;
    }
    previous = end;
  }
  return { total: hits.total, rows };
}

export function findPoints(groups: readonly PointColumns[] = [], query: string, page: number, limit: number) {
  const scan = scanPoints(groups, query);
  let result = scan.next();
  while (!result.done) result = scan.next();
  return pointPage(groups, result.value, page, limit);
}
