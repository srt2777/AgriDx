import { useState } from 'react';
import { matchingPageTotals } from '@shared/manual-page-ledger';
import { MANUAL_COLLECTION_TYPES, type ManualCollectionStats } from '@shared/knowledge-catalog';
import type { ManualProgressFeed } from '@/hooks/useLiveManualProgress';

interface Props {
  stats: ManualCollectionStats;
  live?: ManualProgressFeed;
  translate: (zh: string, en: string) => string;
  formatCount: (count: number) => string;
}

export default function ManualCollectionProgress({ stats, live, translate: t, formatCount }: Props) {
  const [unit, setUnit] = useState<'manuals' | 'physicalPages'>('manuals');
  const { byType, processing } = stats;
  const labels = {
    operator: t('整机使用说明书', 'Operator manuals'),
    repair: t('整机维修手册', 'Workshop manuals'),
    operatorMaintenance: t('整机维保操作手册', 'Operator and maintenance manuals'),
    installation: t('附件安装与产品改进说明', 'Attachment and product improvement instructions'),
  };
  const unitLabel = unit === 'manuals' ? t('册', 'manuals') : t('页', 'pages');
  const largest = byType ? Math.max(1, ...MANUAL_COLLECTION_TYPES.map(type => byType[type]?.[unit] ?? 0)) : 1;
  const ledger = processing?.pageLedger;
  const pages = (count: number) => `${formatCount(count)} ${t('页', 'pages')}`;
  const reviewed = live ?? matchingPageTotals(stats, typeof __AGRIDX_PAGE_TOTALS__ === 'undefined'
    ? undefined : __AGRIDX_PAGE_TOTALS__);
  const blankPages = reviewed?.confirmedBlankPages ?? 0;
  const footerOnlyPages = reviewed?.confirmedFooterOnlyPages ?? 0;
  const coverage = ledger ? [
    { label: t('已有正式知识引用', 'Pages cited by published entries'), count: ledger.pagesWithFormalCitations },
    ...(reviewed?.fullySplitPages === undefined ? [] : [
      { label: t('已通过全页拆分验收', 'Pages with verified extraction'), count: reviewed.fullySplitPages },
    ]),
  ] : [];
  const stages = processing ? [
    [t('已登记物理页', 'PDF pages recorded'), pages(processing.preparedPages)],
    ...(ledger ? [
      [t('已提取候选正文', 'Pages with extracted text'), pages(ledger.pagesWithCandidates)],
      [t('待识别图文', 'Pages awaiting image and text recognition'), pages(ledger.pagesAwaitingRecognition - blankPages - footerOnlyPages)],
      ...(blankPages ? [[t('已确认空白', 'Confirmed blank pages'), pages(blankPages)]] : []),
      ...(footerOnlyPages ? [[t('仅有页边标记', 'Pages with only running marks'), pages(footerOnlyPages)]] : []),
      [t('待修正文字层', 'Pages needing text correction'), pages(ledger.pagesAwaitingTextRepair)],
      [t('已有待审知识引用', 'Pages cited by draft entries'), pages(ledger.pagesWithDraftCitations)],
    ] : [
      [t('候选正文选段', 'Candidate passages'), `${formatCount(processing.candidateSections)} ${t('段', 'passages')}`],
      [t('候选正文按文字去重', 'Candidate passages after text deduplication'), `${formatCount(processing.distinctTextSegments)} ${t('种', 'unique passages')}`],
    ]),
    [t('扫描页已产出 OCR 文字', 'Scanned pages with OCR output'), pages(processing.ocrPages)],
    ...(live ? [
      [t('已初筛独立知识点', 'Pages screened for individual facts'), pages(live.independent.pages)],
      [t('初筛独立知识点', 'Candidate facts identified'), `${formatCount(live.independent.candidates)} ${t('个', 'candidates')}`],
      [t('已初筛单句与术语', 'Pages screened for sentences and terms'), pages(live.granular.pages)],
      [t('单句候选', 'Candidate sentences'), `${formatCount(live.granular.sentences)} ${t('句', 'sentences')}`],
      [t('专有名词候选', 'Candidate technical terms'), `${formatCount(live.granular.terms)} ${t('个', 'terms')}`],
      ...(live.specifications ? [
        [t('已定位规格表的页', 'Pages with located specification tables'), pages(live.specifications.tablePages)],
        [t('规格表候选值与配置', 'Candidate specification cells'), `${formatCount(live.specifications.valueCells)} ${t('项', 'cells')}`],
        [t('按机型与条件归并的规格组', 'Grouped specification candidates'), `${formatCount(live.specifications.scopedReviewGroups)} ${t('组', 'groups')}`],
      ] : []),
    ] : []),
    ...(reviewed ? [
      ...(reviewed.confirmedDuplicatePages === undefined ? [] : [[t('已确认重复页', 'Confirmed duplicate pages'), pages(reviewed.confirmedDuplicatePages)]]),
      ...(reviewed.confirmedSharedContentPages === undefined ? [] :
        [[t('跨手册共用内容已核对', 'Shared pages verified across manuals'), pages(reviewed.confirmedSharedContentPages)]]),
    ] : []),
    [t('通过 Agent 验收待入库', 'Agent-checked entries awaiting archive'), `${formatCount(stats.reviewedDrafts)} ${t('条', 'entries')}`],
  ] : [];

  return <div className="manual-progress-panels">
    {byType && <section aria-labelledby="manual-types-heading">
      <div className="manual-progress-heading">
        <h3 id="manual-types-heading">{t('手册分类', 'Manual types')}</h3>
        <div role="group" aria-label={t('统计单位', 'Counting unit')} className="manual-progress-toggle">
          <button type="button" aria-pressed={unit === 'manuals'} onClick={() => setUnit('manuals')}>{t('册数', 'Manuals')}</button>
          <button type="button" aria-pressed={unit === 'physicalPages'} onClick={() => setUnit('physicalPages')}>{t('页数', 'Pages')}</button>
        </div>
      </div>
      <ul className="manual-type-bars" aria-live="polite">
        {MANUAL_COLLECTION_TYPES.map(type => {
          const value = byType[type]?.[unit];
          if (value === undefined) return null;
          return <li key={type}>
            <div><span>{labels[type]}</span><strong>{formatCount(value)} {unitLabel}</strong></div>
            <div className="manual-type-track" aria-hidden="true"><span style={{ width: `${value / largest * 100}%` }} /></div>
          </li>;
        })}
      </ul>
    </section>}
    {processing && <section aria-labelledby="manual-progress-heading">
      <h3 id="manual-progress-heading">{t('拆分进度', 'Extraction progress')}</h3>
      {processing.preparedPages > 0 && coverage.map(({ label, count }) => {
        const percent = (count * 100 / processing.preparedPages).toFixed(2) + '%';
        return <div className="manual-page-coverage" key={label}>
          <div><span>{label}</span><strong>{pages(count)} · {percent}</strong></div>
          <progress aria-label={label} max={processing.preparedPages} value={count}
            aria-valuetext={`${pages(count)} / ${pages(processing.preparedPages)}`} />
        </div>;
      })}
      <ol className="manual-progress-stages">
        {stages.map(([label, value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}
      </ol>
      <p className="manual-progress-note">{t(
        '覆盖率按原件物理页计算。同一页可支持多条知识，也可能还有内容未拆分。只有整页核对完成才计入全页验收。初筛候选不计入正式归档。',
        'Coverage counts physical pages. A cited page may support several entries and still need further extraction. Only fully checked pages count as verified. Screened candidates do not count as published entries.',
      )}</p>
      {live?.specifications && <p className="manual-progress-note">{t(
        '规格表候选保留原表行列、机型和脚注，按这些条件归并重复项，再与原图核对。',
        'Specification candidates retain their original rows, model columns, and notes. Matching items are grouped for visual verification.',
      )}</p>}
      {ledger && <p className="manual-progress-note">
        {live ? t('进度同步于', 'Progress synced') : t('随站点保存的台账', 'Bundled ledger')} <time dateTime={live?.observedAt ?? ledger.observedAt}>
          {new Intl.DateTimeFormat(t('zh-CN', 'en-GB'), {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai',
          }).format(new Date(live?.observedAt ?? ledger.observedAt))}
        </time> {t('上海时间', 'Shanghai time')}
      </p>}
    </section>}
  </div>;
}
