import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Download, X, ZoomIn, ZoomOut } from 'lucide-react';
import { publicAsset } from '@/lib/public-asset';
import { exhibitPath, type DeviceId } from './inspection';
import { exhibitDimensions } from '../../../shared/equipment-reference';
import type { PartsModelId } from '../../components/parts-tractor/parts-catalog';
import { workshopImage } from '../../components/parts-tractor/workshop-image';
import { followRenderCentre, productFit } from './render-frame';
import { watchRenderPinch, type RenderPinch } from './render-pinch';
import './equipment-gallery.css';

/** Mounted only on request. Keep the orbit, assembly and measurement intact
 * while the user studies the offline render or the WebGL view recovers. */
type Picture = { heading: string; zh: boolean; close: () => void } &
  ({ id: DeviceId; exploded?: never; workshop?: never } |
   { workshop: PartsModelId; exploded: boolean; id?: never });

export default function ProductRender({ id, workshop, exploded, heading, zh, close }: Picture) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number } | null>(null);
  const moved = useRef(false);
  const previousBox = useRef<DOMRect | null>(null);
  const anchor = useRef({ x: .5, y: .5 });
  const fit = productFit(id ?? workshop, exploded);
  const [view, setView] = useState<'fit' | 'detail' | RenderPinch>('fit');
  const enlarged = typeof view === 'object' ? view.scale > 1 : view === 'detail';
  const [image, setImage] = useState<'loading' | 'ready' | 'preview' | 'missing'>('loading');
  const full = id ? publicAsset(exhibitPath(id, 'studio')) : workshopImage(workshop, exploded, 'studio');
  const preview = id ? publicAsset(exhibitPath(id, 'webp')) : workshopImage(workshop, exploded);
  const t = (cn: string, en: string) => zh ? cn : en;
  // A series name can differ from the specific tractor used for scale.
  // Keep the reference with the picture when viewed or saved separately.
  const layout = id && exhibitDimensions[id];
  const reference = layout?.referenceModel ? t(...layout.variant) : '';
  const kind = exploded ? t('分解渲染图', 'Exploded view') : t('产品渲染图', 'Product render');
  const caption = reference ? kind + ' · ' + reference : kind;
  const title = heading + ' · ' + caption;
  const zoomLabel = enlarged ? t('适应窗口', 'Fit to window') : t('放大产品图', 'Zoom in');
  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  useLayoutEffect(() => {
    const area = scroller.current, item = photo.current;
    if (!area || !item) return;
    return watchRenderPinch(area, item, fit, next => {
      previousBox.current = null;
      moved.current = true;
      setView(next);
    });
  }, [fit]);
  useLayoutEffect(() => {
    const area = scroller.current, item = photo.current;
    if (!area || !item) return;
    const pinch = typeof view === 'object' ? view : null;
    const detail = pinch?.detail ?? anchor.current;
    area.scrollTo({
      left: item.offsetWidth * detail.x - (pinch?.target.x ?? area.clientWidth / 2),
      top: item.offsetHeight * detail.y - (pinch?.target.y ?? area.clientHeight / 2),
      behavior: 'instant',
    });
    // Scroll straight to the requested detail. Animate only its presentation
    // so a second tap or drag can take over without a pending scroll.
    const from = previousBox.current;
    previousBox.current = null;
    if (!from?.width || !item.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = item.getBoundingClientRect();
    if (!to.width) return;
    const transform = `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width})`;
    const zoom = item.animate([{ transform }, { transform: 'none' }], {
      duration: enlarged ? 310 : 250, easing: 'cubic-bezier(.19,.81,.25,1)',
    });
    return () => zoom.cancel();
  }, [enlarged, view]);
  useLayoutEffect(() => {
    const area = scroller.current, item = photo.current;
    if (!enlarged || !area || !item) return;
    const sync = followRenderCentre(area, item);
    const observer = new ResizeObserver(sync);
    observer.observe(area);
    area.addEventListener('scroll', sync);
    return () => {
      observer.disconnect();
      area.removeEventListener('scroll', sync);
    };
  }, [enlarged]);

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    if (event.currentTarget === photo.current && event.detail && moved.current) {
      moved.current = false;
      return;
    }
    const bounds = photo.current?.getBoundingClientRect();
    previousBox.current = bounds ?? null;
    anchor.current = bounds && event.currentTarget === photo.current && event.detail
      ? { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }
      : { x: .5, y: .5 };
    setView(enlarged ? 'fit' : 'detail');
  }
  return <dialog ref={dialog} className="machine-sheet" aria-labelledby="render-title" onCancel={event => {
    event.preventDefault();
    close();
  }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <header>
      <div id="render-title">
        <strong>{heading}</strong><span>{kind}</span>{reference && <span>{reference}</span>}
      </div>
      <div>
        {image !== 'missing' && <button type="button" onClick={toggle} aria-label={zoomLabel} title={zoomLabel}>
          {enlarged ? <ZoomOut size={19} /> : <ZoomIn size={19} />}</button>}
        {image === 'ready' && <a href={full} download={'Sijia-' + title.replace(/[^\p{L}\p{N}-]+/gu, '-') + '.webp'}
          aria-label={t('保存高清产品图', 'Save full render')} title={t('保存高清产品图', 'Save full render')}>
          <Download size={19} />
        </a>}
        <button type="button" onClick={close} aria-label={t('关闭产品图', 'Close product render')}><X size={21} /></button>
      </div>
    </header>
    <div className="machine-sheet-view" ref={scroller} data-zoomed={enlarged}
      style={{
        '--render-fit': fit + 'cqw',
        '--render-width': typeof view === 'object' ? 'calc(var(--render-base) * ' + view.scale + ')' : undefined,
      } as CSSProperties}>
      {image === 'missing' ? <p role="alert">{t('产品图暂不可用', 'Product render unavailable')}</p> :
        <button type="button" ref={photo} onClick={toggle} aria-label={zoomLabel} className="machine-sheet-image"
          onPointerDown={event => {
            if (!event.isPrimary) return;
            moved.current = false;
            const area = scroller.current;
            if (!area || !enlarged || event.pointerType !== 'mouse' || event.button !== 0) return;
            drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
              left: area.scrollLeft, top: area.scrollTop };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const start = drag.current, area = scroller.current;
            if (!area || !start || start.pointer !== event.pointerId) return;
            const dx = start.x - event.clientX, dy = start.y - event.clientY;
            if (!moved.current && Math.hypot(dx, dy) < 5) return;
            moved.current = true;
            area.scrollTo({ left: start.left + dx, top: start.top + dy, behavior: 'instant' });
          }}
          onLostPointerCapture={() => { drag.current = null; }}>
          {image === 'loading' && preview !== full && <img src={preview} alt="" />}
          <img draggable={false} src={image === 'preview' ? preview : full}
            alt={title} decoding="async"
            onLoad={() => { if (image === 'loading') setImage('ready'); }}
            onError={() => setImage(image === 'preview' || preview === full ? 'missing' : 'preview')} />
        </button>}
    </div>
    {image === 'preview' && <small role="status">{t('高清图暂不可用，当前为预览图。', 'Showing the preview. Full resolution unavailable.')}</small>}
  </dialog>;
}
