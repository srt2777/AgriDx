import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appendSummary, knowledgeCounts } from './lib/github-test-summary.mjs';
import { checkVersion } from './check-version.mjs';
import { KB_VERSION_FILE } from './kb-version.mjs';
import { checkTractorLearning } from './check-tractor-learning.mjs';
import { runTests } from './run-tests.mjs';
import { rootDir } from './lib/process.mjs';

// The two builds write to disjoint, ignored output directories. Both
// already run the full TypeScript compiler. Check the Vite project and
// lint sources alongside them, then run the tests on their own.
function check(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: rootDir, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(args[0] + ' 执行失败 (' + (signal ?? code) + ')'));
    });
  });
}

async function verify() {
  checkVersion();
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY) {
    appendSummary(knowledgeCounts(JSON.parse(readFileSync(path.join(rootDir, KB_VERSION_FILE), 'utf8'))));
  }
  checkTractorLearning();
  // The archive audit only reads source files. It can overlap compilation
  // without touching either output. Keep all failures fatal and wait for
  // every process before opening the integration readers.
  const results = await Promise.allSettled([
    check(['scripts/kb-version.mjs']),
    check(['--import', 'tsx', 'scripts/knowledge-review/verify-component-history.ts']),
    check(['scripts/build.mjs', '--client']),
    check(['scripts/build.mjs', '--server']),
    check(['node_modules/typescript/bin/tsc', '-p', 'tsconfig.node.json', '--noEmit']),
    check(['node_modules/eslint/bin/eslint.js', '.', '--cache', '--cache-location',
      'node_modules/.eslintcache', '--report-unused-disable-directives']),
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  await runTests();
  appendSummary('**完整验证通过** · 版本、知识库哈希、类型、测试、代码规范和构建均已完成。');
  console.log('[verify] 版本、知识库版本、前后端类型、测试、lint 和完整构建全部通过。');
}

verify().catch(error => {
  console.error('[verify]', error.message);
  process.exitCode = 1;
});
