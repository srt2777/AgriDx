import { hasFailedVerification } from '@shared/evidence-review';
import { useUiCopy } from '@/ui/useUiCopy';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, ChevronRight, Loader2, Orbit, SlidersHorizontal } from 'lucide-react';
import type { KnowledgeLibrary, KnowledgeOrganization, LibraryEntry, LibraryKind } from '@shared/knowledge-catalog';
import DeferredMarkdown from '@/components/DeferredMarkdown';
import { KnowledgePeek } from '@/components/CardPeek';

export function LibraryCard({ entry, lang, initiallyOpen = false }: { entry: LibraryEntry; lang: string; initiallyOpen?: boolean }) {
  const withheld = entry.collection === 'archive' && hasFailedVerification(entry.status);
  const [open, setOpen] = useState(initiallyOpen);
  const { t, format, separator } = useUiCopy(lang);
  const terminology = entry.collection === 'learning' && entry.learningKind === 'terminology';
  const category = terminology ? t('术语参考', 'Terminology reference') : entry.collection === 'learning' ? t('通识学习', 'General learning') : t('来源归档', 'Source archive');
  return <details className="evidence-entry" data-collection={entry.collection} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><BookOpen size={20} strokeWidth={1.4} /><div><h3>{withheld ? t('复核未通过 · 仅保留历史记录', 'Review failed · Historical record only') : format(entry.title)}</h3>
      <span>{entry.entryId}{separator}{category}{format(entry.entryType) !== category && <>{separator}{format(entry.entryType)}</>}</span>
    </div><KnowledgePeek kind={entry.collection === 'learning' ? 'learning' : 'archive'} caption={entry.entryType} /><ChevronRight size={18} className="evidence-toggle" /></summary>
    {open && <div className="evidence-entry-body">
      {withheld && <p className="withheld-evidence"><strong>{t('此条已暂停引用。', 'This entry has been withheld. ')}</strong>
        {t('请勿用原摘要中的数值或步骤调整车辆。', 'Do not use its original values or procedures to adjust the tractor.')}</p>}
      <dl className="evidence-provenance">
        <div><dt>{t('核验状态', 'Verification status')}</dt><dd>{entry.status}</dd></div>
        {entry.collection === 'learning' ? <>
          <div><dt>{t('学习主题', 'Learning topic')}</dt><dd>{entry.topic}</dd></div>
          <div><dt>{t('使用范围', 'Use')}</dt><dd>{terminology
            ? t('中英文术语与词表关系查阅；上位和关联词不表示部件组成、故障因果或机型适配。', 'Chinese/English vocabulary and thesaurus relationships; broader or related terms do not prove components, fault causes or model applicability.')
            : t('参与问答的原理解释与待验证分析；未逐条原厂或实车核验，不作为本机维修操作或参数依据。', 'Used in answers for general principles and tentative analysis; not individually OEM or vehicle verified, or evidence for model-specific repairs or parameters.')}</dd></div>
          {entry.guidance && <div><dt>{t('公开资料', 'Public guidance')}</dt><dd>
            <a href={entry.guidance.url} target="_blank" rel="noreferrer">{entry.guidance.title}</a>{separator}{entry.guidance.section}
          </dd></div>}
          {terminology && entry.sourceUrl && <div><dt>{t('概念来源', 'Concept source')}</dt><dd><a href={entry.sourceUrl} target="_blank" rel="noreferrer">FAO AGROVOC</a></dd></div>}
        </> : <>
          <div><dt>{t('资料来源 / 定位', 'Source / locator')}</dt><dd>{entry.sourceUrl ? <a href={entry.sourceUrl} target="_blank" rel="noreferrer">{entry.sourceId}</a> : entry.sourceId}{separator}{entry.locator}{separator}{entry.version}</dd></div>
          <div><dt>{t('适用范围', 'Applicability')}</dt><dd>{entry.scopeBoundary}</dd></div>
        </>}
      </dl>
      {withheld ? <details className="withheld-original">
        <summary>{t('查阅原摘要与复核记录', 'View the original summary and review notes')}</summary>
        <h4>{format(entry.title)}</h4>
        <div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{entry.content}</DeferredMarkdown></div>
      </details> :
        <div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{entry.content}</DeferredMarkdown></div>}
      {entry.collection === 'archive' && <div className="evidence-entry-footer"><Link className="hero-text-link" to={`/knowledge?${new URLSearchParams({ brand: entry.brand, model: entry.models[0] })}`}>
        {t('查看这份资料的机型目录', 'Open this document’s model directory')}<ChevronRight size={15} />
      </Link></div>}
    </div>}
  </details>;
}

