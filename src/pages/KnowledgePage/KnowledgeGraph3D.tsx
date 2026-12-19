import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useKnowledgeCatalog } from '@/hooks/useKnowledgeCatalog';
import { requestJson } from '@/lib/api-client';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import { announceGraphRevision, fetchPreviewRevision, previewManifest, readPreviewPoints } from '@/features/knowledge/view-assets';
import { checkedPoints, isGraphRevision, isNewerView, sameRevision, type GraphRevision } from '@shared/knowledge-view';
import { useUiCopy } from '@/ui/useUiCopy';
import type { KnowledgePoints } from '@shared/knowledge-points';
import { LibraryCard } from './KnowledgeLibraryBrowser';
import { createKnowledgePointCloud } from './knowledge-point-cloud';
import './knowledge-graph-3d.css';

const PAGE_SIZE = 10;
const REVISION_INTERVAL = 15_000;
const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
function usePoints() {
  const [data, setData] = useState<KnowledgePoints>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const displayed = useRef<GraphRevision | undefined>(undefined);
  useEffect(() => {
    let pending: AbortController | undefined;
    let active = true;
    let useBundled = !attempt && !displayed.current;
    async function refresh() {
      if (pending || document.hidden) return;
      const controller = new AbortController();
      const { signal } = controller;
      pending = controller;
      const timeout = window.setTimeout(() => controller.abort(), 45_000);
      try {
        const previous = displayed.current;
        const bundled = previewManifest();
        let next: KnowledgePoints;
        let target: GraphRevision;
        if (bundled) {
          // The initial pointer travels with the application. Later probes only read
          // the tiny manifest. Never replace active data with an older CDN copy.
          const candidate = useBundled ? bundled : await fetchPreviewRevision(signal);
          useBundled = false;
          if (previous && !isNewerView(bundled, candidate)) {
            if (active) setFailed(false);
            return;
          }
          const manifest = isNewerView(bundled, candidate) ? candidate : bundled;
          target = manifest;
          next = await readPreviewPoints(manifest, signal);
        } else {
          const version = await requestJson('/api/knowledge/graph-version', { signal, cache: 'no-store' });
          if (!isGraphRevision(version)) throw new Error('Invalid knowledge revision');
          if (previous && sameRevision(version, previous) && version.snapshotSha256 && version.kbVersion) {
            if (active) setFailed(false);
            return;
          }
          target = version;
          next = checkedPoints(await requestJson('/api/knowledge/graph-points', { signal, cache: 'no-cache' }), target);
        }
        if (!active || signal.aborted) return;
        displayed.current = target;
        setData(next);
        if (previous || (bundled && target !== bundled)) announceGraphRevision(target);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = undefined;
        window.clearTimeout(timeout);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), REVISION_INTERVAL);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      pending?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [attempt]);
  return { data, failed, retry: () => setAttempt(value => value + 1) };
}

function PointDetail({ id, lang, graph }: { id: string; lang: string; graph: KnowledgePoints }) {
  const { t } = useUiCopy(lang);
  const query = new URLSearchParams({ entry: id });
  const { catalog, loading, failed, retry } = useKnowledgeCatalog(query.toString());
  const sameSource = catalog?.kbVersion === graph.kbVersion && catalog?.snapshotSha256 === graph.snapshotSha256;
  const entry = sameSource ? catalog?.library?.entries[0] : undefined;
  return <section className="point-cloud-detail" aria-label={t('所选知识条目', 'Selected knowledge entry')}>
    {loading && <p role="status">{t('正在读取知识条目…', 'Loading knowledge entry…')}</p>}
    {failed && <p role="alert">{t('知识条目加载失败。', 'Could not load the knowledge entry.')} <button type="button" className="catalog-action" onClick={retry}>{t('重试', 'Retry')}</button></p>}
    {entry && <><LibraryCard entry={entry} lang={lang} initiallyOpen />
      <Link className="catalog-action" to={`/knowledge?${query}`}>{t('在知识库中打开', 'Open in the knowledge base')}</Link></>}
    {catalog && !sameSource && <p role="status">{t('正在同步知识版本，暂不展示不同版本的出处。', 'Waiting for evidence from the same graph version.')}</p>}
    {!loading && !failed && sameSource && !entry && <p role="status">{t('此条目已不在当前索引中。', 'This entry is no longer in the current index.')}</p>}
  </section>;
}

export default function KnowledgeGraph3D({ lang }: { lang: string }) {
  const { t } = useUiCopy(lang);
  const { data, failed, retry } = usePoints();
  const [params, setParams] = useSearchParams();
  const collection = params.get('pointsCollection') ?? params.get('graphCollection');
  const filter = collection === 'archive' || collection === 'learning' ? collection : 'all';
  const pointId = params.get('point') ?? '';
  const detail = useRef<HTMLDivElement>(null);
  const select = (id: string) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('point', id);
      return next;
    }, { replace: true, preventScrollReset: true });
    requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'nearest' }));
  };
  const groups = useMemo(() => data?.groups.filter(group => filter !== 'archive' && filter !== 'learning' || group.collection === filter), [data, filter]);
  const count = groups?.reduce((total, group) => total + group.entries.length, 0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const needle = normalize(search.trim());
  const matches = useMemo(() => {
    if (!needle || !groups) return { total: 0, rows: [] };
    const rows: { id: string; title: string; label: string }[] = [];
    let total = 0;
    for (const group of groups) {
      const groupMatches = normalize(group.label).includes(needle);
      for (const [id, title] of group.entries) {
        if (!groupMatches && !normalize(id).includes(needle) && !normalize(title).includes(needle)) continue;
        if (total >= page * PAGE_SIZE && rows.length < PAGE_SIZE) rows.push({ id, title, label: group.label });
        total++;
      }
    }
    return { total, rows };
  }, [groups, needle, page]);

  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // Recheck pending application updates when the graph unmounts, even if
  // the reader only watched the live points without interacting.
  useUpdateBlocker('/knowledge', true);
  const [graphicsFailed, setGraphicsFailed] = useState(false);
  const [renderMode, setRenderMode] = useState<'gpu' | 'canvas'>('gpu');
  const canvas = useRef<HTMLCanvasElement>(null);
  const cloud = useRef<ReturnType<typeof createKnowledgePointCloud> | undefined>(undefined);
  const motion = useRef(playing);
  const selection = useRef(pointId);
  const drag = useRef<{ x: number; y: number; distance: number; pointer: number } | undefined>(undefined);
  useEffect(() => {
    motion.current = playing;
    cloud.current?.wake();
  }, [playing]);
  useEffect(() => {
    selection.current = pointId;
    cloud.current?.highlight(pointId);
  }, [pointId]);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => { if (preference.matches) setPlaying(false); };
    preference.addEventListener('change', onChange);
    return () => preference.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    const element = canvas.current;
    if (!groups || !element) return;
    let renderer: ReturnType<typeof createKnowledgePointCloud> | undefined;
    const switchToCanvas = () => setRenderMode('canvas');
    const handleLoss = (event: Event) => {
      event.preventDefault();
      switchToCanvas();
    };
    try {
      renderer = createKnowledgePointCloud(element, groups, () => motion.current, renderMode);
      renderer.highlight(selection.current);
      cloud.current = renderer;
      setGraphicsFailed(false);
    } catch {
      cloud.current = undefined;
      if (renderMode === 'gpu') switchToCanvas();
      else setGraphicsFailed(true);
    }
    element.addEventListener('webglcontextlost', handleLoss);
    return () => {
      element.removeEventListener('webglcontextlost', handleLoss);
      renderer?.dispose();
      cloud.current = undefined;
    };
  }, [groups, renderMode]);

  return <section className="point-cloud" aria-labelledby="point-cloud-heading">
    <header className="point-cloud-heading">
      <div><h1 id="point-cloud-heading">{t('知识图谱', 'Knowledge graph')}</h1><p>{t('每个光点对应一条知识。点击光点，或按标题、条目编号查找原文和出处。', 'Each point represents one entry. Select a point or search by title or ID to see the text and source.')}</p></div>
      <div aria-live="polite"><strong data-knowledge-point-count={count} data-kb-version={data?.kbVersion} data-snapshot={data?.snapshotSha256}>{count?.toLocaleString() ?? '—'}</strong> {t('个知识点', 'knowledge points')}</div>
    </header>
    {failed && <p role="alert">{data ? t('暂时无法刷新，当前显示最近一次读取的图谱。', 'Refresh failed. Showing the last loaded graph.') : t('知识点云加载失败。', 'The point cloud failed to load.')} <button type="button" className="catalog-action" onClick={retry}>{t('重试', 'Retry')}</button></p>}
    {!data && !failed && <p role="status">{t('正在读取知识索引…', 'Loading the knowledge index…')}</p>}
    {data && <><div className="point-cloud-controls" role="group" aria-label={t('点云显示控制', 'Point cloud controls')}>
      {([['all', t('全部知识', 'All entries')], ['archive', t('来源归档', 'Source archives')], ['learning', t('通识与术语', 'Learning and terminology')]] as const).map(([key, label]) =>
        <button key={key} type="button" aria-pressed={filter === key} onClick={() => {
          setPage(0);
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.delete('point');
            next.delete('graphCollection');
            next.delete('graphNode');
            if (key === 'all') next.delete('pointsCollection'); else next.set('pointsCollection', key);
            return next;
          }, { replace: true, preventScrollReset: true });
        }}>{label}</button>)}
      <button type="button" disabled={graphicsFailed} aria-pressed={playing} onClick={() => setPlaying(value => !value)}>{playing ? t('暂停动效', 'Pause motion') : t('运行动效', 'Play motion')}</button>
      <button type="button" disabled={graphicsFailed} onClick={() => cloud.current?.zoom(.8)} aria-label={t('放大点云', 'Zoom in')}>+</button>
      <button type="button" disabled={graphicsFailed} onClick={() => cloud.current?.zoom(1.25)} aria-label={t('缩小点云', 'Zoom out')}>−</button>
    </div>
    <div className="point-cloud-stage">
      <canvas key={renderMode} ref={canvas} role="img" aria-label={t('知识粒子点云，可拖动旋转或点击条目', 'Knowledge particle cloud; drag to rotate or click a point')}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          drag.current = { x: event.clientX, y: event.clientY, distance: 0, pointer: event.pointerId };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const gesture = drag.current;
          if (!gesture || gesture.pointer !== event.pointerId) return;
          const dx = event.clientX - gesture.x;
          const dy = event.clientY - gesture.y;
          gesture.distance += Math.abs(dx) + Math.abs(dy);
          gesture.x = event.clientX;
          gesture.y = event.clientY;
          if (gesture.distance > 5) cloud.current?.rotate(dx * .008, dy * .008);
        }}
        onPointerUp={event => {
          const gesture = drag.current;
          if (!gesture || gesture.pointer !== event.pointerId) return;
          drag.current = undefined;
          if (gesture.distance <= 5) {
            const id = cloud.current?.pick(event.clientX, event.clientY);
            if (id) select(id);
          }
        }}
        onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) drag.current = undefined; }} />
      {graphicsFailed && <p role="status">{t('设备暂时无法绘制点云，仍可通过下方搜索浏览全部条目。', 'The graphics device could not draw the cloud. Search below to browse all entries.')}</p>}
      <div className="point-cloud-legend">
        {filter !== 'learning' && <span>{t('来源归档', 'Source archives')}</span>}
        {filter !== 'archive' && <span data-collection="learning">{t('通识与术语', 'Learning and terminology')}</span>}
      </div>
    </div>
    <div className="point-cloud-search">
      <label htmlFor="point-cloud-query">{t('检索知识点', 'Find a knowledge point')}</label>
      <input id="point-cloud-query" value={search} maxLength={100} type="search" placeholder={t('标题、编号、品牌或主题', 'Title, ID, brand or topic')} onChange={event => { setSearch(event.target.value); setPage(0); }} />
      {needle && <><p role="status">{t(`找到 ${matches.total.toLocaleString()} 条`, `${matches.total.toLocaleString()} entries found`)}</p>
        <ul>{matches.rows.map(({ id, title, label }) => <li key={id}><button type="button" aria-pressed={pointId === id} onClick={() => select(id)}><span>{title}</span><small>{id} · {label}</small></button></li>)}</ul>
        {matches.total > PAGE_SIZE && <nav className="library-pagination" aria-label={t('知识点搜索分页', 'Point search pages')}>
          <button type="button" className="catalog-action" disabled={!page} onClick={() => setPage(value => value - 1)}>{t('上一页', 'Previous')}</button>
          <span>{page + 1} / {Math.ceil(matches.total / PAGE_SIZE)}</span>
          <button type="button" className="catalog-action" disabled={(page + 1) * PAGE_SIZE >= matches.total} onClick={() => setPage(value => value + 1)}>{t('下一页', 'Next')}</button>
        </nav>}
      </>}
    </div>
    <div ref={detail}>{pointId && <PointDetail key={pointId} id={pointId} lang={lang} graph={data} />}</div>
    </>}
  </section>;
}
