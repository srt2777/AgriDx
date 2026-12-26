import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { createHandOrbit, normalizedFocus, observeCloudSize } from './cloud-lens';
import { handOutline } from './hand-landmarks';
import { startHandCamera, type CameraStatus } from './hand-camera';
import type { Focus, XY } from './hand-focus';
import type { CloudHit } from './cloud-space';
import type { createKnowledgePointCloud } from './knowledge-point-cloud';

type Cloud = ReturnType<typeof createKnowledgePointCloud>;
type Contact = XY & { distance: number; active: boolean };
const engaged = (s: CameraStatus) => !['off', 'blocked', 'unavailable', 'busy'].includes(s);
const center: Focus = { x: .5, y: .5, zoom: 2.5 };

export function useCloudControls(canvas: RefObject<HTMLCanvasElement | null>,
  cloud: RefObject<Cloud | undefined>, select: (id: string) => void, renderMode: string) {
  const cursor = useRef<HTMLDivElement>(null);
  const scale = useRef<HTMLOutputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const outline = useRef<SVGPathElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const camera = useRef<ReturnType<typeof startHandCamera> | undefined>(undefined);
  const contacts = useRef(new Map<number, Contact>());
  const pinch = useRef<number | undefined>(undefined);
  const lens = useRef<Focus | undefined>(undefined);
  const [manual, setManual] = useState(false);
  const [status, setStatus] = useState<CameraStatus>('off');
  const [hits, setHits] = useState<CloudHit[]>([]);
  const lookup = useRef(0);
  const trail = useRef(0);
  const previewTimer = useRef(0);
  const bounds = useRef({ width: 0, height: 0 });
  const reading = useRef<Focus | undefined>(undefined);
  const active = engaged(status);

  function clearReads() {
    window.clearTimeout(lookup.current);
    lookup.current = 0;
    reading.current = undefined;
    setHits(previous => previous.length ? [] : previous);
  }
  // Aiming must never wait for a catalogue fetch or a React render. Move
  // the reticle immediately and resolve nearby titles only on settling.
  function aim(value?: Focus, mode = 'lens') {
    const previous = lens.current;
    if (value && previous && Math.abs(value.x - previous.x) < .00025 &&
        Math.abs(value.y - previous.y) < .00025 && value.zoom === previous.zoom &&
        cursor.current?.dataset.mode === mode) return;
    lens.current = value;
    cloud.current?.focus(value);
    const element = cursor.current;
    if (element) {
      element.hidden = !value;
      if (value) {
        element.style.left = value.x * 100 + '%';
        element.style.top = value.y * 100 + '%';
        element.dataset.mode = mode;
        const dx = (value.x - (previous?.x ?? value.x)) * bounds.current.width;
        const dy = (value.y - (previous?.y ?? value.y)) * bounds.current.height;
        const tail = Math.min(96, Math.hypot(dx, dy) * 1.15);
        if (tail > 4) element.style.setProperty('--direction', Math.atan2(-dy, -dx) + 'rad');
        window.clearTimeout(trail.current);
        element.style.setProperty('--tail', tail + 'px');
        if (tail > 4) trail.current = window.setTimeout(() => element.style.setProperty('--tail', '0px'), 60);
        element.style.setProperty('--spread', String((value.zoom - 1) / 5));
      }
    }
    if (scale.current) {
      scale.current.hidden = !value;
      const label = value && value.zoom.toFixed(1) + '×';
      if (label && scale.current.textContent !== label) scale.current.textContent = label;
    }
    if (!value) { clearReads(); return; }
    // Slight tremor or continuously changing aperture must not keep
    // postponing the lookup. Resolve the most recent pose, never a queued one.
    const start = reading.current;
    const moved = start && Math.hypot(start.x - value.x, start.y - value.y);
    if (moved !== undefined && moved > .012) clearReads();
    if (lookup.current) return;
    const expected = cloud.current;
    reading.current = value;
    lookup.current = window.setTimeout(() => {
      lookup.current = 0;
      reading.current = lens.current;
      if (expected && expected === cloud.current) setHits(expected.nearby());
    }, 75);
  }
  function zoom(factor: number) {
    if (manual && lens.current) {
      const { x, y, zoom } = lens.current;
      aim(normalizedFocus(x, y, zoom / factor));
    } else {
      cloud.current?.zoom(factor);
      if (lens.current) {
        const point = lens.current;
        lens.current = undefined;
        aim(point, cursor.current?.dataset.mode);
      }
    }
  }
  function stop() {
    window.clearTimeout(previewTimer.current);
    if (cursor.current) cursor.current.style.translate = '';
    camera.current?.stop();
    camera.current = undefined;
    setManual(false);
    setStatus('off');
    cloud.current?.control(false);
    aim();
  }
  function toggleLens() {
    stop();
    if (!manual) {
      setManual(true);
      cloud.current?.control(true);
      aim(center);
    }
  }
  function toggleCamera() {
    stop();
    if (active || !video.current) return;
    const orbit = createHandOrbit();
    let gliding: (XY & { time: number }) | undefined;
    function previewPosition(aim?: Focus) {
      if (!cursor.current) return;
      cursor.current.style.translate = aim && gliding
        ? (gliding.x - aim.x) * bounds.current.width + 'px ' + (gliding.y - aim.y) * bounds.current.height + 'px'
        : '';
    }
    cloud.current?.control(true);
    camera.current = startHandCamera(video.current, state => {
      setStatus(state);
      if (!engaged(state)) cloud.current?.control(false);
    }, (next, sample, now, mirrored) => {
      // Video can be ahead of the worker. Keep the preview in screen
      // coordinates so a late result never applies the same motion twice.
      if (gliding) {
        if (!next || next.held || next.mode !== 'point' || now >= gliding.time) gliding = undefined;
        previewPosition(next);
      }
      const turn = orbit.move(next, now);
      // A rejected frame must not flash a new skeleton, hide the cursor or
      // change its colour while the pose filter holds the previous reading.
      if (next?.held) return;
      if (turn) cloud.current?.rotate(turn.x, turn.y);
      if (outline.current) {
        if (sample?.joints) outline.current.setAttribute('d', handOutline(sample.joints, mirrored));
        else outline.current.removeAttribute('d');
      }
      if (marker.current) {
        const target = next?.mode === 'point' ? sample?.tip : sample?.palm;
        marker.current.hidden = !target || !next;
        if (target) {
          marker.current.style.left = 100 * (mirrored ? 1 - target.x : target.x) + '%';
          marker.current.style.top = 100 * target.y + '%';
        }
      }
      aim(next, turn ? 'orbit' : next?.mode);
    }, (shift, time) => {
      // Only move the overlay between confirmed samples. Block matches can
      // never trigger zoom, rotate the scene, or select a knowledge entry.
      const target = lens.current;
      if (!target || cursor.current?.dataset.mode !== 'point') return;
      if (Math.hypot(shift.x, shift.y) > .16) return;
      gliding = { x: Math.min(1, Math.max(0, target.x + shift.x)),
        y: Math.min(1, Math.max(0, target.y + shift.y)), time };
      previewPosition(target);
      window.clearTimeout(previewTimer.current);
      previewTimer.current = window.setTimeout(() => {
        gliding = undefined;
        previewPosition();
      }, 260);
    });
  }
  function reset() {
    stop();
    cloud.current?.reset();
  }
  function sync() {
    clearReads();
    contacts.current.clear();
    pinch.current = undefined;
    if (lens.current) {
      const previous = lens.current;
      lens.current = undefined;
      aim(previous, cursor.current?.dataset.mode);
    }
    cloud.current?.control(manual || active);
  }
  const reposition = useEffectEvent(aim);
  const dismiss = useEffectEvent(stop);
  useEffect(() => () => {
    camera.current?.stop();
    window.clearTimeout(lookup.current);
    window.clearTimeout(trail.current);
    window.clearTimeout(previewTimer.current);
    camera.current = undefined;
    contacts.current.clear();
  }, []);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    return observeCloudSize(surface, (width, height) => {
      bounds.current = { width, height };
      const value = lens.current;
      if (value) {
        const mode = cursor.current?.dataset.mode;
        clearReads();
        lens.current = undefined;
        reposition(value, mode);
      }
    });
  }, [active, manual, renderMode, canvas]);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !manual) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const rect = surface.getBoundingClientRect();
      const change = event.deltaY * (event.deltaMode ? 24 : 1);
      reposition(normalizedFocus((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height,
        (lens.current?.zoom ?? center.zoom) * Math.exp(-Math.max(-.25, Math.min(.25, change * .002)))));
    };
    surface.addEventListener('wheel', wheel, { passive: false });
    return () => surface.removeEventListener('wheel', wheel);
  }, [manual, renderMode, canvas]);
  useEffect(() => {
    if (!active && !manual) return;
    const cancel = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [active, manual]);

  function move(x: number, y: number, z: number) {
    const rect = canvas.current?.getBoundingClientRect();
    if (rect?.width && rect.height) aim(normalizedFocus((x - rect.left) / rect.width, (y - rect.top) / rect.height, z));
  }
  function twoFingers() {
    const [a, b] = contacts.current.values();
    if (!a || !b) return;
    a.active = b.active = false;
    const size = Math.max(6, Math.hypot(a.x - b.x, a.y - b.y));
    if (!pinch.current) {
      if (active) stop();
      cloud.current?.control(true);
      setManual(true);
    }
    move((a.x + b.x) / 2, (a.y + b.y) / 2, (lens.current?.zoom ?? 1.6) * size / (pinch.current ?? size));
    pinch.current = size;
  }
  const handlers = {
    onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
      if (event.button !== 0 || contacts.current.size >= 2) return;
      const { pointerId, clientX: x, clientY: y } = event;
      contacts.current.set(pointerId, { x, y, distance: 0, active: true });
      event.currentTarget.setPointerCapture(pointerId);
      cloud.current?.control(true);
      if (contacts.current.size === 2) twoFingers();
    },
    onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
      const { clientX: x, clientY: y } = event;
      const contact = contacts.current.get(event.pointerId);
      if (!contact) {
        if (manual && event.pointerType === 'mouse' && !event.buttons) move(x, y, lens.current?.zoom ?? center.zoom);
        return;
      }
      const dx = x - contact.x, dy = y - contact.y;
      contact.x = x;
      contact.y = y;
      contact.distance += Math.hypot(dx, dy);
      if (contacts.current.size === 2) twoFingers();
      else if (contact.active && contact.distance > 5) {
        if (manual) move(x, y, lens.current?.zoom ?? center.zoom);
        else if (!active) cloud.current?.rotate(dx * .008, dy * .008);
      }
    },
    onPointerUp(event: PointerEvent<HTMLCanvasElement>) {
      const contact = contacts.current.get(event.pointerId);
      if (!contact) return;
      contacts.current.delete(event.pointerId);
      pinch.current = undefined;
      if (!contacts.current.size) cloud.current?.control(active || manual);
      if (contact.active && contact.distance <= 5) {
        const id = cloud.current?.pick(event.clientX, event.clientY);
        if (id) select(id);
      }
    },
    onLostPointerCapture(event: PointerEvent<HTMLCanvasElement>) {
      contacts.current.delete(event.pointerId);
      pinch.current = undefined;
      if (!contacts.current.size) cloud.current?.control(active || manual);
    },
    onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const step = event.shiftKey ? .01 : .045;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      if (dx || dy) {
        if (active) return;
        if (!manual) { setManual(true); cloud.current?.control(true); }
        const point = lens.current ?? center;
        aim(normalizedFocus(point.x + dx, point.y + dy, point.zoom));
      } else if (event.key === '+' || event.key === '=') zoom(.8);
      else if (event.key === '-') zoom(1.25);
      else if (event.key === 'Enter' && hits.length) select(hits[0].id);
      else return;
      event.preventDefault();
    },
  };
  return { cursor, scale, video, outline, marker, contours: () => camera.current?.contours(),
    recognize: () => camera.current?.recognize(), calibrate: () => camera.current?.calibrate(), hits, status, active, manual, handlers,
    sync, zoom, reset, stop, toggleLens, toggleCamera };
}
