import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appendSummary, knowledgeCounts } from './lib/github-test-summary.mjs';
import { build } from './build.mjs';
import { checkVersion } from './check-version.mjs';
import { checkKbVersion, KB_VERSION_FILE } from './kb-version.mjs';
import { checkTractorLearning } from './check-tractor-learning.mjs';
import { runTests } from './run-tests.mjs';
import { rootDir, run } from './lib/process.mjs';

// Keep mutations and tests sequential. Lint and type checking read the same
// sources independently. Wait for both and fail closed on either error.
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
  checkKbVersion();
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY) {
    appendSummary(knowledgeCounts(JSON.parse(readFileSync(path.join(rootDir, KB_VERSION_FILE), 'utf8'))));
  }
  checkTractorLearning();
  run(process.execPath, ['--import', 'tsx', 'scripts/knowledge-review/verify-component-history.ts']);
  const results = await Promise.allSettled([
    check(['scripts/typecheck.mjs']),
    check(['node_modules/eslint/bin/eslint.js', '.', '--cache', '--cache-location',
      'node_modules/.eslintcache', '--report-unused-disable-directives']),
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  runTests();
  build([]);
  appendSummary('**完整验证通过** · 版本、知识库哈希、类型、测试、代码规范和构建均已完成。');
  console.log('[verify] 版本、知识库版本、前后端类型、测试、lint 和完整构建全部通过。');
}

verify().catch(error => {
  console.error('[verify]', error.message);
  process.exitCode = 1;
});
