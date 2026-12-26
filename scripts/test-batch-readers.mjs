import { describe } from 'node:test';
import { batchReaders } from './lib/manual-readers.mjs';

for (const file of batchReaders) {
  describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
