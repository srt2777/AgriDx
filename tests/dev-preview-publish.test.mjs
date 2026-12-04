import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('development artifacts publish large assets with Git and retain older hashed assets', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'agridx-preview-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const source = path.join(temp, 'source');
  const remote = path.join(temp, 'remote.git');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(temp, 'gitconfig'), GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'example/agridx' };
  delete env.GH_TOKEN;
  fs.mkdirSync(source);
  const git = (args, cwd = source) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(['init', '-q', '--initial-branch=main']);
  git(['init', '-q', '--bare', remote]);
  git(['config', '--global', `url.${pathToFileURL(remote).href}.insteadOf`, 'https://github.com/example/agridx.git']);
  git(['config', '--global', 'user.name', 'Development preview fixture']);
  git(['config', '--global', 'user.email', 'preview@example.test']);
  git(['config', 'uploadpack.allowFilter', 'true'], remote);
  for (const relative of ['scripts/publish-preview-artifact.mjs', 'scripts/lib/process.mjs']) {
    const destination = path.join(source, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(relative, destination);
  }
  git(['add', 'scripts']);
  git(['commit', '-qm', 'Source fixture']);
  const head = git(['rev-parse', 'HEAD']);
  git(['remote', 'add', 'origin', 'https://github.com/example/agridx.git']);
  git(['push', '-q', 'origin', 'main']);

  const output = path.join(source, 'dist-preview');
  const assets = path.join(output, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(output, 'index.html'), '<main>Preview fixture</main>');
  fs.writeFileSync(path.join(output, 'dev-preview.json'), JSON.stringify({ repository: 'example/agridx', branch: 'main', commit: head, version: '1.0.0' }));
  fs.writeFileSync(path.join(assets, 'previous.js'), 'export default 1;');
  const publish = () => execFileSync(process.execPath, ['scripts/publish-preview-artifact.mjs'], { cwd: source, env, encoding: 'utf8' });
  const tip = () => git(['rev-parse', 'refs/heads/dev-preview-built'], remote);
  publish();
  const first = tip();

  fs.unlinkSync(path.join(assets, 'previous.js'));
  const large = path.join(assets, 'current.js');
  fs.writeFileSync(large, '');
  const bytes = 76 * 1024 * 1024;
  fs.truncateSync(large, bytes);
  publish();
  const second = tip();
  assert.equal(git(['rev-parse', `${second}^`], remote), first);
  assert.equal(git(['cat-file', '-s', `${second}:assets/current.js`], remote), String(bytes));
  assert.equal(git(['show', `${second}:assets/previous.js`], remote), 'export default 1;');
  assert.match(publish(), /Artifact is already current/);
  assert.equal(tip(), second);
});
