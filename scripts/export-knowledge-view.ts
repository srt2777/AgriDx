import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { knowledgePointsJson } from '../server/knowledge/points';
import type { LibraryEntry } from '../shared/knowledge-catalog';
import { assertCatalogGeneration, checkedPoints, isViewManifest, libraryPosition, type KnowledgeViewManifest } from '../shared/knowledge-view';

// Run in a separate process so Vite never retains the offline index alongside its own bundle.
const directory = process.argv[2];
const builtAt = process.argv[3] ?? new Date().toISOString();
const snapshot = loadKnowledgeSnapshot();
const catalog = snapshot.getCatalog();
const { archivedEntries, learningEntries, entries } = catalog.totals;
const revision = { kbVersion: snapshot.kbVersion, snapshotSha256: snapshot.snapshotSha256, archivedEntries, learningEntries };
const points = checkedPoints(JSON.parse(knowledgePointsJson()), revision);
const titles = new Map<string, [string, string]>();
for (const group of points.groups) for (const [id, title] of group.entries) titles.set(id, [title, group.collection]);
const emit = (value: unknown) => {
  const compressed = gzipSync(JSON.stringify(value));
  const sha = createHash('sha256').update(compressed).digest('hex');
  if (directory) writeFileSync(join(directory, 'knowledge-view-' + sha + '.bin'), compressed);
  return sha;
};
const pageSize = snapshot.getCatalog({ collection: 'all' }).library!.pageSize;
const rowsPerShard = pageSize * 25;
const ids: string[] = [], shards: string[] = [];
const counts = { archive: 0, learning: 0 };
let records: LibraryEntry[] = [];
for (let page = 1; (page - 1) * pageSize < entries; page++) {
  const library = snapshot.getCatalog({ collection: 'all', page: String(page) }).library!;
  if (library.page !== page || library.total !== entries) throw new Error('Catalog changed during graph export');
  for (const entry of library.entries) {
    const graph = titles.get(entry.entryId);
    if (!graph || graph[0] !== entry.title || graph[1] !== entry.collection ||
        ids.length !== libraryPosition(counts[entry.collection]++, entry.collection, revision)) {
      throw new Error('Inconsistent graph point or library order for ' + entry.entryId);
    }
    titles.delete(entry.entryId);
    ids.push(entry.entryId);
    records.push(entry);
    if (records.length === rowsPerShard) { shards.push(emit(records)); records = []; }
  }
}
if (records.length) shards.push(emit(records));
if (titles.size || ids.length !== entries) throw new Error('Incomplete graph index');
const published = { catalog, pageSize, rowsPerShard, directory: emit(ids), shards };
const manifest: KnowledgeViewManifest = { schema: 1, builtAt, ...revision, chunks: snapshot.chunks.length,
  catalog: emit(published), points: emit(points) };
if (!isViewManifest(manifest)) throw new Error('Cannot publish an unidentified knowledge generation');
assertCatalogGeneration(published, manifest);
if (directory) writeFileSync(join(directory, 'knowledge-view.json'), JSON.stringify(manifest) + '\n');
console.log(JSON.stringify(manifest));
