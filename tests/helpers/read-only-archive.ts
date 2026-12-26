import { loadArchive } from '../../server/knowledge/archive';

// These suites compare historical batches against a separate standalone read,
// not the retriever under test. Keep exactly one copy per test process. Do not
// keep the raw JSON parts or share this fixture with reload/mutation tests.
let entries: ReturnType<typeof loadArchive>['chunks'] | undefined;
export function readOnlyArchive() {
  if (!entries) {
    const { chunks } = loadArchive();
    for (const chunk of chunks) Object.freeze(chunk);
    entries = chunks;
  }
  return Object.freeze(entries);
}
