import { diagnosisChannel } from './diagnosis-channel';
import { runDiagnosis as local } from './diagnosis';
import { releaseCompiledIndex } from '../../server/knowledge/retriever';
import { prepareCompiledRetrieval, releaseCompiledRetrieval } from './compiled-retrieval';

const channel = diagnosisChannel(
  () => new Worker(new URL('./diagnosis-worker.ts', import.meta.url), { type: 'module' }),
  async (input, signal) => {
    // Compatibility for browsers which cannot start a module worker.
    await prepareCompiledRetrieval(signal, input.request);
    signal?.throwIfAborted();
    return local(input, signal);
  },
  90_000,
  () => {
    releaseCompiledIndex();
    releaseCompiledRetrieval();
  },
);
window.addEventListener('agridx:release-diagnosis', channel.release);
window.addEventListener('pagehide', channel.release);
export const runDiagnosis = channel.run;
