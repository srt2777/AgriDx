import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useKnowledgeCatalog } from '@/hooks/useKnowledgeCatalog';
import { requestJson, requestResponse } from '@/lib/api-client';
import { graphReadDeadline, type GraphTransfer } from '@/features/knowledge/graph-transfer';
import { readPointStream } from '@/features/knowledge/point-stream';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import { announceGraphRevision, fetchPreviewRevision, previewManifest, readDisplayPoints } from '@/features/knowledge/view-assets';
import { isGraphRevision, isNewerView, sameRevision, type GraphRevision } from '@shared/knowledge-view';
import { useUiCopy } from '@/ui/useUiCopy';
import { prepareCloudSpace, rankedGroups } from './cloud-space';
import { pointPage, scanPoints, resolvePoint, type PointColumns, type PointHits, type PointIndex } from '@/features/knowledge/point-index';
import { LibraryCard } from './KnowledgeLibraryBrowser';
import { createKnowledgePointCloud, type CloudPose } from './knowledge-point-cloud';
import { ArrowUpRight, Focus, Hand, Maximize2, Minimize2, Minus, Pause, Play, Plus, RotateCcw, ScanLine, Search, VideoOff, X } from 'lucide-react';
import { useCloudControls } from './useCloudControls';
import { trackingArea } from './hand-focus';
import './knowledge-graph-3d.css';

const groupKey = (group: PointColumns) => group.collection + '/' + group.label;
const PAGE_SIZE = 10;

// Search in short slices. Preserve the next animation / hand input frame
// even for a query that matches nothing across the whole archive.
function usePointSearch(groups: PointColumns[] | undefined, needle: string, page: number) {
  const query = useMemo(() => ({ groups, needle, stamp: Symbol() }), [groups, needle]);
  const [completed, setCompleted] = useState<{ stamp: symbol; hits: PointHits }>();
  useEffect(() => {
    if (!query.groups || !query.needle) return;
    const cursor = scanPoints(query.groups, query.needle);
    function advance() {
      const until = performance.now() + 5;
      do {
        const step = cursor.next();
        if (step.done) {
          setCompleted({ stamp: query.stamp, hits: step.value });
          return;
        }
      } while (performance.now() < until);
      timer = window.setTimeout(advance, 0);
    }
    let timer = window.setTimeout(advance, 80);
    return () => window.clearTimeout(timer);
  }, [query]);
  if (!groups || completed?.stamp !== query.stamp) return;
  const last = Math.max(0, Math.ceil(completed.hits.total / PAGE_SIZE) - 1);
  const active = Math.min(last, page);
  return { ...pointPage(groups, completed.hits, active, PAGE_SIZE), active };
}
const REVISION_INTERVAL = 15_000;
const graphSize = (n: number) => n < 104_858
  ? Math.ceil(n / 1024).toLocaleString() + ' KiB' : (n / 1_048_576).toFixed(1) + ' MiB';

