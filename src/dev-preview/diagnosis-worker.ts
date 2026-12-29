import { prepareCompiledRetrieval } from './compiled-retrieval';
import { runDiagnosis, type PreviewDiagnosis } from './diagnosis';

// Only public knowledge is kept between turns. Private memory, conflict checks
// and persistence remain on the page. The client serializes turns per worker.
const port = globalThis as unknown as Pick<Worker, 'postMessage' | 'onmessage'>;
port.onmessage = async ({ data }: MessageEvent<PreviewDiagnosis>) => {
  try {
    await prepareCompiledRetrieval(undefined, data.request);
    const payload = await runDiagnosis(data);
    port.postMessage({ payload });
  } catch {
    // Never copy the question or private history into an error message.
    port.postMessage({ failed: true });
  }
};
port.postMessage({ ready: true });
