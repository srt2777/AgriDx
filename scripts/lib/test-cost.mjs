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

// Sample only the expensive verification processes. A local Session does
// not open a debug port. Report aggregate frames, never call arguments,
// source paths, source text or application data.
if (process.env.GITHUB_ACTIONS === 'true' && process.env.NODE_TEST_CONTEXT &&
    process.platform === 'linux' && !process.env.NODE_V8_COVERAGE &&
    ['test-browser-preview.mjs', 'test-batch-readers.mjs', 'chat-api.test.ts', 'test-manual-readers.mjs'].includes(file)) {
  const { Session } = await import('node:inspector');
  const session = new Session();
  function summarize(nodes) {
    const frames = new Map(nodes.map(node => [node.id, node]));
    const inclusive = new Map(), own = new Map();
    const parents = new Map();
    for (const node of nodes) for (const child of node.children ?? []) parents.set(child, node.id);
    let samples = 0;
    for (let frame of nodes) {
      const hits = frame.hitCount;
      if (!hits || frame.callFrame.functionName === '(idle)') continue;
      samples += hits;
      const stack = new Set();
      for (let leaf = true; frame; leaf = false) {
        const info = frame.callFrame;
        const name = info.functionName.replace(/[^A-Za-z0-9_() .-]/g, '').slice(0, 48) || 'anonymous';
        const label = name + '@' + basename(info.url.split('?')[0]).replace(/[^A-Za-z0-9_.-]/g, '').slice(-36) + ':' + (info.lineNumber + 1);
        if (leaf) own.set(label, (own.get(label) ?? 0) + hits);
        if (!stack.has(label)) inclusive.set(label, (inclusive.get(label) ?? 0) + hits);
        stack.add(label);
        frame = frames.get(parents.get(frame.id));
      }
    }
    const rank = (counts, count) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, count)
      .map(([label, hits]) => [label, Math.round(hits * 1000 / samples) / 10]);
    console.log('[test-samples] %s %j', file, { samples, own: rank(own, 16), inclusive: rank(inclusive, 32) });
  }
  try {
    session.connect();
    session.post('Profiler.enable');
    session.post('Profiler.setSamplingInterval', { interval: 12000 });
    session.post('Profiler.start');
    process.once('exit', () => {
      session.post('Profiler.stop', (error, response) => {
        if (!error && response?.profile?.nodes) summarize(response.profile.nodes);
      });
      session.disconnect();
    });
  } catch {
    session.disconnect();
  }
}
