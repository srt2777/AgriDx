import { readFileSync } from 'node:fs';
import { manualPageTotals } from './shared/manual-page-ledger';
import { releaseFiberFrame } from './scripts/lib/fiber-frame';
import { handAssets } from './scripts/lib/hand-assets';
import { literatureAssetsPlugin } from './scripts/lib/literature-assets.mjs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { versionHistoryPlugin } from './scripts/version-history.mjs';
import { execFileSync } from 'node:child_process';
import { gatewaySourceHash } from './scripts/dev-preview-gateway/hash.mjs';

// A source archive can still be built locally; unknown builds never auto-reload.
function resolveBuildCommit() {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return /^[a-f0-9]{40}$/.test(commit) ? commit : '';
  } catch { return ''; }
}
const buildCommit = resolveBuildCommit();
// Only small counters enter the JS bundle. The full ledger stays behind
// the existing on-demand manual page lookup, even without the live feed.
const ledgerPath = path.join(__dirname, '知识库/整理后的知识库/农用拖拉机知识库/采集记录/拖拉机手册逐页进度.json');
const pageTotals = manualPageTotals(JSON.parse(readFileSync(ledgerPath, 'utf8')));

export default defineConfig({
  define: { __AGRIDX_PAGE_TOTALS__: JSON.stringify(pageTotals), __AGRIDX_DEV_PREVIEW__: 'false', __AGRIDX_BUILD_COMMIT__: JSON.stringify(buildCommit), __AGRIDX_GATEWAY_REQUIRED__: JSON.stringify({ minimumSchema: 2, capabilities: ['onboarding', 'modelList', 'validationState', 'readiness', 'customEndpoint'], sourceHash: gatewaySourceHash() }) },
  plugins: [releaseFiberFrame(), handAssets(__dirname), literatureAssetsPlugin(__dirname), react(), tailwindcss(), versionHistoryPlugin(__dirname), {
    name: 'agridx-build-identity',
    apply: 'build',
    transformIndexHtml: () => buildCommit ? [{ tag: 'meta', attrs: { name: 'agridx-build-commit', content: buildCommit }, injectTo: 'head' as const }] : [],
  }],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src/'),
      '@shared': path.resolve(__dirname, './shared/'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Keep React and helpers used on every page out of the optional 3D bundles.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('postprocessing') || id.includes('/n8ao/')) return 'postfx';
          if (id.includes('node_modules/three/') || id.includes('three-stdlib')) return 'three';
          if (id.includes('@react-three/')) return 'r3f';
        },
      },
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
