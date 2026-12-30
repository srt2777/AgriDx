import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBoundary } from 'react-error-boundary';
import { Camera, Download, Focus, Image as Picture, LampCeiling, Layers3, Maximize2, Minimize2, Moon, Pause, Play, Route, Sun, Upload, X } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { useSceneDeadline } from '@/hooks/useSceneDeadline';
import DeferredScene from '@/components/DeferredScene';
import { PREMIUM_MOTION_ENABLED } from '@/components/motion/flag';
import { TiltCard } from '@/components/motion/TiltCard';
import { MorphingPanel } from '@/components/motion/MorphingPanel';
import { sectionLink } from '@/features/sections/route';
import SectionLink from '@/features/sections/SectionLink';
import { DetailNotice, DetailSwitch } from '@/features/inspection/DetailSwitch';
import { inspectionPath, useInspectionDetail } from '@/features/inspection/detail';
import ProductRender from '@/features/campus-equipment/ProductRender';
import PartsPreviewFallback, { PartsPoster } from './PartsPreviewFallback';
import PartKnowledge from './PartKnowledge';
import { publicAsset } from '@/lib/public-asset';
import { probeWebGL } from '@/lib/webgl';
import { useLang } from '@/hooks/useLang';
import { useIsMobile } from '@/hooks/use-mobile';
import { modelLog, partListIndex, partOutlines, recordStudioEvent, restorePartFocus } from './parts-interaction';
import { drawStructureWatermark, focusSimulationDetails, type SimulationTarget } from './parts-simulation';
import { visualSets } from './parts-motion';
import { STUDIO_LIGHTS, STUDIO_PRESENTATIONS, type StudioLight, type StudioPresentation } from '@/components/studio-schematic';
import PartsTractorScene from './PartsTractorScene';
import { partTitle, resolveSelection, selectionForPart, type CatalogPart, type PartsModelId } from './parts-catalog';
import { faultList, partExample } from './part-faults';
import { orderedParts, type studioEntry, PARTS_MODEL_ORDER, PARTS_SHOWCASE, T70_WALKTHROUGH } from './parts-models';
import '../tractor-viewer.css';
import './parts-studio.css';

const PartTelemetry = lazy(() => import('./PartTelemetry'));

function TelemetryLoadState({ lang, failed = false }: { lang: 'zh' | 'en'; failed?: boolean }) {
  return <section className="telemetry-panel" data-source="simulated" aria-live="polite">
    <header className="telemetry-header"><strong className="telemetry-badge">{lang === 'zh' ? '仿真数据' : 'Simulated data'}</strong></header>
    <p role={failed ? 'alert' : 'status'}>{lang === 'zh' ? (failed ? '监测面板载入失败。' : '监测面板加载中…') : (failed ? 'Monitoring panel failed to load.' : 'Loading monitoring panel…')}</p>
    {failed && <button type="button" onClick={() => window.location.reload()}>{lang === 'zh' ? '刷新页面重试' : 'Reload page to retry'}</button>}
  </section>;
}