/** A citation opens the cited card first. Search and the full progress
 * dashboard remain available in the library. No live count fetch is needed. */
export function CitationCard({ citation, library, lang, loading, failed, retry }: {
  citation: { entry: string; source: string }; library?: KnowledgeLibrary; lang: string;
  loading: boolean; failed: boolean; retry: () => void;
}) {
  const { t } = useUiCopy(lang);
  const fromCutaway = useLocation().state?.fromCutaway === true;
  const navigate = useNavigate();
  const row = library?.total === 1 && library.entries.length === 1 ? library.entries[0] : undefined;
  const exact = row?.collection === 'archive' && row.entryId === citation.entry && row.sourceId === citation.source;
  return <div className="knowledge-page">
    <div className="page-container citation-page">
      <header className="knowledge-title-row">
        <h1>{t('引用依据', 'Cited evidence')}</h1>
        <Link className="knowledge-graph-link" to="/knowledge"><BookOpen size={16} />{t('知识库', 'Library')}</Link>
      </header>
      <div className="citation-tools">
        {fromCutaway && <button type="button" onClick={() => navigate(-1)}><ArrowLeft size={16} />
          {t('返回剖面', 'Back to cutaway')}</button>}
        {exact && <Link to={'/knowledge?' + new URLSearchParams({ view: 'graph', point: row.entryId })}>
          <Orbit size={16} />{t('在图谱中定位', 'Find in graph')}</Link>}
      </div>
      {loading ? <div className="catalog-state" role="status"><Loader2 className="animate-spin" size={22} />
        <p>{t('正在读取引用的版次…', 'Opening the cited edition…')}</p></div> : failed ?
        <div className="catalog-state" role="alert"><p>{t('暂时无法读取这份资料。', 'The document is unavailable.')}</p>
          <button type="button" className="catalog-action" onClick={retry}>{t('重新加载', 'Retry')}</button></div> :
        exact ? <section className="unified-library" aria-label={t('对应条目', 'Matching entry')}>
          <LibraryCard entry={row} key={citation.source + '/' + citation.entry} lang={lang} initiallyOpen />
        </section> :
          <div className="catalog-state" role="status"><p>{t('当前知识库未找到所引版次。请核对条目和来源编号。',
            'This edition is missing from the current library. Check the entry and source IDs.')}</p>
            <code>{citation.entry} · {citation.source}</code></div>}
    </div>
  </div>;
}

