import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { rootDir, runPackageBin } from './lib/process.mjs';
import { previewCardAssets } from './lib/card-archive.mjs';
import { knowledgeSnapshotPlugin } from './lib/dev-preview.mjs';

const { version } = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim();
const branch = process.env.GITHUB_REF_NAME || execFileSync('git', ['branch', '--show-current'], { cwd: rootDir, encoding: 'utf8' }).trim();
const repository = process.env.GITHUB_REPOSITORY || 'srt2777/AgriDx';
const release = { version, commit, branch, repository, builtAt: new Date().toISOString() };
runPackageBin('typescript', 'tsc', ['-b', 'tsconfig.app.json']);
const directory = mkdtempSync(path.join(tmpdir(), 'agridx-knowledge-view-'));
try {
  const receipt = path.join(directory, 'retrieval-digest');
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/export-knowledge-view.ts', directory, release.builtAt, '--diagnosis'],
    { cwd: rootDir, stdio: 'inherit' });
  const manifest = JSON.parse(readFileSync(path.join(directory, 'knowledge-view.json'), 'utf8'));
  const retrieval = readFileSync(receipt, 'utf8');
  rmSync(receipt);
  if (!/^[a-f0-9]{64}$/.test(retrieval)) throw new Error('Missing compiled retrieval digest');
  await build({
    root: rootDir, configFile: path.join(rootDir, 'vite.config.ts'), base: '/',
    worker: { format: 'es', plugins: () => [knowledgeSnapshotPlugin({}, { compiled: true })] },
    plugins: [knowledgeSnapshotPlugin({}, { compiled: true }), previewCardAssets(rootDir)],
    define: {
      __AGRIDX_KNOWLEDGE_VIEW__: JSON.stringify(manifest),
      __AGRIDX_RETRIEVAL__: JSON.stringify(retrieval),
      __AGRIDX_DEV_PREVIEW__: 'true',
      __AGRIDX_PREVIEW_RELEASE__: JSON.stringify(release),
    },
    build: { outDir: 'dist-preview', emptyOutDir: true },
  });
  cpSync(directory, path.join(rootDir, 'dist-preview/assets'), { recursive: true });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
writeFileSync(path.join(rootDir, 'dist-preview/dev-preview.json'), `${JSON.stringify(release, null, 2)}\n`);
writeFileSync(path.join(rootDir, 'dist-preview/.nojekyll'), '');
console.log(`[dev-preview] ${version} ${branch} ${commit}`);
