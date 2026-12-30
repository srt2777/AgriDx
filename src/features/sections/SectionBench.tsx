import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Box, Boxes, Check, ChevronLeft, ChevronRight, Crosshair,
  Focus, Link2, MessageSquareText, Pause, Play, Search, Slice, X } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { partGuide, type PartGuide } from '../../../shared/section-parts';
import { choices, cutawayQuestion, machineNames, movingSections, scopeNote, symptoms, titles, type Section } from './catalog';
import { findDrawing } from './find';
import { still } from './stills';
import { sectionLink, tractorLink } from './route';
import SectionCanvas, { type SceneStatus } from './SectionCanvas';
import { SectionReferences } from './SectionReferences';
import type { SceneMode } from './viewer';
import type { SectionProps } from './SectionPage';
import './section-bench.css';

function initial(params: URLSearchParams, parts: PartGuide[]) {
  const raw = params.get('split') ?? '';
  const spread = /^(?:\d{1,2}|100)$/.test(raw) ? Number(raw) / 100 : 0;
  const piece = parts.find(item => item.id === params.get('piece'))?.id ?? null;
  return { cut: params.get('view') !== 'whole', piece, isolate: false, spread, scrub: false, run: false, revision: 0 };
}
const formatIndex = (n: number) => String(n).padStart(2, '0');

