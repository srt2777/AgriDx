import { Worker, parentPort, workerData } from 'node:worker_threads';

// Keep the two independent catalogue implementations in different heaps.
// Forward the actual response stream, including errors and cancellation.
// Only the test's snapshot fixture handles requests from the built API.
function connect(port, handle) {
  let serial = 0;
  const pending = new Map();
  let stopped;
  const stop = error => {
    stopped = error;
    for (const call of pending.values()) call.reject(error);
    pending.clear();
  };
  port.on('error', stop);
  port.on('messageerror', stop);
  port.on('exit', code => stop(new Error('Preview worker exited: ' + code)));
  port.on('message', async message => {
    const { id, request, error, body, status, headers } = message;
    if (request) {
      try {
        const response = await handle(...request);
        port.postMessage({ id, status: response.status, headers: [...response.headers], body: response.body },
          response.body ? [response.body] : []);
      } catch (cause) {
        port.postMessage({ id, error: cause });
      }
      return;
    }
    const call = pending.get(id);
    if (!call) return;
    pending.delete(id);
    if (error) call.reject(error);
    else {
      try { call.resolve(new Response(body, { status, headers })); }
      catch (cause) { call.reject(cause); }
    }
  });
  return (...request) => new Promise((resolve, reject) => {
    if (stopped) return reject(stopped);
    const id = serial++;
    pending.set(id, { resolve, reject });
    try { port.postMessage({ id, request }); }
    catch (cause) { pending.delete(id); reject(cause); }
  });
}

export function previewRuntime(api) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { api } });
  const previewFetch = connect(worker, url => {
    if (!String(url).startsWith('file:')) throw new Error('Unexpected network request ' + url);
    return globalThis.fetch(url);
  });
  return { previewFetch, close: () => worker.terminate() };
}

if (parentPort && workerData?.api) {
  const { previewFetch } = await import(workerData.api);
  const load = connect(parentPort, previewFetch);
  globalThis.fetch = url => load(String(url));
}
