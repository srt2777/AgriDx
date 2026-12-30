import SectionLink from '../sections/SectionLink';
import { sectionFrom } from '../sections/route';
import SectionPage from '../sections/SectionPage';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, BookOpen, Box, Boxes, Camera, ChevronLeft, ChevronRight, CircleHelp,
  Crosshair, Download, Focus, Layers3, MapPin, Maximize2, MessageSquareText, Minimize2, Minus, Move3d,
  Pause, Play, Plus, RotateCcw, Search } from 'lucide-react';
import { useSceneDeadline } from '@/hooks/useSceneDeadline';
import { useLang } from '@/hooks/useLang';
import { publicAsset } from '@/lib/public-asset';
import { HALL_EXAMPLE_DEVICES, HALL_ZONES } from './hall-example-data';
import { assemblyFocus, assemblyLabel, deviceTitle, exhibit, exhibitPath, hallAssets,
  matchingEquipment, modelQuery, type CameraView } from './inspection';
import type { Viewer, ViewState } from './inspect-model';
import { exhibitQuestion } from '../../../shared/equipment-reference';
import { drawDimension, exhibitDimensions, type Dimension } from './exhibit-dimensions';
import { DetailNotice, DetailSwitch } from '../inspection/DetailSwitch';
import { insideBonnet, inspectionAssemblies, inspectionPath, useInspectionDetail, type Level } from '../inspection/detail';
import ProductRender from './ProductRender';
import { canDrive, fieldLink } from './field-route';

type Machine = NonNullable<ReturnType<typeof exhibit>>;
function target(id: string, zone = 'all', find = '') {
  const qs = new URLSearchParams({ equipment: id });
  if (zone !== 'all') qs.set('zone', zone);
  if (find) qs.set('find', find);
  return '/?' + qs;
}

function EquipmentIndex({ zone, find, zh }: { zone: string; find: string; zh: boolean }) {
  const [, setParams] = useSearchParams();
  const list = matchingEquipment(zone, find);
  const set = (filter: string, text: string) => setParams(target('all', filter, text).slice(1), { replace: true, preventScrollReset: true });
  return <>
    <header className="machine-title">
      <Link to="/"><ArrowLeft size={16} />{zh ? '工作台' : 'Field desk'}</Link>
      <Link to="/?view=campus"><MapPin size={16} />{zh ? '园区漫游' : 'Campus tour'}<ArrowUpRight size={15} /></Link>
    </header>
    <div className="machine-index-head">
      <div><h1>{zh ? '农机展厅' : 'Machinery gallery'}</h1>
        <p>{zh ? '选择展机，旋转查看外观、分开展示各组部件。' : 'Rotate a machine or spread its assemblies apart.'}</p></div>
      <label className="machine-find"><Search size={17} aria-hidden="true" />
        <input type="search" value={find} maxLength={64} placeholder={zh ? '搜索机型或名称' : 'Name or model'}
          aria-label={zh ? '搜索机型或名称' : 'Search equipment'} onChange={e => set(zone, e.target.value)} />
        <span role="status">{list.length} / {HALL_EXAMPLE_DEVICES.length}</span>
      </label>
    </div>
    <div className="machine-categories" role="group" aria-label={zh ? '展区' : 'Zones'}>
      <button type="button" aria-pressed={zone === 'all'} onClick={() => set('all', find)}>{zh ? '全部展机' : 'All'}</button>
      {HALL_ZONES.map(z => <button key={z.id} type="button" aria-pressed={zone === z.id} onClick={() => set(z.id, find)}>
        <span>{z.id}</span>{zh ? z.zh : z.en}</button>)}
    </div>
    <ul className="machine-grid">{list.map(item => {
      const machine = exhibit(item.id)!;
      const groups = hallAssets[machine.id].assemblies;
      return <li key={item.id}><Link to={target(item.id, zone, find)}>
        <div className="machine-poster">
          <span>{item.id.toUpperCase()}</span><Move3d size={20} aria-hidden="true" />
          <img width="960" height="662" loading="lazy" src={publicAsset(exhibitPath(machine.id, 'webp'))} alt="" />
        </div>
        <div className="machine-caption"><div><strong>{deviceTitle(item, zh)}</strong>
          <small>{zh ? groups.length + ' 组部件' : groups.length + ' assemblies'}</small></div>
          <ArrowUpRight aria-hidden="true" size={19} />
        </div>
      </Link></li>;
    })}</ul>
    {!list.length && <p className="machine-empty" role="status">{zh ? '没有匹配的展机' : 'No matching machines'}
      <button type="button" onClick={() => set('all', '')}>{zh ? '清除筛选' : 'Clear filters'}</button></p>}
    <p className="machine-note">{zh ? '展品为结构示意，尺寸、选装件和配置以实车铭牌与对应手册为准。' :
      'Illustrative exhibits. Check dimensions, options and configuration against the machine plate and manual.'}</p>
  </>;
}

