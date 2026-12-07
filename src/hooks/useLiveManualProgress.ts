import { useEffect, useState } from 'react';
import { isManualCollectionStats, type ManualCollectionStats } from '@shared/knowledge-catalog';

const ARTIFACTS = 'https://raw.githubusercontent.com/srt2777/AgriDx/dev-preview-built/';
const REFRESH_INTERVAL = 60_000;

export interface ManualProgressFeed {
  schema: 1;
  observedAt: string;
  stats: ManualCollectionStats;
  indexAsset: string;
  independent: { pages: number; candidates: number };
  granular: { pages: number; sentences: number; terms: number };
  specifications?: { tablePages: number; valueCells: number; scopedReviewGroups: number };
  confirmedBlankPages: number;
  confirmedFooterOnlyPages?: number;
  confirmedDuplicatePages?: number;
  confirmedSharedContentPages?: number;
  fullySplitPages?: number;
}

let latestFeed: ManualProgressFeed | undefined;

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function isFeed(value: unknown): value is ManualProgressFeed {
  if (!value || typeof value !== 'object') return false;
  const feed = value as Partial<ManualProgressFeed>;
  if (feed.schema !== 1 || typeof feed.observedAt !== 'string' || !Number.isFinite(Date.parse(feed.observedAt)) ||
      !isManualCollectionStats(feed.stats) || !feed.stats.processing?.pageLedger ||
      typeof feed.indexAsset !== 'string' || !/^assets\/manual-page-ledger-[a-f0-9]{64}\.json$/.test(feed.indexAsset)) return false;
  const total = feed.stats.wholePhysicalPages + feed.stats.splitPhysicalPages;
  const specifications = feed.specifications;
  const ledger = feed.stats.processing.pageLedger;
  return !!feed.independent && count(feed.independent.pages) && feed.independent.pages <= total &&
    count(feed.independent.candidates) && !!feed.granular && count(feed.granular.pages) &&
    feed.granular.pages <= total && count(feed.granular.sentences) && count(feed.granular.terms) &&
    (specifications === undefined || !!specifications &&
      count(specifications.tablePages) && specifications.tablePages <= total &&
      count(specifications.valueCells) && specifications.tablePages <= specifications.valueCells &&
      count(specifications.scopedReviewGroups) && specifications.scopedReviewGroups <= specifications.valueCells) &&
    count(feed.confirmedBlankPages) && feed.confirmedBlankPages <= ledger.pagesAwaitingRecognition &&
    (feed.confirmedFooterOnlyPages === undefined ||
      count(feed.confirmedFooterOnlyPages) && feed.confirmedFooterOnlyPages + feed.confirmedBlankPages <= ledger.pagesAwaitingRecognition) &&
    (feed.confirmedDuplicatePages === undefined ||
      count(feed.confirmedDuplicatePages) && feed.confirmedDuplicatePages <= total - feed.confirmedBlankPages) &&
    (feed.confirmedSharedContentPages === undefined ||
      count(feed.confirmedSharedContentPages) && feed.confirmedSharedContentPages <= ledger.pagesWithCandidates) &&
    (feed.fullySplitPages === undefined ||
      count(feed.fullySplitPages) &&
      feed.fullySplitPages <= Math.min(total, ledger.pagesWithDraftCitations + ledger.pagesWithFormalCitations));
}

export function liveManualIndexUrl(feed: ManualProgressFeed | undefined): string | undefined {
  return feed && new URL(feed.indexAsset, ARTIFACTS).href;
}

export function useLiveManualProgress(enabled: boolean, baseline: ManualCollectionStats | undefined) {
  const [feed, setFeed] = useState(() => latestFeed);
  const baselineTime = baseline?.processing?.pageLedger?.observedAt;
  const baselinePages = baseline && baseline.wholePhysicalPages + baseline.splitPhysicalPages;
  const baselineBooks = baseline && baseline.wholeManuals + baseline.completeSplitManuals;

  useEffect(() => {
    if (!enabled || baselinePages === undefined || baselineBooks === undefined) return;
    let current: AbortController | undefined;
    let active = true;
    async function refresh() {
      if (document.hidden || current) return;
      const controller = new AbortController();
      current = controller;
      const deadline = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetch(`${ARTIFACTS}knowledge-progress.json?t=${Date.now()}`, {
          signal: controller.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        });
        if (!response.ok) return;
        const next: unknown = await response.json();
        if (!active || !isFeed(next)) return;
        if (next.stats.wholePhysicalPages + next.stats.splitPhysicalPages !== baselinePages ||
            next.stats.wholeManuals + next.stats.completeSplitManuals !== baselineBooks) return;
        const incoming = Date.parse(next.observedAt);
        if (baselineTime && incoming < Date.parse(baselineTime)) return;
        const prior = latestFeed;
        if (!prior || prior.stats.wholePhysicalPages + prior.stats.splitPhysicalPages !== baselinePages ||
            prior.stats.wholeManuals + prior.stats.completeSplitManuals !== baselineBooks ||
            Date.parse(prior.observedAt) < incoming) latestFeed = next;
        setFeed(latestFeed);
      } catch {
        // Keep the most recent validated counts when the feed is unavailable.
      } finally {
        window.clearTimeout(deadline);
        if (current === controller) current = undefined;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_INTERVAL);
    const onVisible = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      current?.abort();
    };
  }, [enabled, baselinePages, baselineBooks, baselineTime]);
  if (!enabled || !feed || (baselineTime && Date.parse(feed.observedAt) < Date.parse(baselineTime)) ||
      feed.stats.wholePhysicalPages + feed.stats.splitPhysicalPages !== baselinePages ||
      feed.stats.wholeManuals + feed.stats.completeSplitManuals !== baselineBooks) return undefined;
  return feed;
}
