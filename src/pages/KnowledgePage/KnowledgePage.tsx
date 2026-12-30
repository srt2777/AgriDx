import { manualReferenceQuestion } from '@shared/manual-reference';
import { useUiCopy } from '@/ui/useUiCopy';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, Files, Orbit, Tractor, Loader2, Search, TriangleAlert } from 'lucide-react';
import ModelDirectory from './ModelDirectory';
import KnowledgeGraph from './KnowledgeGraph';
import MachineEvidenceList from './MachineEvidenceList';
import CommonFrameworkBrowser from './CommonFrameworkBrowser';
import KnowledgeLibraryBrowser, { CitationCard } from './KnowledgeLibraryBrowser';
import { directCitation } from '@shared/catalog-selection';
import { useLang } from '@/hooks/useLang';
import { useKnowledgeCatalog } from '@/hooks/useKnowledgeCatalog';
import { liveManualIndexUrl, useLiveManualProgress } from '@/hooks/useLiveManualProgress';
import type { CatalogEntry } from '@shared/knowledge-catalog';
import { CATALOG_FILTER_KEYS } from '@shared/knowledge-catalog';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { lazy, Suspense, useState, useEffect } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import collectedManuals from '../../../知识库/整理后的知识库/农用拖拉机知识库/采集记录/拖拉机手册清点.json';
import knowledgeVersion from '../../../知识库/整理后的知识库/农用拖拉机知识库/kb-version.json';
import '@/control-glass.css';
import './catalog-distributions.css';
import './knowledge-organize.css';

const LiteratureBrowser = lazy(() => import('./LiteratureBrowser'));
const ArchiveDetails = lazy(() => import('./ArchiveDetails'));
const ManualPageLookup = lazy(() => import('./ManualPageLookup'));
const INFORMATION_TYPES = new Set(['资料索引', '资料核验', '机型资料', '资料缺口', '系统适用边界']);
const BUNDLED_COUNTS = typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__
  ? { manualCollection: collectedManuals, archivedEntries: knowledgeVersion.counts.archive }
  : undefined;
const MANUAL_ARCHIVE_TARGET = 500_000;