export default function SectionBench({ machine, section, zh }: SectionProps) {
  const location = useLocation();
  const [params] = useSearchParams();
  const t = (cn: string, en: string) => zh ? cn : en;
  const ix = zh ? 0 : 1;
  const group = choices[machine];
  const current = group.indexOf(section);
  const parts = useMemo<PartGuide[]>(() => Object.values(partGuide[section]), [section]);
  const title = titles[section][ix];
  const plate = machineNames[machine][ix];
  const reduced = useReducedMotion() === true;
  const stage = useRef<HTMLDivElement>(null);
  const carousel = useRef<HTMLDivElement>(null);
  const shortcut = useRef<HTMLDetailsElement>(null);
  const [large, setLarge] = useState(false);
  const [status, setStatus] = useState<SceneStatus>('loading');
  const [view, setView] = useState(() => initial(params, parts));
  const [copy, setCopy] = useState<'copied' | 'failed' | ''>('');
  const [observation, setObservation] = useState('');
  const available = status === 'painted';
  const mode = useMemo<SceneMode>(() => ({ ...view, reduced, paused: false }), [view, reduced]);
  const selected = parts.find(item => item.id === view.piece);
  const moving = movingSections.includes(section) && !reduced;
  useEffect(() => {
    if (!large) return;
    function exit(event: KeyboardEvent) {
      if (event.key === 'Escape') setLarge(false);
    }
    document.addEventListener('keydown', exit);
    return () => document.removeEventListener('keydown', exit);
  }, [large]);
  useLayoutEffect(() => {
    if (large) stage.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
  }, [large, reduced]);
  const stateFromChat = location.state?.sectionOrigin === 'chat';
  const offered = symptoms[machine].find(item => item.section === section && item.piece === selected?.id);
  const question = cutawayQuestion(machine, section, zh, selected);
  const part = params.get('part');
  const to = (next: Section, piece?: string | null) => sectionLink(machine, next, { part, previous: params, piece });
  const nextSection = (d: number) => to(group[(group.length + current + d) % group.length]);
  const percent = Math.round(100 * view.spread);
  const display = [plate, title].join(' · ');

  useEffect(() => {
    if (!copy) return;
    const timer = window.setTimeout(() => setCopy(''), 2650);
    return () => window.clearTimeout(timer);
  }, [copy]);
  useLayoutEffect(() => {
    const reel = carousel.current, active = reel?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!reel || !active) return;
    reel.scrollLeft = active.offsetLeft - (reel.clientWidth - active.offsetWidth) / 2;
    // Same-route switches can originate below the fold on phones.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [section]);
  useEffect(() => {
    function dismiss(e: PointerEvent | KeyboardEvent) {
      const menu = shortcut.current;
      if (!menu?.open) return;
      if (e.type === 'keydown') {
        if ((e as KeyboardEvent).key !== 'Escape') return;
        menu.querySelector('summary')?.focus();
      } else if (menu.contains(e.target as Node)) return;
      menu.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);

  function select(piece: string | null) {
    setView(before => ({ ...before, piece, isolate: !!piece && before.isolate, run: before.isolate ? false : before.run }));
  }
  function revealStage() {
    // A part can be picked below the model on a phone. Keep the canvas and
    // the controls in sight without taking keyboard focus away from a list.
    const node = stage.current;
    if (!node || !available) return;
    const box = node.getBoundingClientRect();
    if (box.top < 52 || box.bottom > window.innerHeight) {
      node.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
    }
  }
  function reset() {
    setView(old => ({ ...initial(new URLSearchParams(), parts), revision: old.revision + 1 }));
  }
  function step(patch: Partial<SceneMode>) { setView(old => ({ ...old, ...patch })); }
  function goToPiece(id: string) {
    if (shortcut.current) shortcut.current.open = false;
    step({ piece: id, isolate: false, run: false, cut: true });
    setObservation('');
  }
  function setStatusSafe(next: SceneStatus) {
    setStatus(next);
    if (next === 'still') step({ spread: 0, scrub: false, cut: true, isolate: false, run: false });
  }
  async function copyReference() {
    // Share the model and diagram only. Omit gallery search terms and all
    // conversation state, including text, symptoms and serial numbers.
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = sectionLink(machine, section, { piece: view.piece, split: view.spread, assembled: !view.cut });
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }
  const copyLabel = copy === 'copied' ? t('链接已复制', 'Link copied') :
    copy ? t('无法复制链接', 'Copy failed') : t('复制链接', 'Copy link');
  const { matches, lookupParts } = findDrawing(machine, observation);
  return <div className="section-bench" data-ui-version="new" data-section={section} data-machine={machine} data-live={available}>
    <header className="section-nav">
      <Link to={tractorLink(machine, params)} className="section-return"><ArrowLeft size={17} />{plate}</Link>
      <div>
        {stateFromChat && <Link to="/chat"><MessageSquareText size={16} />{t('回到对话', 'Chat')}</Link>}
        <button type="button" onClick={copyReference} title={copyLabel} aria-label={copyLabel} className="section-share">
          {copy === 'copied' ? <Check size={16} /> : <Link2 size={16} />}
          <span data-feedback={!!copy} role="status">{copyLabel}</span>
        </button>
      </div>
    </header>
    <header className="section-heading">
      <div className="section-caption"><h1>{title}</h1><small>{t('部件剖面', 'Cutaways')}</small></div>
      <details ref={shortcut} className="section-finder">
        <summary><Search size={16} />{t('按现象查找', 'Find by symptom')}</summary>
        <div>
          <input type="search" autoComplete="off" value={observation} maxLength={45} onChange={e => setObservation(e.target.value)}
            aria-label={t('搜索现象和部件', 'Find symptoms or parts')} placeholder={t('搜索现象和部件', 'Find symptoms or parts')} />
          <small>{t('帮助辨认结构，不能据此判定故障。', 'Explore the layout. This does not identify a fault.')}</small>
          <div>{matches.map(s => <Link to={to(s.section, s.piece)} key={s.piece} replace state={location.state}
            onClick={() => goToPiece(s.piece)}><strong>{s.label[ix]}</strong><span>{titles[s.section][ix]}</span><ArrowRight size={14} /></Link>)}
          {lookupParts.map(({ name, p }) => <Link to={to(name, p.id)} key={name + '/' + p.id} replace state={location.state}
            onClick={() => goToPiece(p.id)}><strong>{p.label[ix]}</strong><span>{titles[name][ix]}</span><ArrowRight size={14} /></Link>)}
          {!matches.length && !lookupParts.length && <p>{t('没有匹配项，试试部件名。', 'No match. Try a part name.')}</p>}</div>
        </div>
      </details>
    </header>
    <div className="section-floor" data-large={large}>
      <section className="section-main" aria-label={display}>
        <div className="section-model" ref={stage}>
          <SectionCanvas section={section} title={display} caption={selected?.label[ix]} still={still(section)}
            status={status} mode={mode} zh={zh} statusChanged={setStatusSafe} select={select}
            large={large} toggleSize={() => setLarge(v => !v)} reset={reset} />
          {status !== 'still' && <div className="section-mode" role="group" aria-label={t('查看方式', 'View')}>
            <button type="button" aria-pressed={!view.cut} disabled={!available} onClick={() => step({ cut: false })}>
              <Box size={16} />{t('外观', 'Exterior')}</button>
            <button type="button" aria-pressed={view.cut} disabled={!available} onClick={() => step({ cut: true })}>
              <Slice size={16} />{t('剖面', 'Cutaway')}</button>
          </div>}
        </div>
        {status !== 'still' && <div className="section-controls">
          <button type="button" onClick={() => step({ spread: view.spread === 1 ? 0 : 1, run: false, scrub: false, isolate: false })}
            disabled={!available} aria-pressed={view.spread === 1}>
            <Boxes size={17} />{view.spread === 1 ? t('合拢', 'Close') : t('分解', 'Explode')}
          </button>
          <label>
            <input type="range" min={0} max={100} step={1} disabled={!available || view.isolate} value={percent}
              aria-label={t('分解程度', 'Separation')} aria-valuetext={percent + '%'}
              style={{ '--spread': percent + '%' } as CSSProperties}
              onChange={event => step({ spread: event.currentTarget.valueAsNumber / 100, run: false, scrub: true })} />
            <output>{percent}%</output>
          </label>
          {moving && <button type="button" className="section-play" aria-pressed={view.run} disabled={!available || view.isolate}
            onClick={() => step({ run: !view.run, spread: 0, scrub: false })}>
            {view.run ? <Pause size={16} /> : <Play size={16} />}{view.run ? t('暂停', 'Pause') : t('演示', 'Play')}</button>}
        </div>}
        <div className="section-rack">
          <div className="section-reel" ref={carousel} aria-label={t('切换剖面', 'Choose diagram')} role="navigation">
            {group.map(name => <Link to={to(name)} key={name} replace state={location.state}
              aria-current={name === section ? 'page' : undefined} onClick={() => { if (name === section) reset(); }}>
              {still(name) && <img src={still(name)} alt="" loading="lazy" draggable={false} />}
              <span>{titles[name][ix]}</span>
            </Link>)}
          </div>
          <nav aria-label={t('切换总成', 'Change assembly')}>
            <Link to={nextSection(-1)} replace state={location.state} aria-label={t('上一个剖面', 'Previous cutaway')}><ChevronLeft size={17} /></Link>
            <span>{formatIndex(current + 1)} / {group.length}</span>
            <Link to={nextSection(1)} replace state={location.state} aria-label={t('下一个剖面', 'Next cutaway')}><ChevronRight size={17} /></Link>
          </nav>
        </div>
      </section>
      <aside className="section-panel">
        <header>
          <h2><Crosshair size={18} />{t('部件定位', 'Parts')}</h2>
          {selected ? <button type="button" onClick={() => select(null)}><X size={14} />{t('取消选择', 'Clear')}</button> :
            <small>{parts.length} {t('组', 'groups')}</small>}
        </header>
        <div className="section-parts" role="group" aria-label={t('选择部件', 'Select part')}>
          {parts.map((item, index) => <button type="button" key={item.id} data-piece={item.id}
            aria-pressed={item.id === view.piece} onClick={event => {
              const next = item.id === view.piece ? null : item.id;
              select(next);
              if (next && event.detail) revealStage();
            }}>
            <span>{formatIndex(index + 1)}</span>{item.label[ix]}</button>)}
        </div>
        <div className="section-info" aria-live="polite" key={selected?.id ?? 'overview'}>
          <h3>{selected ? selected.label[ix] : t('怎么看', 'What to look for')}</h3>
          <p>{selected ? selected.note[ix] : scopeNote(section)[ix]}</p>
          {selected && available ? <button type="button" onClick={() => {
            step({ isolate: !view.isolate, run: false, scrub: false });
            revealStage();
          }}
            aria-pressed={view.isolate}><Focus size={16} />{view.isolate ? t('显示周边部件', 'Show context') : t('单独查看', 'Isolate')}</button>
            : !selected && available && <small>{t('拖动旋转，双指或滚轮缩放。点选部件查看细节。',
              'Drag to rotate, pinch or scroll to zoom. Select a part to inspect it.')}</small>}
        </div>
        <SectionReferences machine={machine} section={section} zh={zh} />
        <div className="section-chat">
          <Link to="/chat" state={{ question }}><MessageSquareText size={17} />
            {t('问助手', 'Ask agent')}<ArrowRight size={15} /></Link>
          {offered && <Link to="/chat" state={{ question: offered.question[ix] }}>{offered.label[ix]}<ArrowRight size={14} /></Link>}
        </div>
      </aside>
    </div>
    <footer className="section-foot">
      <span>{t('分解仅展示结构关系，实际维修请核对本机手册。', 'Illustrative only. Follow the correct manual for service.')}</span>
      <Link to={machine === '6m' ? '/models?machine=t70&section=battery' : '/?equipment=a2&section=engine'}>
        {machineNames[machine === '6m' ? 't70' : '6m'][ix]}<ArrowRight size={15} />
      </Link>
    </footer>
  </div>;
}
