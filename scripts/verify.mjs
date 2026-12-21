import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appendSummary, knowledgeCounts } from './lib/github-test-summary.mjs';
import { build } from './build.mjs';
import { checkVersion } from './check-version.mjs';
import { checkKbVersion, KB_VERSION_FILE } from './kb-version.mjs';
import { checkTractorLearning } from './check-tractor-learning.mjs';
import { typecheck } from './typecheck.mjs';
import { runTests } from './run-tests.mjs';
import { main, rootDir, run, runPackageBin } from './lib/process.mjs';

main(() => {
  checkVersion();
  checkKbVersion();
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_STEP_SUMMARY) {
    appendSummary(knowledgeCounts(JSON.parse(readFileSync(path.join(rootDir, KB_VERSION_FILE), 'utf8'))));
  }
  checkTractorLearning();
  run(process.execPath, ['--import', 'tsx', 'scripts/knowledge-review/verify-component-history.ts']);
  typecheck();
  runTests();
  runPackageBin('eslint', 'eslint', [
    '.', '--cache', '--cache-location', 'node_modules/.eslintcache', '--report-unused-disable-directives',
  ]);
  build([]);
  appendSummary('**完整验证通过** · 版本、知识库哈希、类型、测试、代码规范和构建均已完成。');
  console.log('[verify] 版本、知识库版本、前后端类型、测试、lint 和完整构建全部通过。');
}, 'verify');