export default function KnowledgeLibraryBrowser({ library, organization, filters, lang, onChange }: {
  library: KnowledgeLibrary;
  organization?: KnowledgeOrganization;
  filters: { role?: string; kind?: string; topic?: string; entryType?: string; entry?: string };
  lang: string;
  onChange: (values: { q?: string; page?: string; collection?: string; kind?: string; topic?: string; entryType?: string; role?: string }) => void;
}) {
  const { t, format, separator } = useUiCopy(lang);
  const [showFilters, setShowFilters] = useState(Boolean(filters.kind || filters.topic || filters.entryType || library.collection !== 'all'));
  const pages = Math.max(1, Math.ceil(library.total / library.pageSize));
  const kinds: { id: LibraryKind; label: string }[] = [
    { id: 'archive', label: t('来源归档', 'Source archives') },
    { id: 'general', label: t('通用原理', 'General principles') },
    { id: 'terminology', label: t('农业术语', 'Agricultural terminology') },
  ];
  const roleLabels: Record<string, string> = {
    symptom: t('现象', 'Symptom'), cause: t('原因', 'Cause'), check: t('检查', 'Check'),
    action: t('处理', 'Action'), retest: t('复检', 'Retest'),
  };
  const topics = organization?.topics.filter(topic => topic.kind === filters.kind) ?? [];
  return <section className="unified-library" aria-labelledby="unified-library-heading">
    <div className="catalog-evidence-heading library-result-heading">
      <h2 id="unified-library-heading">{library.query ? t('搜索结果', 'Search results') : t('知识目录', 'Knowledge catalog')}</h2>
      <span>{t(`${library.total.toLocaleString()} 条 · 第 ${library.page} / ${pages} 页`, `${library.total.toLocaleString()} entries · Page ${library.page} / ${pages}`)}</span>
      {organization && <button type="button" aria-expanded={showFilters} aria-controls="knowledge-filters" onClick={() => setShowFilters(value => !value)}>
        <SlidersHorizontal size={15} aria-hidden="true" />{library.collection === 'archive' ? t('来源归档', 'Archives') : library.collection === 'learning' ? t('通识学习', 'Learning') : t('筛选', 'Filters')}
      </button>}
    </div>
    {filters.role && <button type="button" className="catalog-reset" onClick={() => onChange({ role: '' })}>
      {t('清除角色筛选', 'Clear role filter')} · {roleLabels[filters.role] ?? filters.role} ×
    </button>}
    {filters.entry && <Link className="catalog-action" to="/knowledge">{t('浏览全部知识', 'Browse all entries')}</Link>}
    {organization && <div id="knowledge-filters" hidden={!showFilters} className="library-organizer" aria-label={t('按资料分类', 'Browse by collection')}>
      <label><span>{t('资料分类', 'Collection')}</span><select value={filters.kind ?? (library.collection === 'learning' ? 'learning' : '')} onChange={event => {
        const kind = event.target.value;
        onChange({ collection: kind ? kind === 'archive' ? 'archive' : 'learning' : 'all', kind: kind === 'learning' ? '' : kind, topic: '', entryType: '', role: '' });
      }}><option value="">{t('全部知识', 'All knowledge')}</option>
      <option value="learning">{t('通识学习', 'General learning')}</option>{kinds.map(({ id, label }) => <option value={id} key={id}>{label} ({organization.counts[id].toLocaleString()})</option>)}</select></label>
      {(filters.kind === 'general' || filters.kind === 'terminology') && <label><span>{t('主题', 'Topic')}</span><select value={filters.topic ?? ''} onChange={event => onChange({ topic: event.target.value })}>
        <option value="">{t('全部主题', 'All topics')}</option>{topics.map(topic => <option value={topic.name} key={topic.name}>{format(topic.name)} ({topic.count})</option>)}
      </select></label>}
      {filters.kind === 'archive' && <label><span>{t('资料类型', 'Archive type')}</span><select value={filters.entryType ?? ''} onChange={event => onChange({ entryType: event.target.value })}>
        <option value="">{t('全部类型', 'All types')}</option>{organization.archiveTypes.map(type => <option value={type.name} key={type.name}>{format(type.name)} ({type.count})</option>)}
      </select></label>}
    </div>}
    {library.entries.length ? library.entries.map(entry => <LibraryCard key={entry.entryId} entry={entry} lang={lang} initiallyOpen={Boolean(filters.entry)} />)
      : <div className="catalog-empty"><BookOpen size={25} /><p>{t('没有找到匹配条目，请更换关键词或资料类型。', 'No matching entries. Try another keyword or collection.')}</p></div>}
    <nav className="library-pagination" aria-label={t('知识目录分页', 'Knowledge library pagination')}>
      <button className="catalog-action" disabled={library.page <= 1} onClick={() => onChange({ page: String(library.page - 1) })}>{t('上一页', 'Previous')}</button>
      <span>{library.page} / {pages}</span>
      <button className="catalog-action" disabled={library.page >= pages} onClick={() => onChange({ page: String(library.page + 1) })}>{t('下一页', 'Next')}</button>
    </nav>
  </section>;
}
