import type { KnowledgePointGroup, KnowledgePoint, KnowledgePoints } from '../../../shared/knowledge-points';

export interface PointColumns extends Pick<KnowledgePointGroup, 'collection' | 'label'> {
  ids: string[];
  titles: string[];
  uppercaseIds: boolean;
}
export type PointIndex = Omit<KnowledgePoints, 'groups'> & { groups: PointColumns[] };

/** When live updates keep rows in place, the old drawing and the new one
 * can share immutable strings. Never reuse an ID or title by position alone. */
export function appendPoints(group: PointColumns, entries: KnowledgePoint[], previous?: PointColumns) {
  const offset = group.ids.length;
  for (let i = 0; i < entries.length; i++) {
    const [id, title] = entries[i];
    const at = offset + i;
    const unchanged = previous?.ids[at] === id;
    group.ids[at] = unchanged ? previous.ids[at] : id;
    group.titles[at] = unchanged && previous.titles[at] === title ? previous.titles[at] : title;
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

export function pointIndexOf(groups: readonly PointColumns[], id: string) {
  let offset = 0;
  for (const group of groups) {
    const local = group.ids.indexOf(id);
    if (local !== -1) return offset + local;
    offset += group.ids.length;
  }
  return -1;
}

export function pointIdAt(groups: readonly PointColumns[], index: number) {
  for (const group of groups) {
    if (index < group.ids.length) return group.ids[index];
    index -= group.ids.length;
  }
  return undefined;
}

const normalize = (text: string) => text.normalize('NFKC').toLowerCase();

export function findPoints(groups: readonly PointColumns[] | undefined, query: string, page: number, limit: number) {
  const rows: { id: string; title: string; label: string }[] = [];
  const needle = normalize(query.trim());
  if (!needle || !groups) return { total: 0, rows };
  const idQuery = /^[a-z0-9._-]+$/.test(needle) ? needle.toUpperCase() : '';
  const hasDash = needle.includes('-');
  let total = 0;
  for (const { label, ids, titles, uppercaseIds } of groups) {
    const groupMatches = normalize(label).includes(needle);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], title = titles[i];
      if (!groupMatches && !(uppercaseIds ? idQuery && id.includes(idQuery) : normalize(id).includes(needle))) {
        // ID searches contain a hyphen. Most titles do not. Include both
        // compatibility forms of U+002D before the full NFKC comparison.
        if (hasDash && !/[-﹣－]/.test(title)) continue;
        if (!normalize(title).includes(needle)) continue;
      }
      if (total >= page * limit && rows.length < limit) rows.push({ id, title, label });
      total++;
    }
  }
  return { total, rows };
}
