export type GraphTransfer = { received: number; total?: number };

// The compressed point index can take over 45 seconds even with a steady
// connection. Bound both a stall and a slow trickle. Never outlive a refresh.
export function graphReadDeadline(controller: AbortController) {
  const cancel = () => controller.abort();
  const limit = setTimeout(cancel, 5 * 60_000);
  let idle = setTimeout(cancel, 45_000);
  function stop() {
    clearTimeout(idle);
    clearTimeout(limit);
    controller.signal.removeEventListener('abort', stop);
  }
  controller.signal.addEventListener('abort', stop, { once: true });
  return {
    advance() {
      clearTimeout(idle);
      if (!controller.signal.aborted) idle = setTimeout(cancel, 45_000);
    },
    stop,
  };
}

// Count bytes only. The normal digest check must finish before decompression,
// validation and display, including when the response comes from the cache.
export function readGraphBytes(response: Response, signal: AbortSignal, notify: (transfer: GraphTransfer) => void) {
  if (!response.body) return response.arrayBuffer();
  const length = Number(response.headers.get('content-length'));
  const encoding = response.headers.get('content-encoding');
  const known = (!encoding || encoding === 'identity') && Number.isSafeInteger(length) && length > 0;
  let received = 0;
  let lastUpdate = -Infinity;
  let reported = 0;
  function report() {
    signal.throwIfAborted();
    reported = received;
    notify({ received, total: known && received <= length ? length : undefined });
  }
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(bytes, output) {
      signal.throwIfAborted();
      if (!bytes.byteLength) return;
      received += bytes.byteLength;
      const now = performance.now();
      if (now - lastUpdate >= 300) {
        lastUpdate = now;
        report();
      }
      output.enqueue(bytes);
    },
    flush() {
      if (reported !== received) report();
    },
  }), { signal });
  return new Response(stream).arrayBuffer();
}