export default function KnowledgePage() {
  const lang = useLang();
  const { t, format, separator } = useUiCopy(lang);
  const [params, setParams] = useSearchParams();
  const literatureView = params.get('view') === 'literature';
  const graphView = params.get('view') === 'graph';
  const machineView = !literatureView && !graphView && (params.get('view') === 'machine' || ['brand', 'model', 'component', 'part', 'symptom', 'configuration', 'driveConfiguration', 'emissionStage'].some(key => params.has(key)));
  const manualView = params.get('view') === 'manuals' && !machineView;
  const libraryView = !literatureView && !graphView && !machineView && !manualView;
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => { setDetailsOpen(false); }, [params]);
  const filters = ['brand', 'model', 'component', 'part'] as const;
  const query = new URLSearchParams();
  CATALOG_FILTER_KEYS.forEach(key => { const value = params.get(key); if (value) query.set(key, value); });
  if (libraryView) query.set('collection', params.get('collection') || 'all');
  else ['collection', 'kind', 'topic', 'entryType', 'entry', 'q', 'page'].forEach(key => query.delete(key));
  // The evidence list owns paging inside a model. Never carry a page or a
  // phrase into another model, component or library search.
  query.delete('evidenceQuery');
  if (machineView && query.has('model')) query.set('evidencePage', '1');
  else query.delete('evidencePage');
  if (literatureView) { for (const key of [...query.keys()]) query.delete(key); }
  const { catalog, loading, failed, retry } = useKnowledgeCatalog(query.toString(), !graphView && !literatureView && (!manualView || detailsOpen || !BUNDLED_COUNTS));
  const bundledCollection = catalog?.manualCollection ?? BUNDLED_COUNTS?.manualCollection;
  const citation = libraryView && directCitation(Object.fromEntries(query));
  const liveProgress = useLiveManualProgress(Boolean(BUNDLED_COUNTS) && !citation && (libraryView || manualView), bundledCollection);
  if (citation) return <CitationCard {...{ citation, lang, loading, failed, retry }} library={catalog?.library} />;
  const collectionStats = liveProgress?.stats ?? bundledCollection;
  const formatCount = (value: number) => value.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');
  const archivedEntries = catalog?.totals.archivedEntries ?? BUNDLED_COUNTS?.archivedEntries;
  const webManuals = (catalog ? catalog.kbVersion === knowledgeVersion.kb_version : !!BUNDLED_COUNTS)
    ? knowledgeVersion.counts : undefined;
  const manualCount = collectionStats && collectionStats.wholeManuals + collectionStats.completeSplitManuals;
  const pageCount = collectionStats && collectionStats.wholePhysicalPages + collectionStats.splitPhysicalPages;
  const keyword = params.get('q') ?? '';
  const updateLibrary = (values: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    next.delete('entry');
    for (const [key, value] of Object.entries(values)) { if (value) next.set(key, value); else next.delete(key); }
    setParams(next);
  };
  const activeView = graphView ? 'graph' : machineView ? 'machine' : manualView ? 'manuals' : literatureView ? 'literature' : 'all';
  const brand = catalog?.brands.find(item => item.id === params.get('brand'));
  const model = brand?.models.find(item => item.id === params.get('model'));
  const component = model?.components.find(item => item.id === params.get('component'));
  const part = component?.parts.find(item => item.id === params.get('part'));
  const selected = catalog?.selected;
  const updateFilter = (key: typeof filters[number], value: string) => {
    const next = new URLSearchParams(params);
    next.set('view', 'machine');
    const index = filters.indexOf(key);
    filters.slice(index).forEach(item => next.delete(item));
    if (key === 'brand' || key === 'model') ['configuration', 'driveConfiguration', 'emissionStage'].forEach(item => next.delete(item));
    if (value) next.set(key, value);
    setParams(next);
  };
  const configuration = ['configuration', 'driveConfiguration', 'emissionStage']
    .map(key => params.get(key)).filter(Boolean).join(' ');
  const machineState = (entry?: CatalogEntry) => ({
    machineType: model?.machineType === '待核实' ? '' : model?.machineType,
    brand: brand?.name,
    model: model?.scope === 'exact' ? model.name : '',
    question: entry ? (
      (model?.scope === 'exact' && manualReferenceQuestion(entry, lang, configuration)) ||
      [t(`关于${brand?.name || ''}${model?.name || ''}的“${entry.title}”，${INFORMATION_TYPES.has(entry.entryType) ? '请说明资料来源、适用范围与需要补充核实的信息。' : '请结合适用资料说明故障表现、排查顺序及处置策略。'}${model?.scope !== 'exact' ? '完整型号与配置待确认，请先提示我需要补充哪些信息。' : ''}`, `For ${brand?.name || ''} ${model?.name || ''}: ${entry.title}. ${INFORMATION_TYPES.has(entry.entryType) ? 'Explain the source, applicability and information that needs verification.' : 'Explain symptoms, troubleshooting and action from applicable sources.'}${model?.scope !== 'exact' ? ' The complete model and configuration need confirmation; ask me what is missing first.' : ''}`), configuration].filter(Boolean).join(' ')
    ) : '',
  });
  const scopeLabel = model?.scope === 'exact' ? t('具体型号目录 · 配置仍需核对', 'Specific-model directory · check configuration') : model?.scope === 'series' ? t('系列资料 · 不等同于全部型号', 'Series documents · not every individual model') : t('完整型号待核实', 'Complete model needs verification');

  const tabs = [
    ['all', Search, t('知识检索', 'Search')], ['machine', Tractor, t('机型资料', 'Models')],
    ['manuals', BookOpen, t('手册查页', 'Manuals')], ['literature', Files, t('农业文献', 'Literature')],
    ['graph', Orbit, t('知识图谱', 'Graph')],
  ] as const;
  const browse = (id: string) => setParams(id === 'all' ? { collection: 'all' } : { view: id });
  return <div className={`knowledge-page ${graphView ? 'knowledge-workbench-page' : ''}`}>
    <div className="page-container">
      {!graphView && <header className="knowledge-title-row">
        <h1 data-shared-target="knowledge">{t('知识库', 'Knowledge base')}</h1>
        <Link className="knowledge-graph-link" to="/knowledge?view=graph"><Orbit size={17} aria-hidden="true" />{t('知识图谱', 'Knowledge graph')}</Link>
      </header>}
      {libraryView && <form className="library-search knowledge-search" role="search" key={keyword} onSubmit={event => {
        event.preventDefault();
        updateLibrary({ q: String(new FormData(event.currentTarget).get('q') ?? '').trim() });
      }}>
        <label className="sr-only" htmlFor="library-query">{t('搜索知识正文、标题或编号', 'Search knowledge text, titles or IDs')}</label>
        <Search size={19} aria-hidden="true" />
        <input id="library-query" name="q" type="search" maxLength={100} defaultValue={keyword}
          placeholder={t('机型、故障现象或故障码', 'Model, symptom or code')} />
        {keyword && <button type="button" className="knowledge-clear" onClick={() => updateLibrary({ q: '' })}>{t('清除', 'Clear')}</button>}
        <button type="submit">{t('搜索', 'Search')}</button>
      </form>}
      <nav className="library-collections" aria-label={t('知识浏览方式', 'Knowledge browsing mode')}>
        {tabs.filter(([id]) => graphView || id !== 'graph').map(([id, Icon, label]) => <button key={id} type="button" aria-pressed={id === activeView}
          onClick={() => browse(id)}><Icon size={16} aria-hidden="true" />{label}</button>)}
        {graphView && <>
          <Link className="library-trail" to="/knowledge"><BookOpen size={16} aria-hidden="true" />{t('知识库', 'Library')}<ChevronRight size={14} aria-hidden="true" /></Link>
          <select aria-label={t('切换知识视图', 'Change knowledge view')} value={activeView} onChange={event => browse(event.target.value)}>
            {tabs.map(([id, , label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </>}
      </nav>

      {manualView && <ErrorBoundary fallback={<p role="alert">{t('手册查页加载失败，请刷新重试。', 'Unable to load page lookup. Refresh to retry.')}</p>}>
        <Suspense fallback={<p role="status">{t('正在打开手册查页…', 'Opening manual lookup…')}</p>}>
          <ManualPageLookup translate={t} formatCount={formatCount} liveIndex={liveManualIndexUrl(liveProgress)} />
        </Suspense>
      </ErrorBoundary>}

      {(libraryView || manualView) && <section className="archive-overview" aria-label={t('归档进度', 'Archive progress')}>
        <dl className="archive-totals" aria-live="polite">
          <div><dt>{t('PDF 手册', 'PDF manuals')}</dt>
            <dd><strong key={manualCount}>{manualCount !== undefined ? formatCount(manualCount) : '—'}</strong>{t(' 册', '')}</dd></div>
          <div><dt>{t('原件页数', 'PDF pages')}</dt>
            <dd><strong key={pageCount}>{pageCount !== undefined ? formatCount(pageCount) : '—'}</strong>{t(' 页', '')}</dd></div>
          <div><dt>{t('正式归档', 'Published')}</dt>
            <dd><strong key={archivedEntries}>{archivedEntries === undefined ? '—' : formatCount(archivedEntries)}</strong>{t(' 条', '')}</dd></div>
        </dl>
        {webManuals && webManuals.electronic_manuals > 0 && <p className="archive-online-manuals">
          {t(
            '电子手册 ' + formatCount(webManuals.electronic_manuals) + ' 册 · 已核对 ' + formatCount(webManuals.electronic_chapters) + ' 个章节链接',
            formatCount(webManuals.electronic_manuals) + ' online manuals · ' + formatCount(webManuals.electronic_chapters) + ' verified chapter links',
          )}
        </p>}
        <div className="archive-summary-actions">
          {archivedEntries !== undefined && <div className="manual-archive-goal">
            <span id="manual-archive-goal-label">{t(`目标 ${MANUAL_ARCHIVE_TARGET / 10000} 万条`, `Target ${MANUAL_ARCHIVE_TARGET / 1000}k`)}</span>
            <progress aria-labelledby="manual-archive-goal-label" value={Math.min(archivedEntries, MANUAL_ARCHIVE_TARGET)} max={MANUAL_ARCHIVE_TARGET} />
            <strong>{(archivedEntries * 100 / MANUAL_ARCHIVE_TARGET).toFixed(1)}%</strong>
          </div>}
          <button type="button" aria-expanded={detailsOpen} aria-controls="archive-details" onClick={() => setDetailsOpen(value => !value)}>
            {detailsOpen ? t('收起数据', 'Hide details') : t('详细数据', 'Details')}<ChevronDown size={15} aria-hidden="true" />
          </button>
        </div>
        <div id="archive-details" hidden={!detailsOpen}>
          {detailsOpen && <ErrorBoundary fallback={<p role="alert">{t('详细数据加载失败，请刷新重试。', 'Unable to load details. Refresh to retry.')}</p>}>
            <Suspense fallback={<p role="status">{t('正在读取详细数据…', 'Loading details…')}</p>}>
              <ArchiveDetails {...{ catalog, collectionStats, archivedEntries, liveProgress, loading, failed, retry, lang, params, formatCount }} />
            </Suspense>
          </ErrorBoundary>}
        </div>
      </section>}

      {literatureView && <ErrorBoundary fallback={<p role="alert">文献检索暂时不可用，请刷新重试。</p>}><Suspense fallback={<p role="status">正在加载文献检索…</p>}><LiteratureBrowser /></Suspense></ErrorBoundary>}

      {graphView && <KnowledgeGraph lang={lang} />}

      {!loading && !failed && libraryView && catalog?.library && <KnowledgeLibraryBrowser library={catalog.library} organization={catalog.organization}
        filters={{ role: params.get('role') ?? undefined, kind: params.get('kind') ?? (params.get('collection') === 'archive' ? 'archive' : undefined), topic: params.get('topic') ?? undefined, entryType: params.get('entryType') ?? undefined, entry: params.get('entry') ?? undefined }} lang={lang} onChange={updateLibrary} />}

      {machineView && <section className="catalog-filter-section" aria-labelledby="catalog-select-heading">
        <LiquidGlass variant="regular" className="catalog-browser catalog-filter-glass" contentClassName="catalog-filter-content">
        <div className="catalog-browser-top"><h2 id="catalog-select-heading"><Search size={18} />{t('找到你的农机', 'Find your machine')}</h2><button onClick={() => setParams({ view: 'machine' })} className="catalog-reset">{t('重置选择', 'Reset selection')}</button></div>
        <div className="catalog-selectors">
          <label><span>01 {t('品牌', 'Brand')}</span><select aria-label={t('知识浏览品牌', 'Knowledge brand')} value={brand?.id || ''} onChange={event => updateFilter('brand', event.target.value)} disabled={loading}><option value="">{t('选择品牌', 'Choose a brand')}</option>{catalog?.brands.map(item => <option key={item.id} value={item.id}>{item.name}{separator}{item.entryCount}{t(' 条', ' entries')}</option>)}</select></label>
          <label><span>02 {t('型号 / 系列', 'Model / series')}</span><select aria-label={t('知识浏览型号', 'Knowledge model')} value={model?.id || ''} onChange={event => updateFilter('model', event.target.value)} disabled={!brand || loading}><option value="">{t('选择型号或系列', 'Choose & check scope')}</option>{brand?.models.map(item => <option key={item.id} value={item.id}>{item.name}{item.scope === 'series' ? t('（系列）', ' (series)') : item.scope === 'pending' ? t('（待核实）', ' (unconfirmed)') : ''}</option>)}</select></label>
          <label><span>03 {t('组件', 'Component')}</span><select aria-label={t('知识浏览组件', 'Knowledge component')} value={component?.id || ''} onChange={event => updateFilter('component', event.target.value)} disabled={!model || loading}><option value="">{t('全部组件', 'All components')}</option>{model?.components.map(item => <option key={item.id} value={item.id}>{item.name}{separator}{item.entryCount ? t(`${item.entryCount} 条`, `${item.entryCount} entries`) : t('待补资料', 'Missing evidence')}</option>)}</select></label>
          <label><span>04 {t('零部件', 'Part')}</span><select aria-label={t('知识浏览零部件', 'Knowledge part')} value={part?.id || ''} onChange={event => updateFilter('part', event.target.value)} disabled={!component || !component.parts.length || loading}><option value="">{component && !component.parts.length ? t('待细分零部件', 'Parts not yet identified') : t('全部零部件', 'All identified parts')}</option>{component?.parts.map(item => <option key={item.id} value={item.id}>{item.name}{separator}{item.entryCount}{t(' 条', ' entries')}</option>)}</select></label>
        </div>
        {model && <div className="catalog-selectors common-conditions">
          {[
            ['configuration', t('驾驶室 / 防翻架', 'CAB / ROPS'), [['CAB', 'CAB'], ['ROPS', 'ROPS']]],
            ['driveConfiguration', t('驱动配置', 'Drive configuration'), [['2WD', t('两驱', '2WD')], ['4WD', t('四驱', '4WD')]]],
            ['emissionStage', t('排放阶段', 'Emission stage'), [['国三', t('国三', 'China III')], ['国四', t('国四', 'China IV')]]],
          ].map(([key, label, choices]) => <label key={String(key)}><span>{String(label)}</span><select aria-label={String(label)}
            value={params.get(String(key)) || ''} onChange={event => {
              const next = new URLSearchParams(params);
              if (event.target.value) next.set(String(key), event.target.value); else next.delete(String(key));
              setParams(next);
            }} disabled={loading}><option value="">{t('待确认', 'Unconfirmed')}</option>
              {(choices as string[][]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>)}
        </div>}
        </LiquidGlass>
      </section>}

      {machineView && !loading && !failed && catalog?.common && <details className="directory-fold"
        key={params.get('symptom') || 'common'} open={!!params.get('symptom')}>
        <summary><BookOpen size={17} aria-hidden="true" />{t('按症状查找相关系统', 'Find a system by symptom')}<ChevronDown size={16} aria-hidden="true" /></summary>
        <CommonFrameworkBrowser framework={catalog.common} lang={lang}
        diagnosisState={{ ...machineState(), configurationText: configuration }} onSymptomChange={id => {
          const next = new URLSearchParams(params);
          next.set('view', 'machine');
          next.delete('component'); next.delete('part');
          if (id) next.set('symptom', id); else next.delete('symptom');
          setParams(next);
        }} />
      </details>}

      {machineView && brand && !model && !loading && !failed &&
        <ModelDirectory key={brand.id} brand={brand} select={id => updateFilter('model', id)} />}

      {!graphView && loading && <div className="catalog-state" role="status"><Loader2 className="animate-spin" size={24} /><p>{t('读取适用资料与覆盖范围…', 'Loading documents and coverage…')}</p><div className="catalog-skeleton" aria-hidden="true"><span /><span /><span /></div></div>}
      {!graphView && !literatureView && failed && <div className="catalog-state" role="alert"><TriangleAlert size={26} /><h2>{t('暂时无法读取知识目录', 'Knowledge catalog is unavailable')}</h2><p>{t('目录未加载，不展示推测的数量或故障策略。请重试。', 'No catalog is loaded, so no estimated counts or strategies are shown. Please retry.')}</p><button onClick={retry} className="catalog-action">{t('重新加载', 'Retry')}</button></div>}

      {machineView && !loading && !failed && !brand && <section className="catalog-onboarding"><div><BookOpen size={30} strokeWidth={1.3} /><h2>{t('先选品牌，再确认完整机型。', 'Choose a brand, then confirm the machine.')}</h2><p>{t('从故障表现向下查部件，也可以从零部件资料向上理解影响。系列资料、型号未确认资料与具体型号分别显示，来源没有明确的关系会保留缺口。', 'Trace symptoms down to components, or explore part evidence to understand higher-level effects. Series, unconfirmed and specific-model documents stay distinct; unsupported relationships remain gaps.')}</p></div><div className="catalog-brand-pills">{catalog?.brands.map(item => <button onClick={() => updateFilter('brand', item.id)} key={item.id}>{item.name}<ChevronRight size={15} /></button>)}</div></section>}

      {machineView && !loading && !failed && model && <>
        <section className="catalog-selection-heading"><div><div className="catalog-breadcrumb">{[brand?.name, model.name, component?.name, part?.name].filter(Boolean).map((name, index) => <span key={`${name}-${index}`}>{index > 0 && <ChevronRight size={13} />}{name}</span>)}</div><h2>{part?.name || component?.name || model.name}<span className={`scope-badge ${model.scope === 'exact' ? 'scope-specific' : ''}`}>{scopeLabel}</span></h2><p>{t('型号与配置必须与现场铭牌核对；机型目录存在，不等于零部件及整机性能已全覆盖。', 'Check the full model and configuration against the machine plate. A directory does not imply complete part or whole-machine coverage.')}</p></div><Link to="/chat" state={machineState()} className="catalog-action">{model.scope === 'exact' ? t('带机型去诊断', 'Diagnose this model') : t('带品牌去诊断', 'Diagnose this brand')}<ArrowRight size={16} /></Link></section>

        <details className="directory-fold" key={component?.id ?? 'coverage'} open={!component}>
          <summary><Tractor size={17} aria-hidden="true" />{t('查看各系统资料', 'View system coverage')}<ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="component-coverage" aria-label={t('组件资料覆盖', 'Component coverage')}>{model.components.map(item => <button key={item.id} onClick={() => updateFilter('component', component?.id === item.id ? '' : item.id)} aria-pressed={component?.id === item.id} className={`${component?.id === item.id ? 'selected' : ''} ${item.entryCount === 0 ? 'coverage-gap' : ''}`}><span>{item.entryCount ? <Check size={15} /> : <TriangleAlert size={15} />}{item.name}</span><strong>{item.entryCount ? t(`${item.entryCount} 条资料`, `${item.entryCount} entries`) : t('待补资料', 'Missing evidence')}</strong><small>{t(`维护/故障 ${item.faultCount} · 已定位 ${item.parts.length} 类零部件`, `${item.faultCount} maintenance/fault · ${item.parts.length} identified part types`)}</small>{item.unresolvedPartCount > 0 && <small>{t(`${item.unresolvedPartCount} 条尚未明确零部件`, `${item.unresolvedPartCount} entries do not identify a part`)}</small>}</button>)}</div>
        </details>

        {selected?.gaps.length ? <details className="directory-fold catalog-gaps" key={query.toString()}>
          <summary><TriangleAlert size={17} aria-hidden="true" />
            {t(`当前范围有 ${selected.gaps.length} 项资料待补`, `${selected.gaps.length} gaps in this selection`)}
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <ul>{selected.gaps.map(gap => <li key={gap}>{gap}</li>)}</ul>
        </details> : null}

        <section className="catalog-evidence" aria-labelledby="catalog-evidence-heading"><div className="catalog-evidence-heading"><h2 id="catalog-evidence-heading">{selected?.evidence && selected.evidence.total > selected.entries.length ? t('机型资料', 'Model evidence') : selected?.entries.length && selected.entries.every(entry => INFORMATION_TYPES.has(entry.entryType)) ? t('资料状态与适用范围', 'Document status & applicability') : t('故障、维护与安全资料', 'Fault, maintenance & safety evidence')}</h2><span>{t('按原始资料呈现 · 保留适用边界', 'From archived documents · scope preserved')}</span></div>
          {selected?.entries.length ? <MachineEvidenceList key={query.toString()} entries={selected.entries} evidence={selected.evidence} filters={query.toString()} diagnosisStateFor={machineState} /> : <div className="catalog-empty"><BookOpen size={25} /><p>{t('这一层级暂无已归档资料，请换一个组件或零部件查看。', 'No archived evidence at this level. Try another component or part.')}</p></div>}
        </section>
      </>}

      {!graphView && <aside className="catalog-boundaries"><details className="catalog-applicability"><summary>{t('资料适用范围', 'Applicability')}</summary><div className="section-eyebrow">{t('覆盖可以核对', 'COVERAGE CAN BE CHECKED')}</div><h2>{t('先标清缺口，再谈覆盖。', 'Name the gaps before claiming coverage.')}</h2><p>{t('总量分别包含来源归档、通识与文献记录。文献元数据不等于已读全文，也不等于已核验的维修知识或机型覆盖。', 'Counts distinguish archives, learning notes and literature records. Bibliographic metadata is not verified full text, repair evidence or model coverage.')}</p>{catalog?.limitations.length ? <ul>{catalog.limitations.map(limit => <li key={limit}>{limit}</li>)}</ul> : null}</details></aside>}
    </div>
  </div>;
}