export default function PartsStudio({ onImport, entry }: {
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  entry: ReturnType<typeof studioEntry>;
}) {
  const lang = useLang();
  const reduced = useReducedMotion() === true;
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [supported, setSupported] = useState(probeWebGL);
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<string | null>(entry.selection);
  const [focusRequest, setFocusRequest] = useState(selection ? 1 : 0);
  const mobile = useIsMobile();
  const [coarse] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  const [outlineChoice, setOutlineChoice] = useState<boolean | null>(null);
  const outline = partOutlines(mobile, coarse, outlineChoice);
  const [listOnly, setListOnly] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const listId = useId();
  const drawerId = useId();
  const [explode, setExplode] = useState(0);
  const [modelId, setModelId] = useState<PartsModelId>(entry.model);
  const [enlarged, setEnlarged] = useState(false);
  const [picture, setPicture] = useState(false);
  const { level, fine: requested, recovered, choose: setLevel, recover } = useInspectionDetail('t70');
  const fine = modelId === 't70' && requested;
  const [engine, setEngine] = useState<'closed' | 'running' | 'paused'>('closed');
  const cutaway = engine !== 'closed' && modelId === 'diesel';
  const engineRunning = cutaway && engine === 'running' && !reduced;
  const [engineSpeed, setEngineSpeed] = useState(2);
  const [light, setLight] = useState<StudioLight>('studio');
  const [display, setPresentation] = useState<StudioPresentation>('solid');
  const [revealed, setRevealed] = useState<string | null>(() => {
    const initial = resolveSelection(entry.selection, entry.model);
    return initial && visualSets(entry.model).internal.has(initial.node.partId) ? entry.selection : null;
  });
  const [faultPartId, setFaultPartId] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<SimulationTarget | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [detailStep, setDetailStep] = useState<'overview' | 'faults' | 'log'>('overview');
  const spec = PARTS_SHOWCASE[modelId];
  const [log, setLog] = useState(() => modelLog('工坊就绪 · ' + spec.titleZh, 'Studio ready · ' + spec.titleEn));
  const modelUrl = publicAsset(fine ? inspectionPath('t70') : spec.file);
  const parts = orderedParts(modelId);
  const resolved = resolveSelection(selection, modelId);
  // A first visit to a concealed part should reveal the component itself.
  // An explicit request for the solid view still wins, even for the same part.
  const presentation = display === 'solid' && selection && selection === revealed &&
    !cutaway && !faultPartId && !explode ? 'isolate' : display;
  const example = resolved ? partExample(resolved.node.partId, modelId) : null;
  const language = lang === 'zh' ? 'zh' : 'en';
  const faultNode = faultPartId ? parts.find(part => part.partId === faultPartId) : undefined;
  const faultLabel = faultNode ? partTitle(faultNode, language, modelId) : null;
  const activeSimulation = simulation?.modelId === modelId && simulation.selection === selection ? simulation : null;

  // A button can update before a demand-rendered canvas. Enable capture only
  // after this exact selection, lighting and camera request has been painted.
  const view = useMemo(() => ({
    selection: cutaway ? selectionForPart('engine', 'diesel') : selection,
    focusRequest, outline, explode, engineCutaway: cutaway, engineRunning,
    engineSpeed, presentation, light, faultPartId, simulationPartId: activeSimulation?.partId ?? null,
    reduced, modelId,
  }), [selection, cutaway, focusRequest, outline, explode, engineRunning, engineSpeed, presentation, light,
    faultPartId, activeSimulation?.partId, reduced, modelId]);
  const [rendered, setRendered] = useState<typeof view | null>(null);

  const pushLog = useCallback((zh: string, en: string) => {
    setLog(previous => recordStudioEvent(previous, zh, en));
  }, []);

  const onReady = useCallback(() => {
    setRendered(view);
    setError('');
  }, [view]);
  const lighter = useCallback(() => {
    if (!fine || !recover()) return false;
    setRendered(null);
    setSceneAttempt(n => n + 1);
    return true;
  }, [fine, recover]);
  const onError = useCallback((message: string) => { if (!lighter()) setError(message); }, [lighter]);
  const onLost = useCallback(() => { if (!lighter()) setLost(true); }, [lighter]);

  function choose(name: string | null, fromCanvas = false) {
    if (cutaway && name !== selectionForPart('engine', 'diesel')) closeCutaway();
    setSimulation(null);
    setFaultPartId(null);
    const item = resolveSelection(name, modelId);
    setRevealed(item && visualSets(modelId).internal.has(item.node.partId) ? name : null);
    if (name) {
      returnFocus.current = !fromCanvas && panelRef.current?.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      setFocusRequest(value => value + 1);
    }
    setSelection(name);
    setDetailStep('overview');
    if (!name) return;
    if (!item) return;
    const title = partTitle(item.node, 'zh', modelId);
    pushLog(`点选 · ${title}`, `Selected · ${partTitle(item.node, 'en', modelId)}`);
  }
  function selectedListButton(name = selection ?? '') {
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-selection]') ?? []);
    return buttons.find(button => button.dataset.selection === name) ?? buttons[0] ?? null;
  }
  function showParts() {
    const button = selectedListButton();
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'nearest' });
  }
  function bringAssemblyIntoView(clickCount: number) {
    // Below the canvas a tap can select a part without showing its effect.
    // Keep the list in place for keyboard & assistive activation, and never
    // move it when the preview is a static illustration.
    if (!clickCount || staticView) return;
    window.requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const box = viewport.getBoundingClientRect();
      if (box.top < 52 || box.bottom > window.innerHeight) {
        const card = viewport.closest<HTMLElement>('.parts-stage-card');
        const top = card?.querySelector('.parts-topbar')?.getBoundingClientRect().height ?? 0;
        const anchor = card && top + box.height + 205 <= window.innerHeight ? card : viewport;
        anchor.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
      }
    });
  }
  function closeDetails() {
    const fallback = selectedListButton(resolved?.parent ? `group:${resolved.parent.name}` : selection ?? '');
    const preferred = returnFocus.current;
    choose(null);
    window.requestAnimationFrame(() => restorePartFocus(preferred, fallback));
  }
  function navigateParts(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button')).filter(button => !button.disabled);
    const index = partListIndex(buttons.indexOf(document.activeElement as HTMLButtonElement), buttons.length, event.key);
    if (index === null) return;
    event.preventDefault();
    buttons[index]?.focus();
  }
  function switchModel(next: PartsModelId) {
    if (next === modelId) return;
    const item = PARTS_SHOWCASE[next];
    setPicture(false);
    setModelId(next);
    setSelection(null);
    setRevealed(null);
    setDetailStep('overview');
    setExplode(0);
    setFaultPartId(null);
    setSimulation(null);
    setRendered(null);
    setError('');
    setShareNote('');
    setEngine('closed');
    setPresentation('solid');
    setLog(modelLog(`切换机型 · ${item.titleZh}`, `Model · ${item.titleEn}`));
  }
  function toggleList() {
    setListOnly(value => !value);
    if (cutaway) closeCutaway();
    setRendered(null);
  }
  function closeCutaway() {
    setEngine('closed');
    setSelection(null);
    setPresentation('solid');
    setExplode(0);
    pushLog('返回整机', 'Whole tractor');
  }
  function toggleEngineMotion() {
    if (engineRunning) {
      setEngine('paused');
      pushLog('发动机动画已暂停', 'Engine animation paused');
      return;
    }
    if (!cutaway) {
      setSimulation(null);
      setFaultPartId(null);
      setSelection(null);
      setExplode(0);
      setPresentation('isolate');
    }
    setEngine(reduced ? 'paused' : 'running');
    if (reduced) pushLog('发动机剖面', 'Engine cutaway');
    else pushLog('发动机联动演示', 'Engine animation started');
  }
  function toggleFault(partId: string) {
    if (cutaway) closeCutaway();
    setSimulation(null);
    const next = faultPartId === partId ? null : partId;
    setFaultPartId(next);
    if (!next) {
      pushLog('故障示意已关闭', 'Fault example cleared');
      return;
    }
    setSelection(selectionForPart(next, modelId));
    returnFocus.current = panelRef.current?.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    setFocusRequest(value => value + 1);
    const node = parts.find(part => part.partId === next);
    const title = node ? partTitle(node, 'zh', modelId) : next;
    const titleEn = node ? partTitle(node, 'en', modelId) : next;
    pushLog(`故障示意 · ${title}`, `Fault example · ${titleEn}`);
  }
  function locateSimulation(target: SimulationTarget) {
    const next = resolveSelection(target.selection, target.modelId);
    if (!next || next.node.partId !== target.partId || target.source !== 'simulated') return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (cutaway) closeCutaway();
    switchModel(target.modelId);
    setFaultPartId(null);
    setSimulation(target);
    setSelection(target.selection);
    setPresentation('xray');
    setDetailStep('overview');
    setFocusRequest(value => value + 1);
    pushLog(`仿真定位 · ${partTitle(next.node, 'zh', target.modelId)}`, `Simulation selection · ${partTitle(next.node, 'en', target.modelId)}`);
    window.requestAnimationFrame(() => focusSimulationDetails(drawerRef.current, reduced));
  }
  function toggleExplode() {
    const open = explode < 1;
    setExplode(open ? 1 : 0);
    pushLog(open ? '爆炸展开 · 100%' : '爆炸收回 · 整机', open ? 'Exploded · 100%' : 'Explosion closed');
  }
  async function saveIllustration() {
    const canvas = document.querySelector<HTMLCanvasElement>('.parts-stage canvas');
    if (!canvas) return;
    const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height;
    const context = copy.getContext('2d');
    if (!context) return;
    context.drawImage(canvas, 0, 0);
    drawStructureWatermark(context, copy.width, copy.height, !!activeSimulation);
    const blob = await new Promise<Blob | null>(resolve => copy.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeSimulation ? spec.shotName.replace(/\.png$/i, '-simulated.png') : spec.shotName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setShareNote(t('已保存结构示意', 'Structure illustration saved'));
  }

  const graphics = !supported || lost || !!error;
  const staticView = graphics || listOnly;
  const large = enlarged && !staticView;
  const expandLabel = large ? t('还原画布', 'Collapse view') : t('放大画布', 'Expand view');
  useEffect(() => {
    if (!large) return;
    const frame = requestAnimationFrame(() => viewportRef.current?.scrollIntoView({
      block: 'start', behavior: reduced ? 'instant' : 'smooth',
    }));
    return () => cancelAnimationFrame(frame);
  }, [large, reduced]);
  const opening = !staticView && !rendered;
  useSceneDeadline(opening, modelId + sceneAttempt, () => onError('Scene unavailable'));
  function retryGraphics() {
    setListOnly(false);
    setRendered(null);
    setError('');
    setLost(false);
    setSupported(probeWebGL());
    setSceneAttempt(value => value + 1);
  }

  const selectedLabel = resolved ? partTitle(resolved.node, language, modelId) : t('整机', 'Whole machine');

  return (
    <div className={`parts-studio${resolved ? ' is-part-open' : ''}${reduced ? ' is-reduced' : ''}${staticView ? ' is-list-view' : ''}`} onKeyDown={event => {
      if (picture) return;
      if (event.key === 'Escape' && large) {
        event.stopPropagation();
        setEnlarged(false);
        return;
      }
      if (event.key === 'Escape' && (resolved || cutaway) && !['INPUT', 'SELECT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName)) {
        event.stopPropagation();
        if (cutaway) closeCutaway();
        else closeDetails();
      }
    }}>
      {picture && <div className="equipment-gallery">
        <ProductRender workshop={modelId} exploded={explode >= 1} heading={t(spec.titleZh, spec.titleEn)}
          zh={language === 'zh'} close={() => setPicture(false)} />
      </div>}
      <section className="parts-stage-card" aria-label={t(spec.titleZh, spec.titleEn)}>
        <div className="studio-bar parts-topbar">
          <div className="studio-bar-group" role="group" aria-label={t('机型', 'Machine')}>
            {PARTS_MODEL_ORDER.map(id => {
              const item = PARTS_SHOWCASE[id];
              const tab = <button key={id} type="button" className="studio-chip" aria-pressed={modelId === id} onClick={() => switchModel(id)}>
                {t(item.titleZh, item.titleEn)}
              </button>;
              return PREMIUM_MOTION_ENABLED ? <TiltCard key={id} className="studio-tilt">{tab}</TiltCard> : tab;
            })}
          </div>
          {!staticView && <div className="studio-bar-group parts-lights" role="group" aria-label={t('棚拍灯光', 'Studio lighting')}>
            {STUDIO_LIGHTS.map(item => {
              const Icon = item.id === 'night' ? Moon : item.id === 'studio' ? LampCeiling : Sun;
              const label = t(item.zh, item.en);
              return <button key={item.id} type="button" className="studio-chip" title={label} aria-label={label} aria-pressed={light === item.id} onClick={() => setLight(item.id)}>
                <Icon size={17} aria-hidden="true" /><span>{label}</span>
              </button>;
            })}
          </div>}
          {!staticView && <button type="button" className="studio-save" aria-label={t('保存结构示意', 'Save structure illustration')}
            title={t('保存结构示意', 'Save structure illustration')} disabled={rendered !== view} onClick={() => { void saveIllustration(); }}>
            <Camera size={17} aria-hidden="true" /><span>{t('保存结构示意', 'Save view')}</span>
          </button>}
          <p className="studio-share-note" aria-live="polite">{shareNote}</p>
        </div>
        {activeSimulation && <p className="parts-simulation-note" data-source="simulated" role="status"><strong>{t('仿真数据 · 告警结构定位', 'Simulated data · Alert structure selection')}</strong><span>{selectedLabel} · <time dateTime={new Date(activeSimulation.at).toISOString()}>{new Date(activeSimulation.at).toLocaleTimeString(language === 'zh' ? 'zh-CN' : 'en-GB', { hour12: false })}</time> · {t('所选样本的定位；当前告警以面板为准。', 'Selection from that sample; current alerts are in the panel.')}</span><button type="button" onClick={() => setSimulation(null)}>{t('清除定位高亮', 'Clear selection highlight')}</button></p>}
        {modelId === 't70' && recovered && !graphics && <DetailNotice zh={language === 'zh'} />}
        <div className={'model-stage parts-stage' + (large ? ' is-large' : '')} data-detail={fine ? 'fine' : 'light'} aria-busy={!staticView && rendered !== view} data-model={modelId} data-outline={outline ? 'on' : 'off'} data-cutaway={cutaway && !staticView} data-presentation={presentation} data-engine={modelId === 'diesel' && engineRunning && !reduced && !staticView ? 'running' : 'paused'} data-component={view.selection ?? 'all'} data-fault={faultPartId ?? ''} data-simulation={activeSimulation?.partId ?? ''} data-explode={explode >= 1 ? 'open' : 'closed'}>
          <div className="parts-viewport" ref={viewportRef} tabIndex={staticView ? -1 : 0} role="group" aria-label={t('结构示意视图；可用二维列表选择部件', 'Structure view; use the 2D list to select parts')} onPointerDownCapture={event => {
            if ((event.target as HTMLElement).tagName === 'CANVAS') event.currentTarget.focus({ preventScroll: true });
          }}>
            {!staticView && <button className="parts-enlarge" type="button" aria-label={expandLabel} title={expandLabel}
              aria-pressed={large} onClick={() => setEnlarged(value => !value)}>
              {large ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>}
            <div className="parts-kpi" aria-live="polite" aria-label={t('结构示意', 'Structure illustration')}>
              {cutaway && !staticView ? <b>{t('直列六缸 · 联动示意', 'Inline six · Cutaway')}</b> :
                <span>{t('结构示意', 'Illustration')} · {parts.length} {t('个部件', 'parts')}</span>}
              {selection && !cutaway && <b>{selectedLabel}</b>}
              {explode > 0 && explode < 1 && <span>{Math.round(explode * 100)}%</span>}
              {faultLabel && <span>{t('故障示例', 'Example fault')} · {faultLabel}</span>}
            </div>
            {staticView ? (
              <PartsPreviewFallback modelId={modelId} exploded={explode >= 1} reason={graphics ? lost ? 'lost' : error ? 'error' : 'unsupported' : 'manual'} onRetry={retryGraphics} onShowParts={showParts} />
            ) : (
              <ErrorBoundary key={sceneAttempt} fallback={<PartsPreviewFallback modelId={modelId} exploded={explode >= 1} reason="error" onRetry={retryGraphics} onShowParts={showParts} />} onError={error => onError(error instanceof Error ? error.message : String(error))}>
              <DeferredScene priority fallback={null}>
                <PartsTractorScene
                  key={sceneAttempt}
                  url={modelUrl}
                  fine={fine}
                  {...view}
                  lang={language}
                  onSelect={name => choose(name, true)}
                  onClear={() => choose(null)}
                  onReady={onReady}
                  onLost={onLost}
                  onError={onError}
                />
              </DeferredScene>
              </ErrorBoundary>
            )}
            {opening && <div className="parts-loading">
              <PartsPoster modelId={modelId} exploded={explode >= 1} />
              <span role="status">{t('正在载入三维视图…', 'Opening 3D view…')}</span>
            </div>}
          </div>
          <div className="parts-view-controls">
            <div className="parts-explode">
              <label className="sr-only" htmlFor="parts-explode-range">{t('展开程度', 'Explode amount')}</label>
              <input id="parts-explode-range" type="range" min={0} max={1} step={0.01} value={explode} onChange={event => setExplode(Number(event.target.value))} />
              <button type="button" aria-pressed={explode >= 1} onClick={toggleExplode}>{explode >= 1 ? t('收起', 'Assemble') : t('展开', 'Explode')}</button>
              {modelId === 't70' ? <DetailSwitch zh={language === 'zh'} level={level} change={next => {
                setLevel(next);
                retryGraphics();
              }} /> : !cutaway && <button type="button" className="parts-product" aria-haspopup="dialog" onClick={() => setPicture(true)}>
                <Picture size={16} aria-hidden="true" />
                {explode >= 1 ? t('分解图', 'Diagram') : t('产品图', 'Render')}
              </button>}
            </div>
            <div className="studio-bar parts-actions">
              {!staticView && <>
                <div className="studio-bar-group" role="group" aria-label={t('部件显示', 'Part display')}>
                  {STUDIO_PRESENTATIONS.map(item => (
                    <button key={item.id} type="button" className="studio-chip" aria-pressed={presentation === item.id} onClick={() => { setRevealed(null); setPresentation(item.id); }}>{t(item.zh, item.en)}</button>
                  ))}
                </div>
                <button type="button" className="studio-chip parts-outline" aria-pressed={outline} onClick={() => setOutlineChoice(!outline)}>{t('描边', 'Outline')}</button>
                {resolved && <button type="button" className="studio-chip" onClick={() => setFocusRequest(value => value + 1)}><Focus size={15} aria-hidden="true" />{t('聚焦', 'Focus')}</button>}
              </>}
              {resolved && <button type="button" className="studio-chip parts-detail-link" aria-controls={drawerId}
                onClick={() => focusSimulationDetails(drawerRef.current, reduced)}>{t('部件详情', 'Details')}</button>}
              {!graphics && <button type="button" className="studio-chip" aria-pressed={listOnly} onClick={toggleList}>{staticView ? t('返回三维', 'Return to 3D') : t('二维列表', 'Parts list')}</button>}
              {!staticView && modelId === 't70' && !selection &&
                <Link className="studio-chip parts-engine parts-motor" to={sectionLink('t70', 'motor')}>
                  <Layers3 size={15} aria-hidden="true" />{t('驱动电机剖面', 'Motor cutaway')}
                </Link>}
              {!staticView && modelId === 'diesel' && <div className="parts-motion-tools">
                {(!cutaway || !reduced) && <button type="button" className="studio-chip parts-engine" aria-pressed={engineRunning} onClick={event => {
                  if (!cutaway) bringAssemblyIntoView(event.detail);
                  toggleEngineMotion();
                }}>
                  {engineRunning ? <Pause size={15} /> : reduced ? <Layers3 size={15} /> : <Play size={15} />}
                  {engineRunning ? t('暂停', 'Pause') : cutaway ? t('继续', 'Resume') : reduced ? t('发动机剖面', 'Engine cutaway') : t('发动机联动', 'Engine motion')}
                </button>}
                {cutaway && !reduced && <select aria-label={t('演示速度', 'Playback speed')} value={engineSpeed} onChange={event => setEngineSpeed(Number(event.target.value))} className="studio-chip">
                  <option value={1}>0.5×</option><option value={2}>1×</option><option value={4}>2×</option>
                </select>}
                {cutaway && <button type="button" className="studio-chip parts-reassemble" onClick={event => {
                  closeCutaway();
                  bringAssemblyIntoView(event.detail);
                }}>{t('返回整机', 'Whole tractor')}</button>}
              </div>}
            </div>
            {modelId === 't70' && <details className="parts-walkthrough">
              <summary><Route size={17} aria-hidden="true" />{t('鸿鹄 T70 部件导览', 'Honghu T70 part guide')}</summary>
              <ol>
                {T70_WALKTHROUGH.map(({ name, presentation: view }, index) => {
                  const item = resolveSelection(name, modelId);
                  if (!item) return null;
                  const showXray = view === 'xray' && !staticView;
                  return <li key={name}>
                    <button type="button" aria-pressed={selection === name} onClick={event => {
                      setFaultPartId(null);
                      setExplode(0);
                      if (!staticView) setPresentation(view);
                      choose(name);
                      bringAssemblyIntoView(event.detail);
                      returnFocus.current = event.currentTarget;
                    }}>
                      <span aria-hidden="true">{index + 1}</span>
                      {partTitle(item.node, language, modelId)}
                      {showXray && <small>{t('透视', 'X-ray')}</small>}
                    </button>
                  </li>;
                })}
              </ol>
            </details>}
          </div>
          <aside className="parts-panel" ref={panelRef} onClick={event => {
            const button = (event.target as HTMLElement).closest('button');
            if (button && !button.hasAttribute('aria-expanded')) bringAssemblyIntoView(event.detail);
          }}>
            {modelId === 't70' && <SectionLink machine="t70" part={selection} zh={lang === 'zh'} />}
            <details className="parts-fault">
              <summary>{t('故障示意', 'Example faults')}<span className="parts-chip">{t('示例数据', 'Demo')}</span></summary>
              <p className="parts-panel-note">{t('点选部件模拟故障，未接入实车。', 'Select a simulated fault. No live vehicle data.')}</p>
              <div className="parts-fault-list" role="group" aria-label={t('带示例故障的部件', 'Parts with example faults')}>
                {faultList(modelId).map(partId => {
                  const node = parts.find(part => part.partId === partId);
                  if (!node) return null;
                  return (
                    <button key={partId} type="button" aria-pressed={faultPartId === partId} onClick={() => toggleFault(partId)}>
                      {partTitle(node, language, modelId)}
                    </button>
                  );
                })}
              </div>
            </details>
            <div className="parts-tree">
              <p id={listId}>{t('部件列表', 'Parts')}</p>
              <p className="sr-only">{t('方向键移动，回车或空格选择；Esc 关闭详情。', 'Arrow keys move; Enter or Space selects; Esc closes details.')}</p>
              <div className="parts-tree-list" role="group" aria-labelledby={listId} ref={listRef} onKeyDown={navigateParts}>
                <button type="button" className="parts-whole" data-selection="" aria-pressed={selection === null} onClick={() => choose(null)}>{t('整机', 'Whole machine')}</button>
                {parts.map(part => <TreeNode key={part.name} part={part} selection={selection} lang={language} model={modelId} onSelect={choose} />)}
              </div>
            </div>
            {error && <p role="alert" className="parts-missing">{error}</p>}
          </aside>
          <aside className="parts-drawer" id={drawerId} ref={drawerRef} tabIndex={-1} aria-label={t('部件详情', 'Part detail')} aria-live="polite" aria-hidden={resolved ? undefined : true} inert={resolved ? undefined : true}>
            <div className="parts-drawer-head">
              <p>{t('部件详情', 'Part detail')}<span className="parts-chip">{t('示例数据', 'Example data')}</span></p>
              <button type="button" className="parts-drawer-close" onClick={closeDetails} aria-label={t('关闭部件详情', 'Close part detail')}><X size={16} /></button>
            </div>
            {resolved && example && (PREMIUM_MOTION_ENABLED ? (
              <>
                <div className="morph-steps" role="tablist" aria-label={t('部件详情步骤', 'Part detail steps')}>
                  {([
                    ['overview', t('概况', 'Overview')],
                    ['faults', t('故障', 'Faults')],
                    ['log', t('记录', 'Log')],
                  ] as const).map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={detailStep === id} onClick={() => setDetailStep(id)}>{label}</button>
                  ))}
                </div>
                <MorphingPanel stepKey={`${resolved.node.name}:${detailStep}`} className="parts-morph is-beamed" beam>
                  {detailStep === 'overview' && (
                    <div className="parts-detail">
                      <h2>{partTitle(resolved.node, language, modelId)}</h2>
                      <p className="parts-status">{t('示例状态', 'Example status')} · {t(example.statusZh, example.statusEn)}</p>
                    </div>
                  )}
                  {detailStep === 'faults' && (
                    <div className="parts-detail">
                      <h2>{t('常见故障', 'Common faults')}</h2>
                      {example.faults.length > 0
                        ? <ul>{example.faults.map(fault => <li key={fault.zh}>{t(fault.zh, fault.en)}</li>)}</ul>
                        : <p className="parts-status">{t('这一部件没有示例故障。', 'This part has no example fault.')}</p>}
                    </div>
                  )}
                  {detailStep === 'log' && (
                    <div className="parts-detail">
                      <h2>{t('示例记录', 'Example log')}</h2>
                      <ul>{log.slice(0, 3).map(item => <li key={item.id}>{language === 'zh' ? item.zh : item.en}</li>)}</ul>
                    </div>
                  )}
                </MorphingPanel>
              </>
            ) : (
              <div className="parts-detail">
                <h2>{partTitle(resolved.node, language, modelId)}</h2>
                <p className="parts-status">{t('示例状态', 'Example status')} · {t(example.statusZh, example.statusEn)}</p>
                {example.faults.length > 0 && <ul>{example.faults.map(fault => <li key={fault.zh}>{t(fault.zh, fault.en)}</li>)}</ul>}
              </div>
            ))}
            {resolved && <PartKnowledge key={modelId} modelId={modelId} partId={resolved.node.partId} lang={language} />}
            {resolved && <ErrorBoundary key={`${modelId}:${resolved.node.partId}`} fallback={<TelemetryLoadState lang={language} failed />}>
              <Suspense fallback={<TelemetryLoadState lang={language} />}><PartTelemetry modelId={modelId} partId={resolved.node.partId} lang={language} onAlertSelect={locateSimulation} /></Suspense>
            </ErrorBoundary>}
          </aside>
        </div>
        <div className="parts-stage-foot">
          <details className="parts-history">
            <summary>{t('操作记录', 'Activity')}</summary>
            <ol aria-label={t('示例记录', 'Example log')}>
              {log.map(item => <li key={item.id}>{language === 'zh' ? item.zh : item.en}</li>)}
            </ol>
          </details>
          <a href={modelUrl} download={fine ? 'AgriDx-T70.glb' : true} className="inline-flex items-center gap-1.5 font-medium text-primary"><Download className="size-3.5" />{t(modelId === 't70' ? '下载鸿鹄 T70' : '下载部件模型', modelId === 't70' ? 'Download Honghu T70' : 'Download parts model')}</a>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-primary">
            <Upload className="size-3.5" />{t('导入 GLB 预览', 'Import GLB')}
            <input type="file" accept=".glb" className="sr-only" aria-label={t('导入 GLB 模型', 'Import GLB model')} onChange={onImport} />
          </label>
        </div>
      </section>
    </div>
  );
}

function TreeNode({ part, selection, lang, model, onSelect }: { part: CatalogPart; selection: string | null; lang: 'zh' | 'en'; model: PartsModelId; onSelect: (name: string) => void }) {
  const [opened, setOpened] = useState(false);
  if (!part.group) {
    return (
      <button type="button" data-selection={part.name} aria-pressed={selection === part.name} onClick={() => onSelect(part.name)}>
        {partTitle(part, lang, model)}
      </button>
    );
  }
  const open = opened || selection === `group:${part.name}` || part.children.some(child => child.name === selection);
  return (
    <div className="parts-group">
      <button type="button" data-selection={`group:${part.name}`} aria-expanded={open} aria-pressed={selection === `group:${part.name}`} onClick={() => { setOpened(true); onSelect(`group:${part.name}`); }}>
        {partTitle(part, lang, model)}
      </button>
      {open && (
        <div className="parts-fault-list">
          {part.children.map(child => (
            <button key={child.name} type="button" data-selection={child.name} aria-pressed={selection === child.name} onClick={() => onSelect(child.name)}>
              {partTitle(child, lang, model)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
