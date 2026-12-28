import { loadKnowledgeSnapshot } from '../../server/knowledge/snapshot';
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

// Surface the first invalid source, row or edition before spawning all
// readers. An invalid generation is deliberately never cached, so a
// failure deep in the index otherwise repeats in every integration test.
const expected = JSON.parse(readFileSync(archive + '/kb-version.json', 'utf8')).counts;
const loaded = loadKnowledgeSnapshot().getCatalog().totals;
assert.equal(loaded.archivedEntries, expected.archive, '正式索引与目录条数不一致');
assert.equal(loaded.learningEntries, expected.learning, '学习资料与目录条数不一致');
console.log('[knowledge-review] 目录载入通过，正式归档 %d 条，通识 %d 条。', loaded.archivedEntries, loaded.learningEntries);
