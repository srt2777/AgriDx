import { createContourTracker } from './hand-contour';
import { createHandFocus, frameTimeoutMs, type Aim, type HandSample } from './hand-focus';

export type CameraStatus = 'off' | 'starting' | 'calibrating' | 'ready' | 'lost' | 'blocked' | 'unavailable' | 'busy';
type HandFrame = (aim: Aim | undefined, sample: HandSample | undefined, now: number, mirrored: boolean) => void;

/** Start only inside a click handler. Camera data is read into a detached
 * canvas and never sent to the graph, the network or persistent storage. */
export function startHandCamera(video: HTMLVideoElement, report: (s: CameraStatus) => void, onFrame: HandFrame) {
  let stopped = false;
  let stream: MediaStream | undefined;
  let frame = 0, timer = 0, watchdog = 0;
  let previousMediaTime: number | undefined;
  let startTime = 0;
  let samples = 0;
  let lastFrame = 0;
  let state: CameraStatus = 'off';
  let seen = false;
  let tracker: ReturnType<typeof createContourTracker> | undefined;
  let mirrored = true;
  const focus = createHandFocus();
  const canvas = document.createElement('canvas');
  const nativeFrames = typeof video.requestVideoFrameCallback === 'function' &&
    typeof video.cancelVideoFrameCallback === 'function';
  const set = (status: CameraStatus) => {
    if (state === status) return;
    state = status;
    report(status);
  };
  function stop(status: CameraStatus = 'off') {
    if (stopped) return;
    stopped = true;
    if (nativeFrames) video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    window.clearInterval(watchdog);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', exit);
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', ended);
      track.stop();
    }
    stream = undefined;
    video.pause();
    video.srcObject = null;
    canvas.width = canvas.height = 0;
    tracker?.reset();
    tracker = undefined;
    focus.reset();
    onFrame(undefined, undefined, performance.now(), mirrored);
    set(status);
  }
  const visibility = () => { if (document.hidden) stop(); };
  const exit = () => stop();
  const ended = () => stop('unavailable');
  function calibrate() {
    if (stopped || !tracker) return;
    focus.reset();
    tracker.reset();
    startTime = performance.now();
    lastFrame = startTime;
    samples = 0;
    seen = false;
    onFrame(undefined, undefined, startTime, mirrored);
    set('calibrating');
  }
  async function open() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return stop('unavailable');
    if (document.hidden) return stop();
    set('starting');
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', exit);
    timer = window.setTimeout(() => stop('unavailable'), 25_000);
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
      });
      // The user can switch pages or cancel while permission is still pending.
      if (stopped) { input.getTracks().forEach(track => track.stop()); return; }
      stream = input;
      const track = input.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') return stop('unavailable');
      track.addEventListener('ended', ended);
      mirrored = track.getSettings?.().facingMode !== 'environment';
      video.style.transform = mirrored ? 'scaleX(-1)' : '';
      video.srcObject = input;
      await video.play();
      if (stopped) return;
      window.clearTimeout(timer);
      const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      if (!context) return stop('unavailable');
      let ratio = 0;
      const queue = () => {
        if (stopped) return;
        frame = nativeFrames ? video.requestVideoFrameCallback(paint) : requestAnimationFrame(paint);
      };
      // No frame queue or overlapping asynchronous inference. Even after a
      // long render we sample only the newest available video frame.
      const paint = (now: number, metadata?: VideoFrameCallbackMetadata) => {
        if (stopped) return;
        if (document.hidden) return stop();
        // The callback's wall clock includes drawing and scheduling jitter.
        // Use presentation timestamps for motion and arrival for the watchdog.
        const mediaTime = (metadata?.mediaTime ?? video.currentTime) * 1000;
        if (!video.videoWidth || !video.videoHeight || video.readyState < 2 ||
            !Number.isFinite(mediaTime)) return queue();
        if (previousMediaTime !== undefined) {
          if (mediaTime < previousMediaTime) {
            focus.reset();
            onFrame(undefined, undefined, mediaTime, mirrored);
          } else if (mediaTime - previousMediaTime < 23) return queue();
        }
        previousMediaTime = mediaTime;
        lastFrame = performance.now();
        try {
          if (!tracker || ratio !== video.videoWidth / video.videoHeight) {
            ratio = video.videoWidth / video.videoHeight;
            const scale = 240 / Math.max(video.videoWidth, video.videoHeight);
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            tracker?.reset();
            tracker = createContourTracker(canvas.width, canvas.height);
            calibrate();
          }
          if (now - startTime >= 950) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            if (samples < 8) {
              tracker.calibrate(pixels);
              if (++samples === 8) set('ready');
            } else {
              const sample = tracker.read(pixels);
              const aim = focus.update(sample, mediaTime, mirrored);
              if (aim) seen = true;
              set(aim || !seen ? 'ready' : 'lost');
              onFrame(aim, sample, mediaTime, mirrored);
            }
          }
        } catch {
          return stop('unavailable');
        }
        queue();
      };
      lastFrame = performance.now();
      watchdog = window.setInterval(() => {
        const delay = performance.now() - lastFrame;
        if (delay > 3000) stop('unavailable');
        else if (delay > frameTimeoutMs && seen && state === 'ready') {
          // Hide the controls while there is no live image. A delayed
          // callback may still be for the next captured frame. Focus expiry
          // uses the gap in that stream, not the cost of a GPU redraw.
          set('lost');
          onFrame(undefined, undefined, performance.now(), mirrored);
        }
      }, 100);
      queue();
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      stop(name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked'
        : name === 'NotReadableError' ? 'busy' : 'unavailable');
    }
  }
  void open();
  return { stop: exit, calibrate };
}
