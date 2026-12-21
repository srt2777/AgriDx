import { describe } from 'node:test';
import { manualReaders } from './lib/manual-readers.mjs';

// Keep the per-file hooks inside their own suite. The modules register the
// original node:test cases. A failed import fails its suite and the run.
for (const file of manualReaders) {
  describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
