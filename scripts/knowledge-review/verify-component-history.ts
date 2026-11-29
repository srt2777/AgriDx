import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { octoberComponents } from '../../tests/helpers/historical-component-parts';

const archive = '知识库/整理后的知识库/农用拖拉机知识库';
const hierarchy = JSON.parse(readFileSync(archive + '/hierarchy.json', 'utf8'));
const manifest = JSON.parse(readFileSync(archive + '/采集记录/20261019_烟色耗油后轮四条.json', 'utf8'));
const historical = octoberComponents(hierarchy.components);
const digest = createHash('sha256').update(JSON.stringify(historical)).digest('hex');
assert.equal(digest, manifest.baseline_integrity.components_sha256,
  '十月零件目录与原归档不符，请核对原零件、顺序及别名；可在完整测试前单独复查。');
console.log('[knowledge-review] 十月零件目录指纹一致。');
