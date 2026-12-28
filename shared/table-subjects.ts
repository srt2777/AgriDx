/** Terms for one evidence view only. Table labels use full-width separators.
 * Keep the distinct empty/short-term policies of explicit and figure groups. */
function normalize(term: string) {
  return term.normalize('NFKC').toLowerCase().replace(/\s/g, '');
}

export function tableSubjects(text: string) {
  const figures: string[][][] = [];
  const raw = text.includes('- 检索对象：') ? /^- 检索对象：([^\r\n]+)$/m.exec(text)?.[1] : undefined;
  let required: string[][] | undefined;
  if (text.includes('- 图表')) {
    for (const match of text.matchAll(/^- 图表(?:查值|边界)：([^｜\r\n]+)｜/gm)) {
      const label = match[1];
      if (!label.includes('＋')) continue;
      const groups = label.split('＋').map(group => group.split('、').map(normalize));
      if (groups.some(group => group.some(term => term.length < 2))) continue;
      figures.push(groups);
      // With no empty or single-unit terms, both interpretations are
      // identical. Share the arrays within this read-only entry only.
      if (label === raw && !required) required = groups;
    }
  }
  if (raw && !required) required = raw.split('＋').map(group => group.split('、').map(normalize).filter(Boolean));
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
