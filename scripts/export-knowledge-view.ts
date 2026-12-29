import { hashArchiveParts } from '../server/knowledge/snapshot-sha';
import { decodeArchiveHierarchy, iterateArchiveHierarchy } from '../server/knowledge/archive-index.mjs';
import { indexSearchBlock } from '../shared/library-search-index';
import { exportCompiledRetrieval } from './lib/export-compiled-retrieval';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { asEntry } from '../server/knowledge/catalog-data';
import { linksForSource, type HierarchyRecord } from '../server/knowledge/common';
import { isCommonDefinition } from '../shared/common-knowledge';
import { knowledgeIdTokens, librarySearchText } from '../shared/catalog-selection';
import type { CatalogProfile, LibraryRecord, LibraryText, PublishedFilters } from '../shared/knowledge-view';
import { knowledgePointsJson } from '../server/knowledge/points';
import type { LibraryEntry } from '../shared/knowledge-catalog';
import { indexLibraryEntries } from '../shared/library-entry-index';
import { assertCatalogGeneration, checkedPoints, isViewManifest, libraryPosition, type KnowledgeViewManifest } from '../shared/knowledge-view';

// Run in a separate process so Vite never retains the offline index alongside its own bundle.
const directory = process.argv[2];
const builtAt = process.argv[3] ?? new Date().toISOString();
const root = '知识库/整理后的知识库/农用拖拉机知识库';
const sourceText = readFileSync(join(root, 'sources.json'), 'utf8');
const hierarchy = decodeArchiveHierarchy(root, file => readFileSync(join(root, file), 'utf8'), hashArchiveParts);
const definition = readFileSync(join(root, '通用框架.json'), 'utf8');
const byId = new Map<string, HierarchyRecord>();
for (const row of (hierarchy.value as { entries: HierarchyRecord[] }).entries) byId.set(row.entry_id, row);
const common: unknown = JSON.parse(definition);
if (!isCommonDefinition(common)) throw new Error('Cannot export an invalid catalog framework');
const snapshot = loadKnowledgeSnapshot();
const catalog = snapshot.getCatalog();
const { archivedEntries, learningEntries, entries } = catalog.totals;
const revision = { kbVersion: snapshot.kbVersion, snapshotSha256: snapshot.snapshotSha256, archivedEntries, learningEntries };
const graphText = knowledgePointsJson();
const points = checkedPoints(JSON.parse(graphText), revision);
const titles = new Map<string, [string, string]>();
for (const group of points.groups) for (const [id, title] of group.entries) titles.set(id, [title, group.collection]);
const emit = (value: unknown) => emitJson(JSON.stringify(value));
function emitJson(text: string) {
  const compressed = gzipSync(text);
  const sha = createHash('sha256').update(compressed).digest('hex');
  if (directory) writeFileSync(join(directory, 'knowledge-view-' + sha + '.bin'), compressed);
  return sha;
}
const pageSize = snapshot.getCatalog({ collection: 'all' }).library!.pageSize;
const rowsPerShard = pageSize * 25;
const ids: string[] = [], shards: string[] = [];
const counts = { archive: 0, learning: 0 };
const filters: PublishedFilters = { common, primary: [], alternatives: {}, profiles: [], mentions: [] };
function indexText(entry: LibraryEntry, edition = 0) {
  const text = librarySearchText(entry);
  const id = entry.entryId.normalize('NFKC').toLocaleLowerCase();
  for (const token of new Set(knowledgeIdTokens(text))) {
    if (!id.includes(token)) filters.mentions.push([ids.length, edition, token]);
  }
  return text;
}
const profiles = new Map<string, number>();
function profileIndex(entry: LibraryEntry) {
  const profile: CatalogProfile = entry.collection === 'learning'
    ? { collection: entry.collection, topic: entry.topic, learningKind: entry.learningKind }
    : { collection: entry.collection, brand: entry.brand, models: entry.models, entryType: entry.entryType, roles: entry.roles,
      configuration: entry.configuration, driveConfiguration: entry.driveConfiguration, emissionStage: entry.emissionStage,
      links: linksForSource(byId.get(entry.entryId)!, entry.sourceId) };
  const key = JSON.stringify(profile);
  if (!profiles.has(key)) {
    profiles.set(key, filters.profiles.length);
    filters.profiles.push(profile);
  }
  return profiles.get(key)!;
}
// Group normalized text separately. A global query can scan one short block at a time
// without retaining all evidence bodies or reimplementing the diagnostic engine.
const rowsPerSearchBlock = rowsPerShard * 10;
const search: string[] = [];
const bitsets: string[] = [];
let terms: LibraryText[] = [];
function finishBlock() {
  bitsets.push(Buffer.from(indexSearchBlock(terms)).toString('base64'));
  search.push(emit(terms));
  terms = [];
}
let records: LibraryRecord[] = [];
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
    const alternates = snapshot.getEntry(entry.entryId)?.editionEvidence;
    filters.primary.push(profileIndex(entry));
    if (alternates?.length) {
      const views: LibraryEntry[] = alternates.map(chunk => {
        if (!chunk.brand || !chunk.models?.length || chunk.entryId !== entry.entryId) throw new Error('Unidentified edition');
        return { ...asEntry(chunk), collection: 'archive', brand: chunk.brand, models: chunk.models };
      });
      filters.alternatives[ids.length] = views.map(profileIndex);
      const row = [entry, ...views];
      records.push(row);
      terms.push(row.map(indexText));
    } else {
      records.push(entry);
      terms.push(indexText(entry));
    }
    ids.push(entry.entryId);
    if (terms.length === rowsPerSearchBlock) finishBlock();
    if (records.length === rowsPerShard) { shards.push(emit(records)); records = []; }
  }
}
if (records.length) shards.push(emit(records));
if (terms.length) finishBlock();
if (sourceText !== readFileSync(join(root, 'sources.json'), 'utf8') ||
    hierarchy.sha !== hashArchiveParts(iterateArchiveHierarchy(root)) ||
    definition !== readFileSync(join(root, '通用框架.json'), 'utf8')) throw new Error('Catalog inputs changed during export');
if (titles.size || ids.length !== entries) throw new Error('Incomplete graph index');
const searchIndex = emit({ version: 1, blocks: search, bytes: bitsets });
const published = { catalog, pageSize, rowsPerShard, directory: emit(ids), shards,
  entryRanges: indexLibraryEntries(ids, emit),
  filters: emit(filters), search, searchIndex, rowsPerSearchBlock };
const manifest: KnowledgeViewManifest = { schema: 1, builtAt, ...revision, chunks: snapshot.chunks.length,
  catalog: emit(published), points: emitJson(graphText) };
if (!isViewManifest(manifest)) throw new Error('Cannot publish an unidentified knowledge generation');
assertCatalogGeneration(published, manifest);
if (directory && process.argv[4] === '--diagnosis') {
  const digest = exportCompiledRetrieval(snapshot, JSON.parse(sourceText), directory,
    sha => { manifest.intake = sha; }, { catalog: manifest.catalog, ids, entryRanges: published.entryRanges });
  writeFileSync(join(directory, 'retrieval-digest'), digest);
}
if (directory) writeFileSync(join(directory, 'knowledge-view.json'), JSON.stringify(manifest) + '\n');
console.log(JSON.stringify(manifest));
