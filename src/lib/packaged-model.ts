/** Bundled self-contained GLBs only. A tab from an earlier build must not
 * label the current model with an older machine's catalogue or dimensions. */
export async function readPackagedModel(url: string, signal: AbortSignal, timeout = 45000) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw Error('Model unavailable');
    const data = await response.arrayBuffer();
    controller.signal.throwIfAborted();
    const header = new DataView(data);
    if (data.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== data.byteLength) {
      throw Error('Incomplete model data');
    }
    const revision = /[?&]v=([0-9a-f]{12})(?:&|$)/.exec(url)?.[1];
    if (revision && globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', data);
      controller.signal.throwIfAborted();
      const first = Array.from(new Uint8Array(digest, 0, 6), n => n.toString(16).padStart(2, '0')).join('');
      if (first !== revision) throw Error('Model version mismatch');
    }
    return data;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
