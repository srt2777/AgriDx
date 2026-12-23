import { createHandSearch, restoreHand } from './hand-search';
import type { HandSample } from './hand-focus';
import { readLandmarks, type LandmarkReply } from './hand-landmarks';

/** One transferred image at most, no in-flight queue. Terminating this worker
 * also releases the WebAssembly heap and the detector's WebGL context. */
export function startHandVision(ready: () => void, result: (sample: HandSample | undefined, time: number) => void,
  failed: () => void) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function' ||
    typeof DecompressionStream === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./hand-vision.worker.ts', import.meta.url), { type: 'classic', name: 'hand-landmarks' });
  } catch { return; }

  let stopped = false, loaded = false;
  let generation = 0;
  const search = createHandSearch();
  let pending: { time: number; sent: number; region: ReturnType<typeof search.region>; generation: number } | undefined;
  let frameLimit = 512, late = 0;
  let timeout = window.setTimeout(fail, 35_000);
  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timeout);
    worker.terminate();
    pending = undefined;
  }
  function fail() {
    if (stopped) return;
    stop();
    failed();
  }
  worker.onerror = fail;
  worker.onmessageerror = fail;
  worker.onmessage = ({ data }: MessageEvent<LandmarkReply>) => {
    if (stopped) return;
    window.clearTimeout(timeout);
    if (data.type === 'error') return fail();
    if (data.type === 'ready') {
      loaded = true;
      return ready();
    }
    const request = pending;
    pending = undefined;
    if (!request || request.generation !== generation || data.type !== 'result') return;
    // Warm-up and an overloaded GPU can take much longer than the actual
    // movement. Never play such a pose back after the user has moved away.
    // Slow inference is not evidence of an empty frame. Discard the late
    // result without clearing the reticle or breaking a pending pose change.
    const elapsed = performance.now() - request.sent;
    if (elapsed > 150) frameLimit = 352;
    if (elapsed > 340) {
      if (++late >= 6) fail();
      return;
    }
    late = 0;
    const { region } = request;
    const sample = readLandmarks(restoreHand(data.hand, region), region.width / region.height);
    search.observe(!!sample);
    result(sample, request.time);
  };
  function read(video: HTMLVideoElement, time: number) {
    if (pending || !loaded || stopped) return;
    const region = search.region(video.videoWidth, video.videoHeight);
    const { x, y, w, h } = region;
    const scale = Math.min(1, frameLimit / Math.max(w, h));
    pending = { time, region, sent: performance.now(), generation };
    timeout = window.setTimeout(fail, 4000);
    createImageBitmap(video, x, y, w, h, { resizeWidth: Math.max(1, Math.round(w * scale)),
      resizeHeight: Math.max(1, Math.round(h * scale)), resizeQuality: 'low' }).then(bitmap => {
      if (stopped) return bitmap.close();
      try { worker.postMessage({ bitmap, time }, [bitmap]); }
      catch { bitmap.close(); fail(); }
    }, fail);
  }
  return { read, stop, reset: () => { generation++; search.reset(); } };
}
