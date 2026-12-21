import fs from 'node:fs';
import type { TestContext } from 'node:test';

/** Observe every read while retaining at most the latest return value. None
 * of the snapshot tests inspect the mock log, which otherwise holds complete
 * copies of each generation's index files until the end of a reload loop. */
export function observeSnapshotReads(t: TestContext, read: (...args: Parameters<typeof fs.readFileSync>) => string | Buffer) {
  const clearPrevious = (): void => { observed.mock.resetCalls(); };
  const observed = t.mock.method(fs, 'readFileSync', (...args: Parameters<typeof fs.readFileSync>) => {
    clearPrevious();
    return read(...args);
  });
  return observed;
}
