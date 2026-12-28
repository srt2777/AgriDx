import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { archiveEntryFiles, readArchiveHierarchy } from '../../server/knowledge/archive-index.mjs';
import { createKnowledgeSnapshot } from '../../scripts/lib/dev-preview.mjs';

const root = '知识库/整理后的知识库/农用拖拉机知识库';
export const faultCollectionId = 'tractor-fault-1000-20261014';
interface RecordId { entry_id: string; collection_id?: string; knowledge_path: string }

// Inspect one immutable browser build before loading the live retrieval index.
// Retain only these two historical slices, never the full text across tests.
// Both tests keep independent on-disk selections for their comparisons.
function inspectBrowser() {
  const manifest = JSON.parse(readFileSync(`${root}/采集记录/20261015_新增2000条正文知识.json`, 'utf8')) as {
    entries: { entry_id: string }[];
  };
  const ids = new Set(manifest.entries.map(entry => entry.entry_id));
  const snapshot = createKnowledgeSnapshot();
  const cards = new Map<string, string>();
  const rows: RecordId[] = [];
  let cases = 0;
  let total = 0;
  for (const file of archiveEntryFiles(root)) {
    const name = `${root}/${file}`;
    const text = snapshot[`/${name}`];
    // Check the entire shard including whitespace, ordering and unrelated rows.
    assert.ok(text === readFileSync(name).toString('utf8'), name);
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const row = JSON.parse(line) as RecordId;
      total++;
      const isCase = row.collection_id === faultCollectionId;
      const isFact = ids.has(row.entry_id);
      if (isCase) cases++;
      if (isFact) rows.push(row);
      if (isCase || isFact) cards.set(row.knowledge_path, snapshot[`/${row.knowledge_path}`]);
    }
  }
  assert.equal(snapshot[`/${root}/hierarchy.json`], readArchiveHierarchy(root));
  assert.equal(snapshot[`/${root}/sources.json`], readFileSync(`${root}/sources.json`, 'utf8'));
  return { cases, total, rows, cards };
}

export const historicalBrowser = inspectBrowser();
