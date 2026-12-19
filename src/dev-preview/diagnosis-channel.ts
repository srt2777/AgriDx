import type { ChatResponse } from '../../shared/chat';
import type { PreviewDiagnosis, runDiagnosis } from './diagnosis';

type Reply = { ready: true } | { payload: ChatResponse } | { failed: true };

/** Only one turn runs at a time, even in browsers without Web Locks. An idle
 * worker may be discarded without affecting the user's saved conversation. */
export function diagnosisChannel(open: () => Worker, fallback: typeof runDiagnosis, idleMs = 90_000, releaseFallback?: () => void) {
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let queue = Promise.resolve();
  let unavailable = false;
  let fallbackActive = false;
  let releasePending = false;

  function discard() {
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
  }
  function release() {
    if (busy) {
      releasePending = true;
      return;
    }
    releasePending = false;
    discard();
    if (fallbackActive) {
      fallbackActive = false;
      releaseFallback?.();
    }
  }

  async function execute(input: PreviewDiagnosis, signal?: AbortSignal) {
    signal?.throwIfAborted();
    clearTimeout(timer);
    busy = true;
    const local = () => {
      fallbackActive = true;
      return fallback(input, signal);
    };
    try {
      if (unavailable) return await local();
      const ready = !!worker;
      try { worker ??= open(); }
      catch {
        unavailable = true;
        return await local();
      }
      const engine = worker;
      const payload = await new Promise<ChatResponse | undefined>((resolve, reject) => {
        let sent = false;
        const finish = () => {
          clearTimeout(timer);
          engine.onmessage = engine.onerror = engine.onmessageerror = null;
          signal?.removeEventListener('abort', abort);
        };
        const abort = () => {
          finish();
          discard();
          reject(signal?.reason);
        };
        const fail = () => {
          finish();
          discard();
          // A provider may already have received this question. Never replay
          // a turn after posting it, even if its response was lost.
          if (sent) reject(new Error('Preview diagnosis interrupted'));
          else { unavailable = true; resolve(undefined); }
        };
        const send = () => {
          if (sent) return fail();
          clearTimeout(timer);
          timer = setTimeout(fail, 125_000);
          sent = true;
          try { engine.postMessage(input); } catch { fail(); }
        };
        signal?.addEventListener('abort', abort, { once: true });
        engine.onerror = engine.onmessageerror = fail;
        engine.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (data && 'ready' in data && data.ready) return send();
          if (!sent || !data || !('payload' in data) || !data.payload) return fail();
          finish();
          resolve(data.payload);
        };
        if (ready) send();
        else timer = setTimeout(fail, 8_000);
      });
      signal?.throwIfAborted();
      return payload ?? await local();
    } finally {
      busy = false;
      if (releasePending || signal?.aborted) release();
      else if (worker || fallbackActive) timer = setTimeout(release, idleMs);
    }
  }
  const run: typeof runDiagnosis = (input, signal) => {
    const turn = queue.then(() => execute(input, signal));
    queue = turn.then(() => {}, () => {});
    return turn;
  };
  return { run, release };
}
