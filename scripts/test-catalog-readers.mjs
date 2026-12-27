import { describe } from 'node:test';
import { catalogReaders } from './lib/manual-readers.mjs';

for (const file of catalogReaders) {
  describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
