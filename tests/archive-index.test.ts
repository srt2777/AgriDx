import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve, stats } from '../server/knowledge/retriever';
import { resolveScope } from '../server/knowledge/scope';
import { peekKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { marketContext, equipmentContext } from '../scripts/knowledge-review/manual-query-context';

// Keep the exhaustive archive check in its own early test file so it starts
// alongside the rest of the suite instead of joining the slowest checks late.
test('indexes each archived entry exactly once and preserves the 9 existing chunks', () => {
  loadKnowledgeBase();
  const indexed = fs.readFileSync('知识库/整理后的知识库/农用拖拉机知识库/entries.jsonl', 'utf8')
    .trim().split(/\r?\n/).map((line) => JSON.parse(line) as {
      entry_id: string; source_id: string; title: string; brand: string; model: string; models?: string[]; entry_type: string; required_manual_number?: string; required_brake_system?: 'air';
    });
  const sources = JSON.parse(fs.readFileSync('知识库/整理后的知识库/农用拖拉机知识库/sources.json', 'utf8')) as {
    source_id: string; models?: string[]; minimum_machine_serial?: string; required_market?: string; required_manual_issue?: string;
  }[];
  const sourceModels = new Map(sources.map((source) => [source.source_id, source.models]));
  const serialLimits = new Map(sources.map(source => [source.source_id, source.minimum_machine_serial]));
  const sourceById = new Map(sources.map(source => [source.source_id, source]));
  const entryText = new Map(peekKnowledgeSnapshot()!.chunks.map(chunk => [chunk.entryId, chunk.text]));
  assert.equal(stats().archivedEntries, indexed.length);
  assert.equal(stats().chunks, indexed.length + stats().learningEntries + 9);
  // Source model ranges repeat across entries. Scope aliases are fixed for this snapshot.
  const rangeModelsBySource = new Map<string, Set<string>>();
  const entries = indexed.map(({ entry_id, source_id, title, brand, model, models, entry_type, required_manual_number, required_brake_system }) => {
    let exactModel = models?.[0] ?? sourceModels.get(source_id)?.[0] ?? model;
    // Validate every indexed record through direct lookup. Natural-language
    // ranking is covered by targeted tests and should not be repeated for every row.
    const minimum = serialLimits.get(source_id);
    const query = marketContext(sourceById.get(source_id)) + ['查阅 ' + entry_id,
      required_manual_number && '随车手册 ' + required_manual_number,
      minimum && '整机序列号 ' + minimum, required_brake_system === 'air' && '实车装有气制动',
      equipmentContext(title, entryText.get(entry_id) ?? '')].filter(Boolean).join('，');
    const lookup = (question: string) => retrieve(question, 1, { machineType: '拖拉机', brand, model: exactModel })
      .find(item => item.entryId === entry_id && item.entryType !== '通识学习');
    let chunk = lookup(query);
    if (!chunk) {
      // Some earlier cards express the applicable equipment in the title.
      // Use it only for that fallback: decal and figure numbers in titles can
      // otherwise be interpreted as a requested publication or machine model.
      const range = sourceModels.get(source_id);
      const titleModels = resolveScope(title, {}).models.filter(item => !['国三', '国四'].includes(item));
      let rangeModels = rangeModelsBySource.get(source_id);
      if (range && titleModels.length > 1 && !rangeModels) {
        rangeModels = new Set(range.flatMap(item => resolveScope('', { model: item }).models));
        rangeModelsBySource.set(source_id, rangeModels);
      }
      if (range && titleModels.length > 1 && titleModels.every(item => rangeModels?.has(item))) {
        exactModel = (entry_type === '资料索引' ? range : titleModels).join('/');
      }
      chunk = lookup(query + '，' + title);
    }
    assert.ok(chunk, `Expected archived entry ${entry_id} for ${brand} ${exactModel}`);
    assert.ok(chunk.sourceId);
    assert.deepEqual(chunk.indexedReference, { entryId: chunk.entryId, sourceId: chunk.sourceId });
    assert.ok(chunk.sourceUrl);
    assert.ok(chunk.originalPath);
    assert.ok(chunk.locator);
    assert.ok(chunk.version);
    assert.ok(chunk.scopeBoundary);
    assert.ok(chunk.status);
    return chunk.entryId;
  });
  assert.equal(new Set(entries).size, indexed.length);
});
