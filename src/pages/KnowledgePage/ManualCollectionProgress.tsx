import { useState } from 'react';
import { MANUAL_COLLECTION_TYPES, type ManualCollectionStats } from '@shared/knowledge-catalog';

interface Props {
  stats: ManualCollectionStats;
  translate: (zh: string, en: string) => string;
  formatCount: (count: number) => string;
}

export default function ManualCollectionProgress({ stats, translate: t, formatCount }: Props) {
  const [unit, setUnit] = useState<'manuals' | 'physicalPages'>('manuals');
  const { byType, processing } = stats;
  const labels = {
    operator: t('整机使用说明书', 'Operator manuals'),
    repair: t('整机维修手册', 'Workshop manuals'),
    operatorMaintenance: t('整机维保操作手册', 'Operator and maintenance manuals'),
  };
  const unitLabel = unit === 'manuals' ? t('册', 'manuals') : t('页', 'pages');
  const largest = byType ? Math.max(1, ...MANUAL_COLLECTION_TYPES.map(type => byType[type][unit])) : 1;
  const stages = processing ? [
    [t('页级拆分', 'Page extraction'), `${formatCount(processing.preparedPages)} ${t('页', 'pages')}`],
    [t('扫描页 OCR', 'Scanned pages processed with OCR'), `${formatCount(processing.ocrPages)} ${t('页', 'pages')}`],
    [t('候选正文选段', 'Candidate passages'), `${formatCount(processing.candidateSections)} ${t('段', 'passages')}`],
    [t('候选正文按文字去重', 'Candidate passages after text deduplication'), `${formatCount(processing.distinctTextSegments)} ${t('种', 'unique passages')}`],
    [t('待审核的 Agent 验收条目', 'Agent-checked entries awaiting review'), `${formatCount(stats.reviewedDrafts)} ${t('条', 'entries')}`],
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
          const value = byType[type][unit];
          return <li key={type}>
            <div><span>{labels[type]}</span><strong>{formatCount(value)} {unitLabel}</strong></div>
            <div className="manual-type-track" aria-hidden="true"><span style={{ width: `${value / largest * 100}%` }} /></div>
          </li>;
        })}
      </ul>
    </section>}
    {processing && <section aria-labelledby="manual-progress-heading">
      <h3 id="manual-progress-heading">{t('拆分进度', 'Extraction progress')}</h3>
      <ol className="manual-progress-stages">
        {stages.map(([label, value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}
      </ol>
      <p className="manual-progress-note">{t(
        '仍在核对候选正文的机型、版次和重复事实。',
        'Model, edition, and duplicate facts in candidate passages are still being checked.',
      )}</p>
    </section>}
  </div>;
}