function assetState(id: Machine['id'], selected: string | null = null): ViewState {
  return { ...assemblyFocus(id, selected), openHood: insideBonnet(selected), separated: false, spinning: false, reduced: false, revision: 0 };
}
const angles: [CameraView, string, string][] = [
  ['angle', '斜视', '3/4'], ['front', '正面', 'Front'], ['side', '侧面', 'Side'], ['rear', '后方', 'Rear'], ['top', '俯视', 'Top'],
];

function Inspection({ item, zh, zone, find, part }: {
  item: Machine; zh: boolean; zone: string; find: string; part: string | null;
}) {
  const id = item.id;
  const { fine: requested, level, recovered, choose, recover } = useInspectionDetail('6m', insideBonnet(part));
  const fine = id === 'a2' && requested;
  const names = fine ? inspectionAssemblies : hallAssets[id].assemblies;
  const heading = deviceTitle(item, zh);
  const group = HALL_ZONES.find(z => z.id === item.zone)!;
  const canvas = useRef<HTMLCanvasElement>(null);
  const layout = exhibitDimensions[id];
  const guide = useRef<SVGSVGElement>(null);
  const compass = useRef<SVGSVGElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [status, setStatus] = useState<'loading' | 'preparing' | 'ready' | 'error'>('loading');
  const [picture, setPicture] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [enlarged, setEnlarged] = useState(false);
  const [manual, setManual] = useState(false);
  const [view, setView] = useState(() => assetState(id, part));
  const reduce = Boolean(useReducedMotion());
  const [tips, setTips] = useState(false);
  const ready = status === 'ready';
  const prepared = status === 'preparing' || ready;
  const problem = status === 'error';
  const reload = useCallback(() => {
    setStatus('loading');
    setAttempt(n => n + 1);
    setManual(false);
    setView(old => insideBonnet(old.selected) ? assetState(id) :
      { ...old, openHood: false, spinning: false, revision: old.revision + 1 });
  }, [id]);
  function changeLevel(next: Level) {
    choose(next);
    reload();
  }
  const unavailable = useCallback(() => {
    if (fine && recover()) reload();
    else setStatus('error');
  }, [fine, recover, reload]);
  useSceneDeadline(!ready && !problem, id + attempt, unavailable);
  const selected = view.selected;
  const active = selected && assemblyLabel(selected, zh, id);
  const all = matchingEquipment(zone, find);
  const cycle = all.some(x => x.id === id) && all.length > 1 ? all : HALL_EXAMPLE_DEVICES;
  const index = cycle.findIndex(x => x.id === id);
  const jump = (step: number) => target(cycle[(cycle.length + index + step) % cycle.length].id, zone, find);
  const reset = useCallback(() => {
    setManual(false);
    setView(old => ({ ...assetState(id), revision: old.revision + 1 }));
  }, [id]);
  const select = useCallback((key: string | null) => {
    setManual(false);
    setView(old => ({ ...old, ...assemblyFocus(id, key, old), spinning: false, dimension: undefined,
      openHood: !old.separated && (insideBonnet(key) || (old.openHood && key === null)),
      revision: old.revision + 1 }));
  }, [id]);
  const pose = (angle: CameraView) => {
    setManual(false);
    setView(old => ({ ...old, view: angle, spinning: false, dimension: undefined, revision: old.revision + 1 }));
  };
  // Each inspection is a separate exhibit, even though the route only
  // changes its query string. A scrolled catalogue may be several screens long.
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [id]);
  useLayoutEffect(() => {
    if (!enlarged) return;
    // Keep both the top controls and the zoom strip visible after the
    // panel moves out of its two-column layout.
    canvas.current?.parentElement?.scrollIntoView({ block: 'start', behavior: reduce ? 'instant' : 'smooth' });
  }, [enlarged, reduce]);
  function revealModel(event: MouseEvent<HTMLDivElement>) {
    // Keep focused controls in view during keyboard and assistive navigation.
    if (!event.detail || !(event.target instanceof Element) || !ready) return;
    const button = event.target.closest('button:enabled');
    if (!button?.closest('.machine-dimensions, .machine-modes, .machine-parts, .machine-description')) return;
    const stage = canvas.current;
    if (!stage) return;
    const { top, height } = stage.getBoundingClientRect();
    if (top >= 56 - height * .15) return;
    stage.scrollIntoView({ block: 'start', behavior: reduce ? 'instant' : 'smooth' });
  }
  const measure = (dimension: Dimension) => {
    if (view.dimension === dimension) return reset();
    setManual(false);
    setView(old => ({ ...assetState(id), dimension, view: dimension.view, selected: dimension.part ?? null,
      isolated: !!dimension.part, revision: old.revision + 1 }));
  };
  useEffect(() => {
    if (problem) return;
    const controller = new AbortController();
    const { signal } = controller;
    const lost = () => {
      if (signal.aborted) return;
      controller.abort();
      viewer.current = null;
      unavailable();
    };
    async function start() {
      const { createViewer } = await import('./inspect-model');
      if (signal.aborted || !canvas.current) return;
      const next = await createViewer(canvas.current, id, signal, {
        lost, pick: select,
        firstFrame: () => { if (!signal.aborted) setStatus('ready'); },
        interrupt: () => {
          setManual(true);
          setView(old => old.spinning ? { ...old, spinning: false } : old);
        },
        guide: (...points) => {
          if (guide.current) drawDimension(guide.current, ...points);
        },
        bearing: angle => {
          if (compass.current) compass.current.style.transform = 'rotate(' + angle + 'rad)';
        },
      }, fine);
      if (signal.aborted) return;
      viewer.current = next;
      setStatus('preparing');
    }
    void start().catch(lost);
    return () => {
      controller.abort();
      viewer.current = null;
    };
  }, [id, attempt, select, problem, fine, unavailable]);
  useLayoutEffect(() => {
    if (prepared) viewer.current?.show({ ...view, spinning: view.spinning && !reduce, reduced: reduce });
  }, [view, prepared, reduce]);
  useEffect(() => {
    if (picture || (!enlarged && !tips)) return;
    function exit(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (tips) setTips(false);
      else setEnlarged(false);
    }
    document.addEventListener('keydown', exit);
    return () => document.removeEventListener('keydown', exit);
  }, [enlarged, tips, picture]);
  function keyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => viewer.current?.rotate(-1, 0), ArrowRight: () => viewer.current?.rotate(1, 0),
      ArrowUp: () => viewer.current?.rotate(0, -1), ArrowDown: () => viewer.current?.rotate(0, 1),
      '+': () => viewer.current?.zoom(1), '=': () => viewer.current?.zoom(1), '-': () => viewer.current?.zoom(-1), Home: reset,
    };
    if (Object.hasOwn(keys, e.key)) { e.preventDefault(); keys[e.key](); }
  }
  const keyword = modelQuery(item);
  const ask = exhibitQuestion(id, zh, selected, view.dimension);
  const t = (cn: string, en: string) => zh ? cn : en;
  return <>
    {picture && <ProductRender id={id} zh={zh} heading={heading} close={() => setPicture(false)} />}
    <header className="machine-title">
      <Link to={target('all', zone, find)}><ArrowLeft size={16} />{t('农机展厅', 'Gallery')}</Link>
      <div className="machine-title-actions">
        {id === 'a2' ? <DetailSwitch zh={zh} level={level} change={changeLevel} /> :
          <button className="machine-open-photo" type="button" aria-haspopup="dialog"
          aria-label={t('查看产品渲染图', 'View product render')} title={t('查看产品渲染图', 'View product render')}
          onClick={() => {
            setTips(false);
            if (view.spinning) setView({ ...view, spinning: false });
            setPicture(true);
          }}><Camera size={17} /><span>{t('产品图', 'Render')}</span></button>}
        <nav aria-label={t('切换展机', 'Switch machine')}>
          <Link to={jump(-1)} aria-label={t('上一台', 'Previous machine')}><ChevronLeft size={18} /></Link>
          <span>{index + 1} / {cycle.length}</span>
          <Link to={jump(1)} aria-label={t('下一台', 'Next machine')}><ChevronRight size={18} /></Link>
        </nav>
      </div>
    </header>
    {id === 'a2' && recovered && !problem && <DetailNotice zh={zh} />}
    <div className="machine-banner">
      <h1>{heading}</h1>
      <span>{group.id} · {zh ? group.zh : group.en}{(layout?.referenceModel || layout?.illustrative) && ' · ' + t(...layout.variant)}</span>
    </div>
    <div className={'machine-bay' + (enlarged ? ' is-large' : '')} onClickCapture={revealModel}>
      <div className="machine-display">
        <div className="machine-stage" data-machine={id} data-state={status} data-detail={fine ? 'fine' : 'light'}
          data-hood={view.openHood ? 'open' : 'closed'}>
          <img className="machine-loading" src={publicAsset(exhibitPath(id, 'webp'))} alt={ready ? '' : heading} />
          <canvas key={attempt} ref={canvas} tabIndex={ready ? 0 : -1} role="img" onKeyDown={keyDown}
            aria-label={heading + t('，三维结构示意。方向键旋转，加减键缩放，Home 复位。', '. 3D illustration. Rotate with arrows, zoom with + and −, reset with Home.')} />
          {ready && view.dimension && <svg aria-hidden="true" ref={guide} className="machine-guide">
            <path />
            <g><rect x="-45" y="-14" width="90" height="28" rx="8" />
              <text textAnchor="middle" y="4.5">{view.dimension.mm.toLocaleString(zh ? 'zh-CN' : 'en-US')} mm</text></g>
          </svg>}
          <div className="machine-stage-caption">
            <span aria-live="polite"><Box size={15} />{ready ? view.dimension ? t(view.dimension.zh, view.dimension.en) :
              active ? active[0] : t('整机视图', 'Whole machine') :
              problem ? t('静态预览', 'Still preview') : fine ? t('载入精细模型…', 'Loading detail…') : t('载入三维模型…', 'Loading model…')}</span>
            <div>
              <button type="button" disabled={!ready} onClick={() => setTips(!tips)} aria-expanded={tips} aria-controls="machine-tips"
                aria-label={t('操作说明', 'Controls')}><CircleHelp size={18} /></button>
              <button type="button" aria-label={enlarged ? t('还原画布', 'Collapse') : t('放大画布', 'Expand')}
                aria-pressed={enlarged} onClick={() => setEnlarged(!enlarged)}>{enlarged ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>
            </div>
          </div>
          <p id="machine-tips" hidden={!tips}>{t('拖动旋转，滚轮或双指缩放。点选机身部件可聚焦。键盘可用方向键、加减键和 Home 键。',
            'Drag to orbit, scroll or pinch to zoom. Tap a part to focus. You can also use the arrow keys, +, − and Home.')}</p>
          {ready && <div className="machine-bearing" aria-hidden="true">
            <svg ref={compass} width="42" height="42" viewBox="0 0 44 44" fill="none">
              <circle cx="22" cy="22" r="19" stroke="currentColor" opacity=".55" strokeDasharray="1 4"/>
              <path d="M22 6 30 28 22 24 14 28Z" fill="currentColor" /><path d="M22 6 30 28 22 24Z" fill="#e1ae43" />
            </svg>
          </div>}
          {ready && <div className="machine-float" role="group" aria-label={t('缩放与复位', 'Zoom and reset')}>
            <button type="button" onClick={() => viewer.current?.zoom(1)} aria-label={t('放大', 'Zoom in')}><Plus size={19} /></button>
            <button type="button" onClick={() => viewer.current?.zoom(-1)} aria-label={t('缩小', 'Zoom out')}><Minus size={19} /></button>
            <button type="button" aria-label={t('复位', 'Reset')} onClick={reset}><RotateCcw size={17} /></button>
          </div>}
          {problem && <div className="machine-retry" role="status">{t('三维视图暂不可用', '3D view unavailable')}
            <button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1); }}>{t('重试', 'Retry')}</button>
          </div>}
        </div>
        {layout && <div className="machine-dimensions" role="group" aria-label={t('尺寸参考（毫米）', 'Reference dimensions in millimetres')}>
          {layout.measurements.map(m => <button type="button" key={m.key} disabled={!ready}
            data-measure={m.key} onClick={() => measure(m)} aria-pressed={view.dimension === m}>
            <span>{t(m.zh, m.en)}</span>
            <strong>{m.mm.toLocaleString(zh ? 'zh-CN' : 'en-US')} <small>mm</small></strong>
          </button>)}
        </div>}
        <div className="machine-modes">
          <div role="group" aria-label={t('标准视角', 'Camera angles')}>
            {angles.map(([value, cn, en]) => <button type="button" key={value} disabled={!ready} onClick={() => pose(value)}
              aria-pressed={ready && !manual && !view.spinning && view.view === value}>{t(cn, en)}</button>)}
          </div>
          <div role="group" aria-label={t('展机动态', 'Model motion')}>
            {fine && <button type="button" className="machine-hood" aria-pressed={!!view.openHood} disabled={!ready}
              onClick={() => {
                setManual(false);
                setView({ ...assetState(id), openHood: !view.openHood, revision: view.revision + 1 });
              }}>{view.openHood ? t('合上机罩', 'Close hood') : t('打开机罩', 'Lift hood')}</button>}
            <button type="button" disabled={!ready} aria-pressed={view.separated}
              onClick={() => { setManual(false); setView({ ...view, dimension: undefined, separated: !view.separated,
                openHood: view.separated && insideBonnet(selected),
                isolated: view.separated && assemblyFocus(id, selected).isolated, spinning: false }); }}>
              <Boxes size={16} />{view.separated ? t('合拢', 'Assemble') : t('分解', 'Explode')}</button>
            {!reduce && <button type="button" disabled={!ready} aria-pressed={view.spinning}
              onClick={() => { setManual(true); setView({ ...view, dimension: undefined, spinning: !view.spinning }); }}>
              {view.spinning ? <Pause size={15} /> : <Play size={15} />}{view.spinning ? t('暂停', 'Pause') : t('环绕', 'Orbit')}</button>}
          </div>
        </div>
      </div>
      <aside className="machine-inspector">
        <div className="machine-inspector-heading"><h2><Layers3 size={19} />{t('部件浏览', 'Assemblies')}</h2>
          <span>{names.length} {t('组', 'groups')}</span></div>
        <div role="group" className="machine-parts" aria-label={t('选择部件', 'Choose assembly')}>
          <button type="button" aria-pressed={!selected} onClick={() => select(null)}>{t('整机', 'All')}</button>
          {names.map(key => <button type="button" key={key} aria-pressed={selected === key} data-part={key}
            onClick={() => select(key)}>{assemblyLabel(key, zh, id)[0]}</button>)}
        </div>
        <div className="machine-description" key={selected || 'machine'} aria-live="polite">
          <h3><Crosshair size={16} />{active ? active[0] : t('整机结构', 'Whole machine')}</h3>
          <p>{active ? active[1] : ready ? t('拖动旋转，滚轮或双指缩放。点选模型或上方部件，可聚焦查看。',
            'Drag to rotate, scroll or pinch to zoom. Select a part here or tap the model to focus.') :
            t('点选部件查看结构说明。', 'Choose an assembly to read its description.')}</p>
          {active && ready && <button type="button" aria-pressed={view.isolated} onClick={() => {
            setManual(false); setView({ ...view, dimension: undefined, isolated: !view.isolated, spinning: false });
          }}><Focus size={16} />{view.isolated ? t('显示周边部件', 'Show context') : t('单独查看', 'Isolate')}</button>}
        </div>
        {id === 'a2' && <SectionLink machine="6m" part={selected} zh={zh} />}
        {layout && <details className="machine-specs">
          <summary>{t(...layout.variant)}<span>{t('尺寸依据', 'Sources')}</span></summary>
          <p>{t(...layout.scope)}</p>
          <strong>{t(...layout.source)}</strong>
          {layout.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
            {link.title}<ArrowUpRight size={14} /></a>)}
        </details>}
        <div className="machine-citations">
          {id === 'a2' && <a href={publicAsset(fine ? inspectionPath('6m') : exhibitPath(id, 'glb'))}
            download={fine ? 'AgriDx-6M-2104.glb' : 'AgriDx-6M-2104-light.glb'}>
            <Download size={16} />{t('下载模型', 'Download model')}</a>}
          <Link to="/chat" state={{ question: ask }}><MessageSquareText size={17} />{t('问智能助手', 'Ask agent')}</Link>
          <Link to={'/knowledge?' + new URLSearchParams({ collection: 'archive', q: keyword })}>
            <BookOpen size={16} />{t('查资料', 'Search')}</Link>
        </div>
      </aside>
    </div>
    <div className="machine-footer"><small>
      {t('展机为三维示意，维修与选件请核对本机手册。', 'Illustrative model. Check the machine manual for service and options.')}
    </small>
      <div>
        {canDrive(id) && <Link to={fieldLink(id)}>{t('田间看车', 'View in field')}<ArrowUpRight size={14} /></Link>}
        <Link to={'/?view=campus&equipment=' + id}><MapPin size={15} />{t('园区定位', 'Find on campus')}<ArrowUpRight size={14} /></Link>
      </div>
    </div>
  </>;
}

export default function EquipmentGallery() {
  const zh = useLang() === 'zh';
  const [params] = useSearchParams();
  const zone = HALL_ZONES.find(z => z.id === params.get('zone'))?.id ?? 'all';
  const find = (params.get('find') ?? '').slice(0, 64);
  const item = exhibit(params.get('equipment') ?? '');
  const names = item?.id === 'a2' ? inspectionAssemblies : item ? hallAssets[item.id].assemblies : [];
  const part = names.find(key => key === params.get('part')) ?? null;
  const section = sectionFrom('6m', params);
  if (section) return <SectionPage machine="6m" section={section} zh={zh} />;
  return <div className="equipment-gallery" data-ui-version="new">
    {item ? <Inspection key={item.id + ':' + part} item={item} part={part} zone={zone} find={find} zh={zh} /> :
      <EquipmentIndex zone={zone} find={find} zh={zh} />}
  </div>;
}
