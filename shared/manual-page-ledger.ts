import type { ManualCollectionStats } from './knowledge-catalog';

type PageRun = [lastPage: number, state: 0 | 1 | 2 | 3 | 4, formal: number, draft: number, fullySplit?: true];
export type Manual = [sha: string, brand: string, models: string, manual: string, edition: string, runs: PageRun[]];
export type Ledger = {
  schema: 1;
  asOf: string;
  manuals: Manual[];
  duplicatePages?: Record<string, [page: number, original: number][]>;
  footerOnlyPages?: Record<string, number[]>;
  sharedContentPages?: Record<string, [pdfPage: number, printedPage: string][]>;
};

const count = (records?: Record<string, unknown[]>) =>
  Object.values(records ?? {}).reduce((total, items) => total + items.length, 0);

// Expand counts by run length, without building a per-page array. One
// whole page can have many citations, and a split manual can have many PDFs.
export function manualPageTotals(ledger: Ledger) {
  let pages = 0;
  let cited = 0;
  let draft = 0;
  let full = 0;
  let blank = 0;
  const seen = new Set<string>();
  if (ledger.schema !== 1 || !Number.isFinite(Date.parse(ledger.asOf))) throw Error('无效的逐页台账');
  for (const [sha, , , , , runs] of ledger.manuals) {
    if (seen.has(sha) || !runs.length) throw Error('原件重复或缺少页码范围');
    seen.add(sha);
    let previous = 0;
    for (const [end, state, formal, pending, accepted] of runs) {
      if (!Number.isSafeInteger(end) || end <= previous ||
          !Number.isSafeInteger(formal) || formal < 0 || !Number.isSafeInteger(pending) || pending < 0 ||
          ![0, 1, 2, 3, 4].includes(state) ||
          accepted !== undefined && (accepted !== true || !(formal || pending))) throw Error('无效的拆分验收范围');
      const length = end - previous;
      if (formal) cited += length;
      if (pending) draft += length;
      if (accepted) full += length;
      if (state === 4) blank += length;
      previous = end;
    }
    pages += previous;
  }
  return {
    observedAt: ledger.asOf, pages, cited, draft,
    fullySplitPages: full, confirmedBlankPages: blank, confirmedFooterOnlyPages: count(ledger.footerOnlyPages),
    confirmedDuplicatePages: count(ledger.duplicatePages), confirmedSharedContentPages: count(ledger.sharedContentPages),
  };
}

export type ManualPageTotals = ReturnType<typeof manualPageTotals>;

// An independently refreshed catalog may be newer than the page build.
export function matchingPageTotals(stats: ManualCollectionStats, totals?: ManualPageTotals) {
  const ledger = stats.processing?.pageLedger;
  return totals && ledger && ledger.observedAt === totals.observedAt &&
    stats.wholePhysicalPages + stats.splitPhysicalPages === totals.pages &&
    ledger.pagesWithFormalCitations === totals.cited && ledger.pagesWithDraftCitations === totals.draft &&
    totals.confirmedBlankPages + totals.confirmedFooterOnlyPages <= ledger.pagesAwaitingRecognition ? totals : undefined;
}
