import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { LandmarkFrame, LandmarkReply } from './hand-landmarks';

// MediaPipe uses importScripts for its Emscripten glue. Keep this a classic
// dedicated worker. No visitor-supplied paths and no camera data in fetches.
const base = new URL('/assets/hand-0.10.17-v1/', self.location.origin).href;
const reply = (message: LandmarkReply) => self.postMessage(message);
let tracker: HandLandmarker | undefined;
let lastTime = -1;
async function unpack(name: string) {
  const response = await fetch(base + name, { credentials: 'omit', mode: 'same-origin' });
  if (!response.ok || !response.body) throw new Error('Missing hand tracking resource');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function openTracker() {
  const path = base + 'vision.js';
  const vision: typeof import('@mediapipe/tasks-vision') = await import(/* @vite-ignore */ path);
  const runtime = await vision.FilesetResolver.forVisionTasks(base.slice(0, -1));
  const [modelAssetBuffer, binary] = await Promise.all([
    unpack('hand.bin'), unpack(runtime.wasmBinaryPath.slice(base.length).replace(/\.wasm$/, '.bin')),
  ]);
  const wasmBinaryPath = URL.createObjectURL(new Blob([binary], { type: 'application/wasm' }));
  try {
    tracker = await vision.HandLandmarker.createFromOptions({ ...runtime, wasmBinaryPath }, {
      baseOptions: { delegate: 'CPU', modelAssetBuffer }, runningMode: 'VIDEO', numHands: 1,
      minHandDetectionConfidence: .45, minHandPresenceConfidence: .47, minTrackingConfidence: .5,
    });
  } finally {
    URL.revokeObjectURL(wasmBinaryPath);
  }
  reply({ type: 'ready' });
}
self.onmessage = ({ data }: MessageEvent<LandmarkFrame>) => {
  try {
    if (!tracker) throw new Error('Detector not initialized');
    lastTime = Math.max(lastTime + 1, data.time);
    const { landmarks, worldLandmarks } = tracker.detectForVideo(data.bitmap, lastTime);
    reply({ type: 'result', hand: landmarks[0] ? { points: landmarks[0], world: worldLandmarks[0] } : undefined });
  } catch {
    // Some WebGL implementations cannot import a WebCodecs frame.
    // Let the caller retry the next live image through ImageBitmap.
    reply({ type: 'displayWidth' in data.bitmap ? 'bitmap' : 'error' });
  } finally {
    data.bitmap.close();
  }
};
openTracker().catch(() => reply({ type: 'error' }));
