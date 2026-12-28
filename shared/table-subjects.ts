/** Terms for one evidence view only. Table labels use full-width separators.
 * Keep the distinct empty/short-term policies of explicit and figure groups. */
function normalize(term: string) {
  return term.normalize('NFKC').toLowerCase().replace(/\s/g, '');
}

// Many editions share the same tyre, chart type or column. During a
// single immutable server build normalize each repeated group once. Keep
// the explicit and printed policies separate, including empty aliases.
export function snapshotSubjects() {
  const printed = new Map<string, string[]>();
  const required = new Map<string, string[]>();
  function read(raw: string, explicit: boolean) {
    const memo = explicit ? required : printed;
    const hit = memo.get(raw);
    if (hit) return hit;
    const terms = normalizeGroup(raw, explicit);
    // A later book often has an entirely new set of repeated labels.
    // Rotate on a miss instead of pinning the first book for the whole run.
    if (memo.size >= 8192) memo.clear();
    Object.freeze(terms);
    memo.set(raw, terms);
    return terms;
  }
  return (text: string) => parseGroups(text, read);
}

function normalizeGroup(group: string, explicit: boolean) {
  const terms = group.split('、').map(normalize);
  return explicit ? terms.filter(Boolean) : terms;
}

export function tableSubjects(text: string) {
  return parseGroups(text, normalizeGroup);
}

function parseGroups(text: string, read: typeof normalizeGroup) {
  const figures: string[][][] = [];
  const raw = text.includes('- 检索对象：') ? /^- 检索对象：([^\r\n]+)$/m.exec(text)?.[1] : undefined;
  let required: string[][] | undefined;
  if (text.includes('- 图表')) {
    for (const match of text.matchAll(/^- 图表(?:查值|边界)：([^｜\r\n]+)｜/gm)) {
      const label = match[1];
      if (!label.includes('＋')) continue;
      const groups = label.split('＋').map(group => read(group, false));
      if (groups.some(group => group.some(term => term.length < 2))) continue;
      figures.push(groups);
      // With no empty or single-unit terms, both interpretations are
      // identical. Reuse these groups in the required field as well.
      if (label === raw && !required) required = groups;
    }
  }
  if (raw && !required) required = raw.split('＋').map(group => read(group, true));
  return { figures, required };
}

/** JSON round-trips duplicate equal arrays. Coalesce only exact, ordered
 * matches in the current record. Never infer a missing required condition. */
export function shareSubjects(required?: string[][], figures?: string[][][]) {
  if (required?.length && figures?.length) {
    for (const groups of figures) {
      if (groups.length !== required.length) continue;
      if (groups.every((group, i) => group.length === required[i].length &&
          group.every((term, j) => term === required[i][j]))) return groups;
    }
  }
  return required;
}
