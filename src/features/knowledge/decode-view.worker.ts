import { decodeView, type DecodeJob } from './decode-view';

const port = globalThis as unknown as Pick<Worker, 'postMessage' | 'onmessage'>;
port.onmessage = async ({ data }: MessageEvent<DecodeJob>) => {
  try {
    const result = await decodeView(data, new AbortController().signal, rows => port.postMessage({ rows }));
    port.postMessage({ result });
  } catch (error) {
    port.postMessage({ error: error instanceof Error ? error.message : 'Invalid knowledge asset' });
  }
};
// Keep ownership of the compressed bytes on the main thread until this
// module is ready, so a blocked worker can fall back without another fetch.
port.postMessage({ ready: true });
