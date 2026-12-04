import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rootDir } from './lib/process.mjs';

const repository = process.env.GITHUB_REPOSITORY || 'srt2777/AgriDx';
const mainRef = 'refs/heads/main';
const previewRef = 'refs/heads/dev-preview-built';
const output = path.join(rootDir, 'dist-preview');
const release = JSON.parse(readFileSync(path.join(output, 'dev-preview.json'), 'utf8'));

function git(cwd, args, input) {
  const authentication = process.env.GH_TOKEN ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : [];
  const result = spawnSync('git', [...authentication, ...args], {
    cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, input, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr.trim() || `Git ${args[0]} failed`);
  return result.stdout;
}

const head = git(rootDir, ['rev-parse', 'HEAD']).trim();
if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || release.commit !== head || release.branch !== 'main' || release.repository !== repository) {
  throw new Error('预览产物必须对应本仓库 main 主干的当前完整提交。');
}

const workspace = mkdtempSync(path.join(os.tmpdir(), 'agridx-preview-'));
try {
  git(workspace, ['init', '--quiet']);
  git(workspace, ['remote', 'add', 'origin', `https://github.com/${repository}.git`]);
  const readRemote = () => new Map(git(workspace, ['ls-remote', '--refs', 'origin', mainRef, previewRef]).trim().split('\n').filter(Boolean)
    .map(line => line.split('\t').reverse()));
  const baseline = readRemote();
  const parent = baseline.get(previewRef);
  if (baseline.get(mainRef) !== head) throw new Error('开发预览源分支已经更新，旧构建不得覆盖最新预览。');
  const existing = new Map();
  if (parent) {
    git(workspace, ['fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', previewRef]);
    if (git(workspace, ['rev-parse', 'FETCH_HEAD']).trim() !== parent) throw new Error('开发预览产物分支已改变，请重跑发布。');
    git(workspace, ['read-tree', parent]);
    for (const row of git(workspace, ['ls-tree', '-r', '-z', parent]).split('\0').filter(Boolean)) {
      const separator = row.indexOf('\t');
      const hash = row.slice(0, separator).split(' ')[2];
      existing.set(row.slice(separator + 1), hash);
    }
  }

  // Git's packed transport handles assets beyond GitHub's REST blob request limit.
  // Start from the old tree so existing tabs can still load their hashed assets.
  const changed = [];
  let fileCount = 0;
  function addFiles(directory = '') {
    for (const entry of readdirSync(path.join(output, directory), { withFileTypes: true })) {
      const relative = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        addFiles(relative);
        continue;
      }
      if (!entry.isFile() || /\.env|^\.git\/|[\r\n\t]/.test(relative)) throw new Error(`Unexpected preview file: ${relative}`);
      const filePath = path.join(output, relative);
      const content = readFileSync(filePath);
      const hash = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
      fileCount++;
      if (existing.get(relative) === hash) continue;
      git(workspace, ['hash-object', '-w', '--no-filters', '--', filePath]);
      changed.push(`100644 ${hash}\t${relative}\0`);
    }
  }
  addFiles();
  if (!changed.length) {
    console.log(`[dev-preview] Artifact is already current for ${head}.`);
  } else {
    git(workspace, ['update-index', '-z', '--index-info'], changed.join(''));
    const tree = git(workspace, ['write-tree', '--missing-ok']).trim();
    const author = process.env.GITHUB_ACTIONS === 'true'
      ? ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'] : [];
    const artifact = git(workspace, [...author, 'commit-tree', tree, ...(parent ? ['-p', parent] : []),
      '-m', `Development preview ${release.version} from ${head}`]).trim();
    const remote = readRemote();
    if (remote.get(mainRef) !== head || remote.get(previewRef) !== parent) throw new Error('预览源或产物分支已改变，请重跑发布。');
    git(workspace, ['push', 'origin', `${artifact}:${previewRef}`]);
    console.log(`[dev-preview] Published ${changed.length} changed files (${fileCount} current files); source ${head}; artifact ${artifact}`);
  }
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
