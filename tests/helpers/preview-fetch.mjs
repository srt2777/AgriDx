import assert from 'node:assert/strict';
import { Worker, parentPort, workerData } from 'node:worker_threads';

/** Compare the complete HTTP entity as it arrives. A mismatch reports its field
 * and byte offset without asking assert to render a multi-megabyte object diff. */
export function catalogComparator(expected, label) {
  let index = 0, fieldOffset = 0, offset = 0;
  function write(value) {
    const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    let start = 0;
    while (start < bytes.length) {
      const field = expected[index];
      if (!field) assert.fail(`${label} has trailing bytes at ${offset}`);
      const count = Math.min(bytes.length - start, field.bytes.length - fieldOffset);
      const actual = bytes.subarray(start, start + count);
      const wanted = field.bytes.subarray(fieldOffset, fieldOffset + count);
      if (!actual.equals(wanted)) {
        const mismatch = actual.findIndex((byte, i) => byte !== wanted[i]);
        assert.fail(`${label} differs in ${field.field} at byte ${offset + mismatch}`);
      }
      start += count; fieldOffset += count; offset += count;
      if (fieldOffset === field.bytes.length) { index++; fieldOffset = 0; }
    }
  }
  function finish() {
    assert.equal(index, expected.length, `${label} ended at byte ${offset} in ${expected[index]?.field}`);
  }
  return { write, finish };
}

let spare;
export async function assertCatalogBody(response, expected, label, local = false) {
  assert.equal(response.status, 200, label);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/, label);
  assert.ok(response.body, label);
  const compare = catalogComparator(expected, label);
  // The catalogue endpoint supports a caller-owned byte buffer. Keeping
  // one backing store per live stream avoids allocating the entire brand
  // tree again for every request. Transferred GETs still use the default
  // reader because MessagePort streams do not preserve BYOB mode.
  const reader = local ? response.body.getReader({ mode: 'byob' }) : response.body.getReader();
  let target = local ? spare ?? new Uint8Array(1024 * 1024) : undefined;
  if (local) spare = undefined;
  try {
    for (;;) {
      const { done, value } = target ? await reader.read(target) : await reader.read();
      if (done) {
        if (target && value?.buffer.byteLength === 1024 * 1024) spare = new Uint8Array(value.buffer);
        break;
      }
      compare.write(value);
      if (target) target = new Uint8Array(value.buffer);
    }
    compare.finish();
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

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

export function previewRuntime(api, partCount) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { api } });
  // The Node reader may block its own event loop. Start it only after
  // *all* successful fixture streams reached the remote consumer.
  let remaining = partCount;
  const inputsRead = new Promise(resolve => {
    worker.on('message', message => {
      if (message.inputRead && --remaining === 0) resolve();
    });
  });
  const previewFetch = connect(worker, url => {
    if (!String(url).startsWith('file:')) throw new Error('Unexpected network request ' + url);
    return globalThis.fetch(url);
  });
  // Keep actual stream reads and comparisons inside the browser worker.
  // No catalog response or expected selection is skipped for HEAD checks.
  async function verifyCatalog(url, expected) {
    const result = await previewFetch({ verifyCatalog: true, url, expected });
    assert.equal(result.status, 204);
  }
  async function verifyChat(requests) {
    const result = await previewFetch({ verifyChat: true, requests });
    assert.equal(result.status, 200);
    return result.json();
  }
  return { previewFetch, inputsRead, verifyCatalog, verifyChat, close: () => worker.terminate() };
}

if (parentPort && workerData?.api) {
  const { previewFetch } = await import(workerData.api);
  const load = connect(parentPort, async (input, ...args) => {
    if (input?.verifyChat === true) {
      const { verifyBrowserChat } = await import('./preview-chat.ts');
      return Response.json(await verifyBrowserChat(previewFetch, input.requests));
    }
    if (input?.verifyCatalog === true) {
      const actual = await previewFetch(input.url);
      await assertCatalogBody(actual, input.expected, 'preview ' + input.url, true);
      return new Response(null, { status: 204 });
    }
    return previewFetch(input, ...args);
  });
  globalThis.fetch = async url => {
    const response = await load(String(url));
    if (!response.ok || !response.body) return response;
    const body = response.body.pipeThrough(new TransformStream({
      flush() { parentPort.postMessage({ inputRead: true }); },
    }));
    return new Response(body, { status: response.status, headers: response.headers });
  };
}
