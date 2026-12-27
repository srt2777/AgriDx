import { readArchiveHierarchy } from './server/knowledge/archive-index.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { getKnowledgeCatalog } from './server/knowledge/catalog.ts';

// Run from the target checkout with node --import tsx --input-type=module - batch.jsonl < this-file.
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse);
const directory = '知识库/整理后的知识库/农用拖拉机知识库';
const hierarchy = JSON.parse(readArchiveHierarchy(directory));
const sourceModels = new Map(JSON.parse(readFileSync(directory + '/sources.json', 'utf8'))
  .map(source => [source.source_id, source.models ?? []]));
const links = new Map(hierarchy.entries.map(row => [row.entry_id, row.components]));
const groups = new Map();
const seen = new Set();
let checks = 0;
let exclusionChecks = 0;
for (const row of rows) {
  const id = row.entry_id;
  assert.ok(id && !seen.has(id), '缺少或重复的条目编号 ' + id);
  seen.add(id);
  assert.ok(row.brand && row.models?.length && row.source_id && row.locator && links.get(id)?.length, id);
  const eligible = new Set(row.models);
  const sameManual = new Set([...eligible, ...(sourceModels.get(row.source_id) ?? [])]);
  for (const model of sameManual) {
    for (const { component_id: component, part_ids: parts } of links.get(id)) {
      for (const part of [undefined, ...parts]) {
        const filters = { brand: row.brand, model, component, part };
        const key = JSON.stringify(filters);
        if (!groups.has(key)) groups.set(key, { filters, expected: [], excluded: [] });
        const group = groups.get(key);
        if (eligible.has(model)) {
          group.expected.push(row);
          checks++;
        } else {
          group.excluded.push(id);
          exclusionChecks++;
        }
      }
    }
  }
}
for (const { filters, expected, excluded } of groups.values()) {
  let selected;
  try {
    selected = getKnowledgeCatalog(filters).selected.entries;
  } catch (error) {
    if (expected.length || !(error instanceof RangeError) || !filters.component) throw error;
    // A part or component exclusive to a different drive type may be absent from
    // the menu entirely. Require the model itself to resolve and prove that
    // each excluded record is absent even without the component/part filter.
    selected = getKnowledgeCatalog({ brand: filters.brand, model: filters.model }).selected.entries;
  }
  const entries = new Map(selected.map(e => [e.entryId, e]));
  for (const row of expected) {
    const entry = entries.get(row.entry_id);
    assert.ok(entry?.content?.trim() && entry.sourceId === row.source_id && entry.locator === row.locator && entry.title === row.title, row.entry_id + ' ' + JSON.stringify(filters));
  }
  for (const id of excluded) {
    assert.ok(!entries.has(id), id + ' 错用了同册其他机型的资料 ' + JSON.stringify(filters));
  }
}
console.log(JSON.stringify({ entries: seen.size, checks, exclusionChecks, catalogQueries: groups.size }));
