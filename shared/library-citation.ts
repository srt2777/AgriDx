export const isKnowledgeIdTerm = (term: string) => /^kb-[a-z0-9-]{4,120}$/.test(term);

// A knowledge/source pair is a citation. Never expand -1 to -10,
// -11, etc. A lone token or ordinary mixed keyword search remains partial.
export function libraryCitation(terms: readonly string[]) {
  if (terms.length !== 2) return;
  // Legacy KB2000 cards predate the KB- prefix. They can be resolved by
  // exact ID, but are not tokens in the deployed substring-search index.
  const entry = terms.find(term => isKnowledgeIdTerm(term) || /^kb2000-[a-z0-9-]{4,120}$/.test(term));
  const source = terms.find(term => /^src-[a-z0-9][a-z0-9-]*$/.test(term));
  if (entry && source) return { entry: entry.toUpperCase(), source: source.toUpperCase() };
}

/** Use the same two-token syntax as the server and the offline catalog.
 * Returning no link is preferable to opening an unrelated primary edition. */
export function archiveLink(entry?: string, source?: string) {
  if (!entry || !source || entry.length + source.length + 1 > 100) return;
  const pair = libraryCitation([entry.toLowerCase(), source.toLowerCase()]);
  if (pair?.entry !== entry || pair.source !== source) return;
  return '/knowledge?' + new URLSearchParams({ collection: 'archive', entry, q: entry + ' ' + source });
}
