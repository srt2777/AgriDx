import { describe } from 'node:test';
import { sessionReaders } from './lib/manual-readers.mjs';

// These HTTP suites assert the response and the store. Decision logging
// has its own isolated tests. Avoid interleaving verbose stdout from two
// API lifecycles with node:test's serialized worker messages.
process.env.DIAGNOSIS_LOG_DECISIONS = 'false';
process.env.DOTENV_CONFIG_QUIET = 'true';

// Await completion, including after hooks, before importing the next
// suite. None of these setup hooks should affect another suite's tests.
for (const file of sessionReaders) {
  await describe(file, async () => {
    await import(new URL('../tests/' + file, import.meta.url).href);
  });
}
