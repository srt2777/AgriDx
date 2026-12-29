import { useMemo, useRef, useState, type ComponentProps } from 'react';
import { Search } from 'lucide-react';
import { useKnowledgeCatalog } from '@/hooks/useKnowledgeCatalog';
import type { CatalogEntry, CatalogSelection } from '@shared/knowledge-catalog';
import { libraryTerms, matchesMachineEvidence } from '@shared/catalog-selection';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import { useLang } from '@/hooks/useLang';
import { useUiCopy } from '@/ui/useUiCopy';
import EvidenceEntry from './EvidenceEntry';

const PAGE_SIZE = 20;

interface Props {
  entries: CatalogEntry[];
  evidence?: CatalogSelection['evidence'];
  filters: string;
  diagnosisStateFor: (entry: CatalogEntry) => ComponentProps<typeof EvidenceEntry>['diagnosisState'];
}

/** Keep machine-specific sources searchable without mounting thousands of disclosure cards. */
export default function MachineEvidenceList({ entries, filters, evidence, diagnosisStateFor }: Props) {
  const { t } = useUiCopy(useLang());
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const top = useRef<HTMLDivElement>(null);
  useUpdateBlocker('/knowledge', Boolean(draft || query || page > 1));
  const params = new URLSearchParams(filters);
  params.set('evidencePage', String(page));
  if (query) params.set('evidenceQuery', query);
  const fetchPage = Boolean(evidence && (page !== 1 || query));
  const { catalog, loading, failed, retry } = useKnowledgeCatalog(params.toString(), fetchPage);
  const selection = catalog?.selected;
  const remote = fetchPage ? selection?.evidence : evidence;
  const matches = useMemo(() => {
    if (fetchPage) return selection?.entries ?? [];
    const terms = libraryTerms(query);
    return !terms.length ? entries : entries.filter(entry => matchesMachineEvidence(entry, terms));
  }, [entries, query, fetchPage, selection]);
  const total = remote?.total ?? matches.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const active = remote?.page ?? Math.min(page, pages);
  const start = (active - 1) * PAGE_SIZE;
  const changePage = (value: number) => {
    setPage(value);
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: 'start' });
  };
  return <>
    {(evidence?.total ?? entries.length) > PAGE_SIZE && <div ref={top} className="machine-evidence-tools" tabIndex={-1}>
      <form className="library-search" onSubmit={event => { event.preventDefault(); setQuery(draft.trim()); setPage(1); }}>
        <label className="sr-only" htmlFor="machine-evidence-query">{t('搜索当前筛选范围的全部资料', 'Search all evidence in this selection')}</label>
        <input id="machine-evidence-query" type="search" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)}
          placeholder={t('搜索本机型的正文、编号或出处', 'Search this model by text, ID or source')} />
        <button type="submit" className="catalog-action"><Search size={16} />{t('搜索', 'Search')}</button>
        {(query || draft) && <button type="button" className="catalog-reset" onClick={() => {
          setDraft(''); setQuery(''); setPage(1);
        }}>{t('清除', 'Clear')}</button>}
      </form>
      <div className="catalog-evidence-heading">
        <span role="status">{loading ? t('正在检索所选机型…', 'Searching this model…') : failed ?
          t('未能读取这页资料。', 'Could not load this page.') : total
          ? t(`第 ${start + 1}–${Math.min(start + PAGE_SIZE, total)} 条，共 ${total.toLocaleString()} 条资料`,
            `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total.toLocaleString()} records`)
          : t('当前范围没有匹配资料，请更换关键词。', 'No matches in this selection. Try another search.')}</span>
        {failed && <button type="button" className="catalog-action" onClick={retry}>{t('重试', 'Retry')}</button>}
        {pages > 100 ? <form className="machine-evidence-jump" onSubmit={event => {
          event.preventDefault();
          const target = Number(new FormData(event.currentTarget).get('target'));
          if (Number.isSafeInteger(target) && target >= 1 && target <= pages) changePage(target);
        }}>
          <input key={active} type="number" name="target" min={1} max={pages} defaultValue={active}
            aria-label={t('跳至资料页', 'Go to evidence page')} required />
          <button type="submit" className="catalog-action">{t('跳转', 'Go')}</button>
        </form> : pages > 1 && <select aria-label={t('跳至资料页', 'Go to evidence page')} value={active}
          onChange={event => changePage(Number(event.target.value))}>
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>
            {t(`第 ${i + 1} / ${pages} 页`, `Page ${i + 1} / ${pages}`)}
          </option>)}
        </select>}
      </div>
    </div>}
    {(remote ? matches : matches.slice(start, start + PAGE_SIZE)).map(entry => <EvidenceEntry key={JSON.stringify([entry.entryId, entry.sourceId])}
      entry={entry} diagnosisState={diagnosisStateFor(entry)} />)}
    {pages > 1 && <nav className="library-pagination" aria-label={t('机型资料分页', 'Model evidence pagination')}>
      <button type="button" className="catalog-action" disabled={active === 1} onClick={() => changePage(active - 1)}>{t('上一页', 'Previous')}</button>
      <span>{active} / {pages}</span>
      <button type="button" className="catalog-action" disabled={active === pages} onClick={() => changePage(active + 1)}>{t('下一页', 'Next')}</button>
    </nav>}
  </>;
}
