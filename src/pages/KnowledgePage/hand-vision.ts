import { createHandSearch, restoreHand } from './hand-search';
import { createFingerMotion, type Luma } from './hand-motion';
import type { HandSample, XY } from './hand-focus';
import { readLandmarks, type LandmarkReply } from './hand-landmarks';

/** One transferred image at most, no in-flight queue. Terminating this worker
 * also releases the WebAssembly heap and the detector's WebGL context. */
export function startHandVision(ready: () => void, result: (sample: HandSample | undefined, time: number) => void,
  failed: () => void, move?: (delta: XY, time: number) => void) {
  if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function' ||
    typeof DecompressionStream === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./hand-vision.worker.ts', import.meta.url), { type: 'classic', name: 'hand-landmarks' });
  } catch { return; }

  let stopped = false, loaded = false;
  let generation = 0;
  const search = createHandSearch();
  const motion = createFingerMotion();
  let moving = false, assisted = false, timed = 0;
  let pending: { image?: Luma; time: number; sent: number; region: ReturnType<typeof search.region>; generation: number } | undefined;
  let frameLimit = 512, late = 0, tracking = false, fastFrames = 0;
  let direct = typeof VideoFrame !== 'undefined';
  let timeout = window.setTimeout(fail, 35_000);
  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timeout);
    worker.terminate();
    motion.dispose();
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
    if (data.type === 'bitmap') {
      direct = false;
      return;
    }
    if (!request || request.generation !== generation || data.type !== 'result') return;
    // Warm-up and an overloaded GPU can take much longer than the actual
    // movement. Never play such a pose back after the user has moved away.
    // Slow inference is not evidence of an empty frame. Discard the late
    // result without clearing the reticle or breaking a pending pose change.
    const elapsed = performance.now() - request.sent;
    if (elapsed > 60 && timed > 0) assisted = true;
    if (elapsed < 40 && timed > 4) assisted = false;
    timed++;
    // Do not downsize on model warm-up. Avoid oscillating at the threshold
    // on phones, and restore detail after sustained recovery.
    fastFrames = elapsed < 52 ? fastFrames + 1 : 0;
    if (elapsed > 150 && timed > 1) frameLimit = 352;
    else if (fastFrames >= 24) frameLimit = 512;
    if (elapsed > 340) {
      if (++late >= 6) fail();
      return;
    }
    late = 0;
    const { region } = request;
    const sample = readLandmarks(restoreHand(data.hand, region), region.width / region.height);
    // A quick move can leave the previous landmark bounding box. Give
    // MediaPipe one fresh frame to detect again in the same view before
    // changing the crop or treating the hand as absent.
    const reacquire = tracking && !sample;
    tracking = !!sample;
    if (sample) {
      moving = !!sample.tip;
      motion.confirm(request.image, sample, request.time);
    } else if (!reacquire) {
      moving = false;
      motion.confirm();
    }
    if (reacquire) {
      motion.confirm();
      return;
    }
    search.observe(!!sample);
    result(sample, request.time);
  };
  function read(video: HTMLVideoElement, time: number) {
    if (!loaded || stopped) return;
    let image: Luma | undefined;
    if (assisted && moving && move) {
      try {
        image = motion.capture(video, time, !pending);
        const delta = image && motion.shift(image, time);
        if (delta) move(delta, time);
      } catch {
        // Optional readback can be blocked independently of video access.
        motion.dispose();
        move = undefined;
      }
    }
    if (pending) return;
    const region = search.region(video.videoWidth, video.videoHeight);
    const { x, y, w, h } = region;
    const scale = Math.min(1, frameLimit / Math.max(w, h));
    pending = { image, time, region, sent: performance.now(), generation };
    timeout = window.setTimeout(fail, 4000);
    // Transfer the decoder's frame directly on browsers that support it.
    // Crops and oversized frames still use the bounded bitmap path.
    if (direct && frameLimit === 512 && w === video.videoWidth && h === video.videoHeight && Math.max(w, h) <= 768) {
      let bitmap: VideoFrame | undefined;
      try {
        bitmap = new VideoFrame(video);
        worker.postMessage({ bitmap, time }, [bitmap]);
        return;
      } catch {
        bitmap?.close();
        direct = false;
      }
    }
    createImageBitmap(video, x, y, w, h, { resizeWidth: Math.max(1, Math.round(w * scale)),
      resizeHeight: Math.max(1, Math.round(h * scale)), resizeQuality: 'low' }).then(bitmap => {
      if (stopped) return bitmap.close();
      try { worker.postMessage({ bitmap, time }, [bitmap]); }
      catch { bitmap.close(); fail(); }
    }, fail);
  }
  return { read, stop, reset: () => { generation++; tracking = moving = false; search.reset(); motion.dispose(); } };
}
