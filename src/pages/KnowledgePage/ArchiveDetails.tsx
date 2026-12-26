import { ErrorBoundary } from 'react-error-boundary';
import type { KnowledgeCatalog, ManualCollectionStats } from '@shared/knowledge-catalog';
import type { ManualProgressFeed } from '@/hooks/useLiveManualProgress';
import { useKnowledgeSummary } from '@/hooks/useKnowledgeSummary';
import { useUiCopy } from '@/ui/useUiCopy';
import { catalogDistributions } from '@/features/knowledge/catalog-distributions';
import CatalogDistributions from './CatalogDistributions';
import ManualCollectionProgress from './ManualCollectionProgress';

interface Props {
  catalog: KnowledgeCatalog | null;
  collectionStats?: ManualCollectionStats;
  archivedEntries?: number;
  liveProgress?: ManualProgressFeed;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  lang: string;
  params: URLSearchParams;
  formatCount: (value: number) => string;
}

export default function ArchiveDetails({ catalog, collectionStats, archivedEntries, liveProgress, loading, failed, retry, lang, params, formatCount }: Props) {
  const { t } = useUiCopy(lang);
  const summary = useKnowledgeSummary(catalog?.totals.entries);
  const { literatureCount, researchCount } = summary;
  const distributions = catalog ? catalogDistributions(catalog) : { roles: null, risk: null };
  const archiveStats = [
    [collectionStats && collectionStats.wholeManuals + collectionStats.completeSplitManuals, t('已核验手册（册）', 'Verified manuals')],
    [collectionStats && collectionStats.wholePhysicalPages + collectionStats.splitPhysicalPages, t('已收集原件（页）', 'Collected PDF pages')],
    [archivedEntries, t('全库正式归档（条）', 'Published entries across the archive')],
    [collectionStats?.reviewedDrafts, t('本轮已验证待入库（条）', 'Checked entries awaiting publication in this batch')],
  ] as const;
  return <>
    <section className="manual-collection-overview" aria-labelledby="manual-collection-heading">
      <h2 id="manual-collection-heading">{t('拖拉机手册与知识条目', 'Tractor manuals and knowledge')}</h2>
      <div className="catalog-stats manual-collection-stats" aria-live="polite">
        {archiveStats.map(([value, label]) => <div key={label}><strong>{value === undefined ? '—' : formatCount(value)}</strong><span>{label}</span></div>)}
      </div>
      {collectionStats?.processing && <p>{t(
        '原件先按页拆分，再从正文逐项提取可独立检索的知识。每条核对机型、适用条件和原页，完成去重、Agent 检索验证和审核后发布。',
        'Original manuals are first split into pages, then into individually searchable facts. Model, applicability, and source pages are checked before deduplication, Agent retrieval tests, review, and publication.',
      )}</p>}
      {collectionStats && <p>{t(
        `手册与待入库数据清点于 ${collectionStats.asOf}，含齐套分卷 ${formatCount(collectionStats.completeSplitManuals)} 册。全库正式归档数读取当前发布索引。`,
        `Manual and review counts as of ${collectionStats.asOf}, including ${formatCount(collectionStats.completeSplitManuals)} complete multi-volume manuals. The archive total comes from the current published index.`,
      )}</p>}
      {collectionStats && (collectionStats.byType || collectionStats.processing) &&
        <ManualCollectionProgress stats={collectionStats} live={liveProgress} translate={t} formatCount={formatCount} />}
    </section>
    <div className="catalog-stats" aria-live="polite">
      {[
        [summary.total, t('归档与学习记录（不含书目）', 'Archive and learning records excluding bibliography')],
        [researchCount, t('正文研究知识（非维修规程）', 'Research notes, not repair procedures')],
        [literatureCount, t('农业文献（未核验全文）', 'Literature metadata, full text unverified')],
        [catalog?.totals.entries, t('归档与学习条目', 'Archive and learning entries')],
        [catalog?.totals.learningEntries, t('通识学习', 'General learning entries')],
        [catalog?.totals.models, t('型号 / 系列目录', 'Model / series directories')],
      ].map(([value, label]) => <div key={String(label)}><strong>{typeof value === 'number' ? value.toLocaleString() : '—'}</strong><span>{label}</span></div>)}
    </div>

    {summary.failed && <p role="status">{t('文献统计读取失败，暂不显示合计。', 'Literature count unavailable; total is not shown.')} <button type="button" onClick={summary.retry}>{t('重试统计', 'Retry counts')}</button></p>}
    <ErrorBoundary fallback={<p role="alert">{t('分布图加载失败，请刷新后重试。目录仍可继续浏览。', 'Distribution charts failed to load. Refresh to retry; the catalog remains available.')}</p>}>
      <CatalogDistributions {...distributions} loading={loading} failed={failed} retry={retry} lang={lang} params={params} />
    </ErrorBoundary>
  </>;
}
