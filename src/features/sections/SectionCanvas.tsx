import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from 'react';
import { Focus, Maximize2, Minimize2, Minus, Plus, RotateCcw, ScanLine, View } from 'lucide-react';
import { useSceneDeadline } from '@/hooks/useSceneDeadline';
import type { Section } from './catalog';
import type { SceneMode, SectionViewer } from './viewer';
import { bindMarker } from './marker';

export type SceneStatus = 'loading' | 'painted' | 'still';
type Props = {
  section: Section;
  title: string;
  caption?: string;
  still: string;
  status: SceneStatus;
  mode: SceneMode;
  zh: boolean;
  statusChanged: (status: SceneStatus) => void;
  select: (piece: string | null) => void;
  large: boolean;
  toggleSize: () => void;
  reset: () => void;
};

export default function SectionCanvas({ section, title, caption, still, status, mode, zh, statusChanged,
  select, large, toggleSize, reset }: Props) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const canvas = useRef<HTMLCanvasElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const viewer = useRef<SectionViewer | null>(null);
  const [failed, setFailed] = useState(false);
  const live = status !== 'still', ready = status === 'painted';
  const choose = useEffectEvent((id: string | null) => select(id));
  const notify = useEffectEvent((update: SceneStatus) => statusChanged(update));
  const initialise = useEffectEvent((v: SectionViewer) => v.show(mode));
  useSceneDeadline(status === 'loading', section, () => statusChanged('still'));
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !live) return;
    const request = new AbortController();
    const { signal } = request;
    function fail() { if (!signal.aborted) notify('still'); }
    void import('./viewer').then(async ({ createSectionViewer }) => {
      if (signal.aborted) return;
      const v = await createSectionViewer(surface, section, signal, {
        onPick(id) { if (!signal.aborted) choose(id); },
        onPaint() { if (!signal.aborted) notify('painted'); },
        onLost: fail,
        onPoint: bindMarker(pin.current, signal),
      });
      if (!signal.aborted) {
        viewer.current = v;
        initialise(v);
      }
    }).catch(fail);
    return () => { request.abort(); viewer.current = null; };
  }, [live, section]);
  useEffect(() => { viewer.current?.show(mode); }, [mode]);
  function key(event: KeyboardEvent<HTMLCanvasElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey || !viewer.current) return;
    const view = viewer.current;
    const step = (event.shiftKey ? 5 : 14) * Math.PI / 180;
    switch (event.key) {
      case 'ArrowUp': view.rotate(0, -step); break;
      case 'ArrowDown': view.rotate(0, step); break;
      case 'ArrowLeft': view.rotate(-step, 0); break;
      case 'ArrowRight': view.rotate(step, 0); break;
      case '+': case '=': view.zoom(.8); break;
      case '-': view.zoom(1.25); break;
      case 'Home': reset(); break;
      case 'Escape': select(null); break;
      default: return;
    }
    event.preventDefault();
  }
  const keys = t('拖动旋转，双指或滚轮缩放，点选部件。键盘可用方向键、加减键和 Home 键。',
    'Drag to rotate. Pinch or scroll to zoom. Select parts here or below. Keyboard shortcuts include arrows, plus, minus and Home.');
  const expand = large ? t('还原画布', 'Collapse') : t('放大画布', 'Expand');
  const actions = [
    [t('正视', 'Front view'), ScanLine, (view: SectionViewer) => view.front()],
    [t('放大', 'Zoom in'), Plus, (view: SectionViewer) => view.zoom(.78)],
    [t('缩小', 'Zoom out'), Minus, (view: SectionViewer) => view.zoom(1.28)],
    [t('还原视角和部件', 'Reset view and parts'), RotateCcw, reset],
  ] as const;
  return <><div className="section-window" data-status={status} aria-busy={status === 'loading'}>
    {!ready && !failed && still && <img className="section-preview" src={still} alt={title} onError={() => setFailed(true)} />}
    {live && <canvas ref={canvas} tabIndex={ready ? 0 : -1} aria-label={title + ' · ' + keys}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight + - Home Escape"
      onKeyDown={key} />}
    {live && <div className="section-marker" ref={pin} hidden aria-hidden="true"><span>{caption}</span></div>}
    {status !== 'loading' && <span className="section-corner">
      {mode.isolate && ready ? <Focus size={15} /> : <View size={15} />}
      {ready && mode.isolate ? t('单件', 'Isolated') : t('原理示意', 'Illustration')}
    </span>}
    {ready && <div className="section-zoom" role="group" aria-label={t('视角', 'View')}>
      {actions.map(([label, Icon, action]) => <button key={label} aria-label={label} title={label}
        type="button" onClick={() => { const view = viewer.current; if (view) action(view); }}><Icon size={17} /></button>)}
    </div>}
    {(ready || large) && <button className="section-enlarge" type="button" aria-label={expand} title={expand}
      aria-pressed={large} onClick={toggleSize}>{large ? <Minimize2 size={17} /> : <Maximize2 size={17} />}{expand}</button>}
    {status === 'loading' && <div className="section-status" role="status">{t('正在载入三维部件…', 'Loading 3D parts…')}</div>}
  </div>
    {status === 'still' && <div className="section-retry" role="status">
      {still && !failed ? t('三维暂不可用，当前为剖面图。', '3D unavailable. Showing the cutaway render.') :
        t('部件图暂不可用，仍可阅读说明。', 'Image unavailable. You can still read the part notes.')}
      <button type="button" onClick={() => { setFailed(false); statusChanged('loading'); }}>{t('重试', 'Retry')}</button>
    </div>}
  </>;
}