function usePoints() {
  const [data, setData] = useState<PointIndex>();
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState<GraphTransfer | { rows: number; total: number }>();
  const [attempt, setAttempt] = useState(0);
  const displayed = useRef<{ revision: GraphRevision; points: PointIndex } | undefined>(undefined);
  useEffect(() => {
    let pending: AbortController | undefined;
    let active = true;
    let useBundled = !attempt && !displayed.current;
    async function refresh() {
      if (pending || document.hidden) return;
      const controller = new AbortController();
      const { signal } = controller;
      pending = controller;
      const deadline = graphReadDeadline(controller);
      try {
        const previous = displayed.current;
        const bundled = previewManifest();
        let next: PointIndex;
        let target: GraphRevision;
        const transfer = (download: GraphTransfer) => {
          deadline.advance();
          if (!previous && active && !signal.aborted) setReading(download);
        };
        const progress = (rows: number) => {
          deadline.advance();
          if (!previous && active && !signal.aborted) setReading({ rows, total: target.archivedEntries + target.learningEntries });
        };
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
          next = await readDisplayPoints(manifest, signal, previous?.points, progress, transfer);
        } else {
          const version = await requestJson('/api/knowledge/graph-version', { signal, cache: 'no-store' });
          if (!isGraphRevision(version)) throw new Error('Invalid knowledge revision');
          if (previous && sameRevision(version, previous.revision) && version.snapshotSha256 && version.kbVersion) {
            if (active) setFailed(false);
            return;
          }
          target = version;
          const response = await requestResponse('/api/knowledge/graph-points', { signal, cache: 'no-cache' });
          next = await readPointStream(response, target, signal, previous?.points, progress);
        }
        if (!active || signal.aborted) return;
        displayed.current = { revision: target, points: next };
        setData(next);
        if (previous || (bundled && target !== bundled)) announceGraphRevision(target);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = undefined;
        deadline.stop();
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
  return { data, failed, reading, retry: () => {
    setReading(undefined);
    setFailed(false);
    setAttempt(value => value + 1);
  } };
}

function PointDetail({ id, lang, graph }: { id: string; lang: string; graph: PointIndex }) {
  const { t } = useUiCopy(lang);
  const query = new URLSearchParams({ entry: id });
  const { catalog, loading, failed, retry } = useKnowledgeCatalog(query.toString(), true, graph);
  const sameSource = catalog?.kbVersion === graph.kbVersion && catalog?.snapshotSha256 === graph.snapshotSha256;
  const entry = sameSource ? catalog?.library?.entries.find(item => item.entryId === id) : undefined;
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
  const { data, failed, reading, retry } = usePoints();
  const [params, setParams] = useSearchParams();
  const collection = params.get('pointsCollection') ?? params.get('graphCollection');
  const filter = collection === 'archive' || collection === 'learning' ? collection : 'all';
  const pointId = params.get('point') ?? '';
  const detail = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  // Expand the same canvas into the browser's top layer. This also works
  // in embedded views where the Fullscreen API can silently be unavailable.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!expanded || !element) return;
    const trigger = element.querySelector<HTMLButtonElement>('.cloud-expand');
    const collapse = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    element.popover = 'manual';
    element.showPopover();
    trigger?.focus({ preventScroll: true });
    document.addEventListener('keydown', collapse);
    return () => {
      document.removeEventListener('keydown', collapse);
      element.hidePopover();
      element.removeAttribute('popover');
      trigger?.focus({ preventScroll: true });
    };
  }, [expanded]);
  const select = (id: string) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (id) next.set('point', id); else next.delete('point');
      return next;
    }, { replace: true, preventScrollReset: true });
  };
  function openCard() {
    setExpanded(false);
    requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'start' }));
  }
  const groupId = params.get('pointGroup');
  const choices = useMemo(() => rankedGroups(data?.groups.filter(g => filter === 'all' || g.collection === filter) ?? []), [data, filter]);
  const focused = choices.find(group => groupKey(group) === groupId);
  const groups = useMemo(() => focused ? [focused] : data && choices, [focused, data, choices]);
  const landmarks = useRef<HTMLDivElement>(null);
  const labeled = useMemo(() => focused ? [] : choices.filter(g => g.collection === (filter === 'learning' ? 'learning' : 'archive')).slice(0, 5), [choices, focused, filter]);
  const count = groups?.reduce((total, group) => total + group.ids.length, 0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  function focusGroup(key: string) {
    setPage(0);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (key) next.set('pointGroup', key); else next.delete('pointGroup');
      next.delete('point');
      return next;
    }, { replace: true, preventScrollReset: true });
  }
  const needle = search.trim();
  const matches = usePointSearch(groups, needle, page);

  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // Recheck pending application updates when the graph unmounts, even if
  // the reader only watched the live points without interacting.
  useUpdateBlocker('/knowledge', true);
  const [graphicsFailed, setGraphicsFailed] = useState(false);
  const [renderMode, setRenderMode] = useState<'gpu' | 'canvas'>('gpu');
  const canvas = useRef<HTMLCanvasElement>(null);
  const cloud = useRef<ReturnType<typeof createKnowledgePointCloud> | undefined>(undefined);
  const motion = useRef(playing);
  const pose = useRef<CloudPose | undefined>(undefined);
  const selected = useMemo(() => pointId && groups ? resolvePoint(groups, pointId) : undefined, [groups, pointId]);
  const selection = useRef(selected);
  const { active, manual, status, hits, cursor, scale, video, outline, marker, sync, ...controls } =
    useCloudControls(canvas, cloud, select, renderMode);
  const syncControls = useEffectEvent(sync);
  const stopOnLoss = useEffectEvent(controls.stop);
  const fallback = status === 'ready' || status === 'lost' || status === 'calibrating';
  const tracked = status === 'point' || status === 'spread' || status === 'pinch' || status === 'palm';
  const cameraMessage = {
    off: '',
    starting: t('请允许浏览器使用摄像头。', 'Allow camera access in the browser.'),
    loading: t('正在加载手部识别，手可以留在画面里。', 'Loading hand tracking. Your hand can stay in view.'),
    searching: t('掌心朝向镜头，四指或五指向上，露出手腕和指尖。', 'Face your palm toward the camera with four or five fingers up. Include your wrist and fingertips.'),
    point: t('已识别手指，快速划动可旋转图谱。', 'Finger detected. Aim with your fingertip or swipe to rotate.'),
    pinch: t('双指分开停留放大，捏拢停留缩小，半开保持倍率。', 'Hold apart to zoom in, together to zoom out, halfway to hold.'),
    spread: t('已识别张手。手指分得越开，局部放得越大。', 'Open hand detected. Spread your fingers farther to zoom in.'),
    palm: t('已识别握拳。移动拳头可以转动图谱。', 'Fist detected. Move it to turn the graph.'),
    out: t('手已离开识别范围。将手移回镜头即可继续。', 'Tracking paused. Bring your hand back into view.'),
    calibrating: t('轮廓模式正在记录背景。请移开手，保持镜头不动。', 'Outline mode is sampling the background. Move your hand away and keep the camera still.'),
    ready: t('轮廓模式已就绪。伸出一根手指瞄准，张手放大。', 'Outline mode ready. Point to aim or spread to magnify.'),
    lost: t('轮廓模式未看到手。请重新校准背景或重试手部识别。', 'No outline detected. Recalibrate the background or retry tracking.'),
    blocked: t('摄像头权限受限。请在系统浏览器中打开本页，允许此站点使用摄像头后重试。', 'Camera blocked. Open this page in your browser and allow camera access for this site.'),
    unavailable: t('未能读取摄像头。可拖动图谱或使用局部放大。', 'Camera unavailable. Drag the graph or use the lens.'),
    busy: t('摄像头正忙，请关闭占用它的应用后重试。', 'Camera busy. Close other camera apps and try again.'),
  }[status];
  useEffect(() => {
    motion.current = playing;
    cloud.current?.wake();
  }, [playing]);
  useEffect(() => {
    const changed = selected && selection.current?.id !== selected.id;
    selection.current = selected;
    cloud.current?.highlight(selected?.index ?? -1);
    if (changed) cloud.current?.locate();
  }, [selected]);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => { if (preference.matches) setPlaying(false); };
    preference.addEventListener('change', onChange);
    return () => preference.removeEventListener('change', onChange);
  }, []);
  const framing = useRef('');
  const frameKey = filter + ':' + (focused ? groupKey(focused) : '');
  useEffect(() => {
    const element = canvas.current;
    if (!groups || !element) return;
    let renderer: ReturnType<typeof createKnowledgePointCloud> | undefined;
    const switchToCanvas = () => setRenderMode('canvas');
    const handleLoss = (event: Event) => {
      event.preventDefault();
      switchToCanvas();
    };
    const layout = new AbortController();
    const initialId = selection.current?.id;
    void prepareCloudSpace(groups, layout.signal).then(space => {
      if (layout.signal.aborted) return;
      renderer = createKnowledgePointCloud(element, groups, () => motion.current, renderMode, switchToCanvas, landmarks.current, space);
      const sameFrame = framing.current === frameKey;
      if (pose.current && sameFrame) renderer.restore(pose.current);
      framing.current = frameKey;
      renderer.highlight(selection.current?.index ?? -1);
      cloud.current = renderer;
      syncControls(sameFrame);
      if (selection.current && (!sameFrame || selection.current.id !== initialId)) renderer.locate();
      setGraphicsFailed(false);
    }).catch(() => {
      if (layout.signal.aborted) return;
      renderer?.dispose();
      renderer = undefined;
      cloud.current = undefined;
      if (renderMode === 'gpu') switchToCanvas();
      else { stopOnLoss(); setGraphicsFailed(true); }
    });
    element.addEventListener('webglcontextlost', handleLoss);
    return () => {
      layout.abort();
      element.removeEventListener('webglcontextlost', handleLoss);
      if (renderer) pose.current = renderer.pose();
      renderer?.dispose();
      cloud.current = undefined;
    };
  }, [groups, renderMode, frameKey]);

  return <section className="point-cloud" aria-labelledby="point-cloud-heading">
    <header className="point-cloud-heading">
      <div>
        <div className="cloud-title">
          <h1 id="point-cloud-heading">{t('知识图谱', 'Knowledge graph')}</h1>
          <span aria-live="polite"><strong data-knowledge-point-count={count} data-kb-version={data?.kbVersion} data-snapshot={data?.snapshotSha256}>
            {count?.toLocaleString() ?? '—'}</strong> {t('个知识点', 'points')}</span>
        </div>
        <p>{t('点击分组名称聚焦，点选粒子查看原文和出处。', 'Choose a group to focus. Select a point to read its source.')}</p>
      </div>
      {data && <div className="point-cloud-controls" role="group" aria-label={t('筛选知识点', 'Filter points')}>
        {([['all', t('全部', 'All')], ['archive', t('来源归档', 'Archives')], ['learning', t('通识与术语', 'Learning')]] as const).map(([key, label]) =>
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => {
            setPage(0);
            setParams(previous => {
              const next = new URLSearchParams(previous);
              next.delete('point');
              next.delete('pointGroup');
              next.delete('graphCollection');
              next.delete('graphNode');
              if (key === 'all') next.delete('pointsCollection'); else next.set('pointsCollection', key);
              return next;
            }, { replace: true, preventScrollReset: true });
          }}>{label}</button>)}
      </div>}
    </header>
    {failed && <p role="alert">{data ? t('暂时无法刷新，当前显示最近一次读取的图谱。', 'Refresh failed. Showing the last loaded graph.') : t('知识点云加载失败。', 'The point cloud failed to load.')} <button type="button" className="catalog-action" onClick={retry}>{t('重试', 'Retry')}</button></p>}
    {!data && !failed && <div className="point-cloud-stage cloud-loading">
      <div className="cloud-loading-meter">
        <i aria-hidden="true" />
        {reading && 'received' in reading ? <>
          <span role="status">{reading.received === reading.total
            ? t('正在校验图谱…', 'Verifying graph…')
            : t('正在下载图谱…', 'Downloading graph…')}</span>
          <progress aria-label={t('已下载图谱', 'Graph download')} max={reading.total ?? 1}
            value={reading.total ? reading.received : undefined} />
          <small>{graphSize(reading.received)}{reading.total && ' / ' + graphSize(reading.total)}</small>
        </> : <>
          <span role="status">{reading && reading.rows === reading.total
            ? t('正在核对目录和索引…', 'Verifying catalog and index…')
            : t('正在读取知识索引…', 'Loading the knowledge index…')}</span>
          <progress aria-label={t('已读取知识点', 'Points read')} max={reading?.total || 1} value={reading?.rows} />
          {reading && <small>{reading.rows.toLocaleString()} / {reading.total.toLocaleString()}</small>}
        </>}
      </div>
    </div>}
    {data && <>
    <div ref={panel} className="cloud-panel" onBlur={event => {
      if (expanded && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
    }}>
      <div className="cloud-field">
        <div className="point-cloud-stage" data-playing={playing} {...controls.pointerHandlers} data-renderer={renderMode} data-aiming={active || manual || undefined}>
          <canvas key={renderMode} ref={canvas} role="img" tabIndex={graphicsFailed ? -1 : 0}
            aria-label={t('知识粒子点云，可拖动旋转或点击条目', 'Knowledge particle cloud. Drag to rotate or select a point.')}
            aria-describedby="cloud-point-instructions" {...controls.handlers} />
          {!graphicsFailed && <div className="cloud-painting" aria-hidden="true">{t('正在绘制点云…', 'Drawing the point cloud…')}</div>}
          {graphicsFailed && <p role="status">{t('设备暂时无法绘制点云，仍可通过下方搜索浏览全部条目。', 'The graphics device could not draw the cloud. Search below to browse all entries.')}</p>}
          <div className="cloud-reticle" ref={cursor} aria-hidden="true" hidden><i /><b /><span className="cloud-vector" /></div>
          <output className="cloud-magnification" ref={scale} aria-live="off" hidden />
          {hits.length > 0 && <svg className="cloud-leaders" aria-hidden="true">
            {hits.map(hit => <line key={hit.id} data-collection={hit.collection}
              x1={hit.x * 100 + '%'} y1={hit.y * 100 + '%'} x2={hit.labelX * 100 + '%'} y2={hit.labelY * 100 + '%'} />)}
          </svg>}
          {hits.map((hit, i) => <Fragment key={hit.id}>
            <span className="cloud-target" data-collection={hit.collection}
              style={{ left: hit.x * 100 + '%', top: hit.y * 100 + '%' }} aria-hidden="true" />
            <span className="cloud-label" data-collection={hit.collection}
              style={{ left: hit.labelX * 100 + '%', top: hit.labelY * 100 + '%' }} aria-hidden="true">{i + 1}</span>
          </Fragment>)}
          <div className="cloud-landmarks" ref={landmarks}>
            <i className="cloud-pin" hidden aria-hidden="true" />
            {labeled.map(group => <button hidden type="button" key={groupKey(group)}
              data-group={choices.indexOf(group)}
              onClick={event => { if (controls.activateGroup(event)) focusGroup(groupKey(group)); }}>
              <span>{group.label}</span> <small>{group.ids.length.toLocaleString()}</small>
            </button>)}
          </div>
          {!active && !manual && <div className="cloud-choose">
            <select aria-label={t('聚焦品牌或主题', 'Focus on a brand or topic')} value={focused ? groupKey(focused) : ''}
              onChange={event => focusGroup(event.target.value)}>
              <option value="">{t('所有分组', 'All groups')}</option>
              {choices.map(group => <option key={groupKey(group)} value={groupKey(group)} label={focused === group ? group.label : undefined}>
                {group.label + ' · ' + group.ids.length.toLocaleString()}
              </option>)}
            </select>
            {focused && <button type="button" onClick={() => focusGroup('')} aria-label={t('退出聚焦', 'Clear group')}><X size={16} /></button>}
          </div>}
          <div className="point-cloud-legend">
            {(focused?.collection ?? filter) !== 'learning' && <span>{t('来源归档', 'Archive')}</span>}
            {(focused?.collection ?? filter) !== 'archive' && <span data-collection="learning">{t('通识与术语', 'Learning')}</span>}
          </div>
          {active && <div className="cloud-live" data-tracked={tracked || undefined} aria-hidden="true">
            {status === 'point' ? t('指尖定位', 'Point') : status === 'spread' ? t('张手放大', 'Spread')
              : status === 'pinch' ? t('双指变焦', 'Pinch') : status === 'palm' ? t('握拳旋转', 'Rotate') : fallback ? t('轮廓模式', 'Outline')
              : status === 'out' ? t('等待手势', 'Paused') : t('识别中', 'Scanning')}
          </div>}
        </div>
        <div className="cloud-bar" role="group" aria-label={t('图谱操作', 'Graph actions')}>
          <button type="button" className="cloud-hand-toggle" disabled={graphicsFailed} aria-pressed={active}
            aria-describedby="cloud-camera-note" onClick={controls.toggleCamera}>
            {active ? <VideoOff aria-hidden="true" /> : <Hand aria-hidden="true" />}{active ? t('关闭手控', 'Stop camera') : t('手势控制', 'Hand control')}</button>
          <button type="button" disabled={graphicsFailed} aria-pressed={manual} onClick={controls.toggleLens}
            aria-label={t('局部放大', 'Lens')} title={t('局部放大', 'Lens')}>
            <Focus aria-hidden="true" /><span>{t('局部放大', 'Lens')}</span></button>
          <span className="cloud-divider" aria-hidden="true" />
          <div className="cloud-tools">
            <button type="button" disabled={graphicsFailed} aria-pressed={playing} onClick={() => setPlaying(value => !value)}
              title={playing ? t('暂停动效', 'Pause motion') : t('运行动效', 'Play motion')}
              aria-label={playing ? t('暂停动效', 'Pause motion') : t('运行动效', 'Play motion')}>
              {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
            <button type="button" disabled={graphicsFailed} onClick={() => controls.zoom(.8)} aria-label={t('放大点云', 'Zoom in')} title={t('放大点云', 'Zoom in')}><Plus aria-hidden="true" /></button>
            <button type="button" disabled={graphicsFailed} onClick={() => controls.zoom(1.25)} aria-label={t('缩小点云', 'Zoom out')} title={t('缩小点云', 'Zoom out')}><Minus aria-hidden="true" /></button>
            <button type="button" disabled={graphicsFailed} onClick={controls.reset} aria-label={t('重置视角并关闭手控', 'Reset view and stop camera')} title={t('重置视角并关闭手控', 'Reset view and stop camera')}><RotateCcw aria-hidden="true" /></button>
            {typeof HTMLElement.prototype.showPopover === 'function' && <button type="button" className="cloud-expand"
              aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
              aria-label={expanded ? t('收起图谱', 'Collapse graph') : t('展开图谱', 'Expand graph')}
              title={expanded ? t('收起图谱', 'Collapse graph') : t('展开图谱', 'Expand graph')}>
              {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}</button>}
          </div>
        </div>
      </div>
      {selected && <div className="cloud-selected" data-collection={selected.collection}>
        <button type="button" disabled={active || manual || graphicsFailed} onClick={() => cloud.current?.locate()}
          aria-label={t('定位到所选知识点', 'Center selected point')} title={t('定位到所选知识点', 'Center selected point')}><Focus aria-hidden="true" /></button>
        <button type="button" className="cloud-selected-card" onClick={openCard}>
          <span aria-live="polite"><strong>{selected.title}</strong><small>{selected.label} · {selected.id}</small></span>
          <b>{t('查看原文', 'Read entry')}</b><ArrowUpRight aria-hidden="true" />
        </button>
        <button type="button" onClick={() => select('')} aria-label={t('清除所选知识点', 'Clear selection')}><X aria-hidden="true" /></button>
      </div>}
      <div className="cloud-operation" data-camera={status}>
        <div className="cloud-camera-view" data-tracked={tracked || undefined} hidden={!active}>
          <video ref={video} muted playsInline onLoadedMetadata={event => {
            // Keep the live preview and pose feedback in view on first grant.
            // Never scroll for an individual gesture or a later recognition.
            const panel = event.currentTarget.closest('.cloud-operation');
            if (panel && panel.getBoundingClientRect().bottom > window.innerHeight - 68) {
              panel.scrollIntoView({ block: 'nearest' });
            }
          }} aria-label={t('手势定位预览', 'Hand position preview')} />
          <span className="cloud-working-area" aria-hidden="true" style={{
            left: trackingArea.left * 100 + '%', top: trackingArea.top * 100 + '%',
            width: trackingArea.width * 100 + '%', height: trackingArea.height * 100 + '%',
          }} />
          <svg className="cloud-hand-outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path ref={outline} vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="cloud-finger" ref={marker} hidden />
        </div>
        <div>
          <p id="cloud-point-instructions">{active ? null : manual
            ? t('双指分开或捏拢并停留，持续变焦至 1–16 倍。松手保持，Esc 退出。', 'Hold two fingers apart or together for 1–16× zoom. Release to hold. Esc exits.')
            : t('拖动星团或品牌标注旋转，双指缩放。方向键定位，回车查看。', 'Drag the stars or a label to rotate. Pinch to zoom. Aim with arrows and open with Enter.')}
            <span role="status">{cameraMessage}</span>
          </p>
          <small id="cloud-camera-note">{active
            ? fallback
              ? t('仅检测与背景不同的轮廓。请固定镜头，使用静止背景。', 'Only changed outlines are tracked. Keep the camera and background still.')
              : t('指尖定位，拇指与食指先捏合再分开，停留可放至 16 倍。握拳转动。画面仅在本机处理。', 'Point, pinch thumb and index, then hold apart for up to 16×. Turn with a fist. Video stays on your device.')
            : t('开启手控后才请求摄像头。画面仅在本机处理，不保存、不上传。', 'Hand control asks for camera access only when enabled. No video is saved or uploaded.')}</small>
        </div>
        {active && status !== 'starting' && <div className="cloud-camera-actions">
          {fallback && <button type="button" className="cloud-recalibrate" onClick={controls.calibrate}
            disabled={status === 'calibrating'}><ScanLine aria-hidden="true" />{t('重新校准', 'Recalibrate')}</button>}
          <button type="button" onClick={fallback ? controls.recognize : controls.contours}>
            {fallback ? t('重试手部识别', 'Retry tracking') : t('切换到轮廓模式', 'Use outline mode')}
          </button>
        </div>}
        {(status === 'blocked' || status === 'unavailable') &&
          <a className="catalog-action" href={window.location.href} target="_blank" rel="noopener noreferrer">{t('在新窗口打开', 'Open in new window')}</a>}
        {!active && status !== 'off' && <button type="button" onClick={controls.stop} aria-label={t('关闭摄像头提示', 'Dismiss camera notice')}><X aria-hidden="true" /></button>}
      </div>
      {(manual || active) && <div className="cloud-reading" aria-label={t('焦点附近的知识', 'Knowledge near the focus')}>
        {hits.length ? hits.map((hit, i) =>
          <button type="button" key={hit.id} onClick={() => select(hit.id)} data-collection={hit.collection}>
            <b>{i + 1}</b><span>{hit.title}<small>{hit.label} · {hit.id}</small></span><ArrowUpRight aria-hidden="true" />
          </button>) : <p>{t('在光点上稍停，查看附近条目。', 'Hold over a point to see the nearest entries.')}</p>}
      </div>}
    </div>
    <div className="point-cloud-search">
      <label htmlFor="point-cloud-query"><Search size={17} aria-hidden="true" />
        <span className="sr-only">{t('检索知识点', 'Find a knowledge point')}</span>
        <input id="point-cloud-query" value={search} maxLength={100} type="search"
          placeholder={t('搜索知识点、条目编号、品牌或主题', 'Search by title, ID, brand or topic')} onChange={event => { setSearch(event.target.value); setPage(0); }} />
      </label>
      {needle && !matches && <p role="status">{t('正在查找知识点…', 'Searching points…')}</p>}
      {needle && matches && <><p role="status">{t(`找到 ${matches.total.toLocaleString()} 条`, `${matches.total.toLocaleString()} entries found`)}</p>
        <ul>{matches.rows.map(({ id, title, label }) => <li key={id}><button type="button" aria-pressed={pointId === id} onClick={() => {
          if (pointId === id) cloud.current?.locate(); else select(id);
          panel.current?.scrollIntoView({ block: 'nearest' });
        }}><span>{title}</span><small>{id} · {label}</small></button></li>)}</ul>
        {matches.total > PAGE_SIZE && <nav className="library-pagination" aria-label={t('知识点搜索分页', 'Point search pages')}>
          <button type="button" className="catalog-action" disabled={!matches.active} onClick={() => setPage(matches.active - 1)}>{t('上一页', 'Previous')}</button>
          <span>{matches.active + 1} / {Math.ceil(matches.total / PAGE_SIZE)}</span>
          <button type="button" className="catalog-action" disabled={(matches.active + 1) * PAGE_SIZE >= matches.total} onClick={() => setPage(matches.active + 1)}>{t('下一页', 'Next')}</button>
        </nav>}
      </>}
    </div>
    <div ref={detail}>{pointId && <PointDetail key={pointId} id={pointId} lang={lang} graph={data} />}</div>
    </>}
  </section>;
}
