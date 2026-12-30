import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { updateVersion, parseArguments as start } from '../scripts/version-update.mjs';
import { updateVersionLog, parseArguments as extend } from '../scripts/version-log.mjs';

test('neighbouring changes use one version, with no re-use of historical numbers or closed batches', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'one-feature-'));
  const put = (file, value) => writeFileSync(path.join(directory, file), typeof value === 'string' ? value : JSON.stringify(value));
  const get = (file) => readFileSync(path.join(directory, file), 'utf8');
  try {
    const pkg = { version: '4.1.9' };
    put('package.json', pkg);
    put('package-lock.json', { ...pkg, packages: { '': pkg } });
    put('README.md', '当前项目版本：**4.1.9**');
    put('CHANGELOG.md', '## 4.1.9 — 2026-12-05\n- 更新类型：feature；批次：previous。\n');
    put('version-batches.json', { schema: 1, batches: [
      { id: 'legacy', version: '4.1.10', kind: 'feature' },
      { id: 'previous', version: '4.1.9', kind: 'feature' },
    ] });
    const batch = 'service-1';
    const options = { directory, ...start(['--batch', batch, '--kind', 'feature', '--summary', '部件剖视',
      '--change', '整机定位', '--change', '分解', '--change', '分解']) };
    assert.equal(updateVersion(options).version, '4.1.10');
    assert.equal(updateVersion(options).repeated, true);
    assert.throws(() => updateVersion({ ...options, batch: 'legacy' }), /旧批次/);
    assert.throws(() => updateVersion({ ...options, changes: ['检查'] }), /add-change/);
    assert.throws(() => updateVersion({ ...options, changes: ['bad\n## header'] }), /单行/);
    assert.throws(() => updateVersionLog({ directory, batch: 'previous', additions: ['分解'] }), /当前批次/);
    const later = { directory, ...extend(['--batch', batch, '--add-change', '分解', '--add-change', '检查']) };
    assert.equal(updateVersionLog(later).changed, true);
    assert.equal(updateVersionLog(later).changed, false);
    assert.equal(JSON.parse(get('version-batches.json')).batches.length, 3);
    assert.match(get('CHANGELOG.md'), /### 详细改动\n\n- 整机定位\n- 分解\n- 检查\n\n### 知识库变化/);
    updateVersionLog({ directory, batch, deploy: '开发站已验收', replace: true });
    assert.throws(() => updateVersionLog({ directory, batch, additions: ['外观'] }), /部署记录/);
    assert.throws(() => updateVersionLog({ directory, batch, additions: ['a\nb'] }), /单行/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
