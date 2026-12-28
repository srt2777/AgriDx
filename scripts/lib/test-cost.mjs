import { basename } from 'node:path';

// Report one line per slow test process. The node:test reporter can buffer
// the output of a completed file behind an unrelated, slower one. Measure
// the worker itself so that waiting time is not charged to that next file.
const file = basename(process.argv[1] ?? '');
if (process.env.NODE_TEST_CONTEXT && /^(?:.+\.test\.(?:ts|mjs)|test-[\w-]+\.mjs)$/.test(file)) {
  process.once('exit', () => {
    const elapsed = Math.round(process.uptime());
    if (elapsed < 10) return;
    const { maxRSS, userCPUTime, systemCPUTime } = process.resourceUsage();
    console.log('[test-cost] %s seconds=%d cpuSeconds=%d peakMiB=%d',
      file, elapsed, Math.round((userCPUTime + systemCPUTime) / 1e6), Math.round(maxRSS / 1024));
  });
}
