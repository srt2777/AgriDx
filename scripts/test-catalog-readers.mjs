import { describe } from 'node:test';
import { catalogReaders } from './lib/manual-readers.mjs';

// The first suite owns its loopback server. Wait for after() before
// importing another suite so the server and its mocks cannot overlap.
process.env.DOTENV_CONFIG_QUIET = 'true';
for (const file of catalogReaders) {
  await describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
