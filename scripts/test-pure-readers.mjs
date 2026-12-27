import { describe } from 'node:test';
import { calculationReaders } from './lib/manual-readers.mjs';

for (const file of calculationReaders) {
  describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
