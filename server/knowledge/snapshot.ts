import { archiveHierarchyFiles, readArchiveHierarchy } from './archive-index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { readSnapshotArchive } from './archive';
import { buildKnowledgeCatalog } from './catalog-data';
import { collectIndexedModels, configureModelVocabulary } from './scope';
import { loadLearningEntries, learningChunks } from './learning';
import { buildRetrievalOrganization, linksForSource, type HierarchyRecord, type RetrievalOrganization } from './common';
import type { CommonFrameworkDefinition } from '../../shared/common-knowledge';
import { archiveRecords, type KnowledgeChunk } from './types';
import { isManualCollectionStats, type CatalogFilters, type KnowledgeCatalog, type ManualCollectionStats } from '../../shared/knowledge-catalog';
import { readSemanticReport } from '../../scripts/lib/semantic-report.mjs';
import { hashKnowledgeSnapshotInput, hashKnowledgeSnapshotRows, snapshotSha256FromDigests } from './snapshot-sha';
import type { SemanticRelationsInput } from './relations-semantic';

export interface KnowledgeSnapshot {
  /** Optional release metadata belongs to the same published generation as its data. */
  readonly kbVersion: string | null;
  /** SHA over hierarchy.json + entries.jsonl + sources.json; any classification/entry change moves it. */
  readonly snapshotSha256: string | null;
  /** Content hash of the archived entries and their hierarchy links; changes whenever report input changes. */
  readonly snapshotSha: string;
  /** Archived entry id to the exact catalog models it belongs to (chunk.models ?? source model). */
  readonly entryModels: ReadonlyMap<string, readonly string[]>;
  readonly chunks: readonly KnowledgeChunk[];
  readonly getEntry: (entryId: string) => KnowledgeChunk | undefined;
  readonly fileCount: number;
  readonly archivedEntries: number;
  readonly learningEntries: number;
  readonly getCatalog: (filters?: CatalogFilters) => KnowledgeCatalog;
  readonly semantic: SemanticRelationsInput;
  readonly retrievalOrganization: RetrievalOrganization;
  /** Real source classifications, independent of whether the current topic retrieves a hit. */
  readonly manualSourceIds: readonly string[];
}

const KB_ROOT = path.resolve(process.cwd(), 'server/knowledge');
const INDEX_ROOT = path.resolve(process.cwd(), '知识库/整理后的知识库/农用拖拉机知识库');
let current: KnowledgeSnapshot | undefined;
let published: ReturnType<typeof buildCatalogInputs> | undefined;

/** Preserve the catalog's nullable metadata contract without request-time file reads. */
function readVersionMetadata(): string | null {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(path.join(INDEX_ROOT, 'kb-version.json'), 'utf8')).kb_version;
    return typeof value === 'string' ? value : null;
  } catch { return null; }
}

function readManualCollection(): ManualCollectionStats | undefined {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(path.join(INDEX_ROOT, '采集记录/拖拉机手册清点.json'), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (!isManualCollectionStats(value)) throw new Error('拖拉机手册清点数据无效');
  return value;
}

/** Hash exactly the archived input community reports are built from: entries plus their hierarchy links. */
function computeKnowledgeSnapshotSha(chunks: readonly KnowledgeChunk[], organization: RetrievalOrganization): string {
  // The digest consumes one table at a time. Keep one sortable pointer
  // per edition instead of 14-field arrays for the full archive plus a
  // second table of entry/component tuples. Preserve stable edition ties.
  function* archived() {
    const views: KnowledgeChunk[] = [];
    for (const row of chunks) {
      if (!row.entryId || row.diagnosticEvidence === false) continue;
      views.push(row);
      if (row.editionEvidence) for (const view of row.editionEvidence) views.push(view);
    }
    views.sort((a, b) => String(a.entryId).localeCompare(String(b.entryId)));
    for (const chunk of views) {
      yield [chunk.entryId, chunk.sourceId, chunk.brand, chunk.model, chunk.models ?? null,
        chunk.entryType, chunk.heading, chunk.locator, chunk.roles ?? null, chunk.roleBasis ?? null,
        chunk.riskLevel ?? null, chunk.riskBasis ?? null, chunk.pages ?? null, chunk.sourceTitle ?? null];
    }
  }
  function* links() {
    const byEntry = organization.entryComponents;
    for (const id of Object.keys(byEntry).sort((a, b) => a.localeCompare(b))) {
      const components = byEntry[id];
      yield [id, components.length > 1 ? [...components].sort() : components];
    }
  }
  const editions = Object.entries(organization.editionComponents ?? {}).flatMap(([id, sources]) =>
    Object.entries(sources).map(([source, components]) => JSON.stringify([id, source, [...components].sort()]))).sort();
  return editions.length ? hashKnowledgeSnapshotRows(archived(), links(), editions) : hashKnowledgeSnapshotRows(archived(), links());
}

/** Freeze plain data recursively so response consumers cannot corrupt cached evidence. */
function freezeData<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    // Very large JSON arrays have no named properties. Walking their
    // elements directly avoids an equally large temporary Object.values.
    if (Array.isArray(value)) {
      for (const child of value) freezeData(child);
    } else for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
  return value;
}

function walkMdFiles(dir: string, base: string): string[] {
  const out: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = path.join(base, e.name);
    if (e.isDirectory()) {
      out.push(...walkMdFiles(full, rel));
    } else if (e.isFile() && e.name.endsWith('.md')) {
      out.push(rel);
    }
  }
  return out;
}

function splitByHeading(relPath: string, content: string): KnowledgeChunk[] {
  const out: KnowledgeChunk[] = [];
  // 按 ## 切；文件首个 # 标题作为文件头，保留为 meta
  const lines = content.split(/\r?\n/);
  let currentHeading = '(概述)';
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text.length > 0) {
      out.push({ source: relPath, heading: currentHeading, text });
    }
    buf = [];
  };
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      flush();
      currentHeading = line.replace(/^##\s+/, '').trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  return out;
}


// Fingerprint the complete ordered file list, including names. Always read
// each file. A new or changed shard must go through normal schema validation.
// A single system and zero or one part covers most manual measurements.
// Only share a complete, canonical link parsed from this same JSON input.
// Unknown keys and malformed links still go through normal validation.
function freezeHierarchy(value: unknown) {
  const records = (value as { entries?: HierarchyRecord[] } | null)?.entries;
  if (Array.isArray(records)) {
    const paths = new Map<string, HierarchyRecord['components']>();
    function intern(items: HierarchyRecord['components']) {
      if (!Array.isArray(items) || items.length !== 1) return items;
      const link = items[0];
      if (!link || typeof link.component_id !== 'string' || !Array.isArray(link.part_ids) ||
          link.part_ids.length > 1 || link.part_ids.length === 1 && typeof link.part_ids[0] !== 'string') return items;
      const keys = Object.keys(link);
      if (keys.length !== 2 || keys[0] !== 'component_id' || keys[1] !== 'part_ids') return items;
      const key = link.part_ids.length ? JSON.stringify([link.component_id, link.part_ids[0]]) : JSON.stringify(link.component_id);
      const prior = paths.get(key);
      if (prior) return prior;
      if (paths.size < 8192) paths.set(key, items);
      return items;
    }
    for (const record of records) {
      if (!record || !Array.isArray(record.components)) continue;
      record.components = intern(record.components);
      const editions = record.edition_components;
      if (editions && typeof editions === 'object' && !Array.isArray(editions)) {
        for (const source of Object.keys(editions)) editions[source] = intern(editions[source]);
      }
    }
  }
  return freezeData(value);
}

function readSnapshotHierarchy(): { hierarchyInput: string; hierarchyDigest: string; hierarchy: unknown } {
  const parts = archiveHierarchyFiles(INDEX_ROOT).map(name => ({
    name, bytes: fs.readFileSync(path.join(INDEX_ROOT, name)),
  }));
  const hierarchyInput = hashKnowledgeSnapshotInput(JSON.stringify(
    parts.map(({ name, bytes }) => [name, hashKnowledgeSnapshotInput(bytes)])));
  if (published?.hierarchyInput === hierarchyInput) {
    return { hierarchyInput, hierarchyDigest: published.hierarchyDigest, hierarchy: published.hierarchy };
  }
  let i = 0;
  const text = readArchiveHierarchy(INDEX_ROOT, name => {
    const part = parts[i++];
    if (part?.name !== name) throw new Error('读取期间分层导航分片发生变化');
    return part.bytes.toString('utf8');
  });
  if (i !== parts.length) throw new Error('读取期间分层导航分片发生变化');
  const hierarchyDigest = hashKnowledgeSnapshotInput(text);
  const hierarchy: unknown = published?.hierarchyDigest === hierarchyDigest
    ? published.hierarchy : freezeHierarchy(JSON.parse(text));
  return { hierarchyInput, hierarchyDigest, hierarchy };
}

// Share only the validated immutable archive and its derived catalog. Metadata,
// semantic report, learned entries and ordinary files are read for every reload.
function readCatalogInputs() {
  const navigation = readSnapshotHierarchy();
  const { hierarchyInput, hierarchyDigest } = navigation;
  const commonText = fs.readFileSync(path.join(INDEX_ROOT, '通用框架.json'), 'utf8');
  const commonDigest = hashKnowledgeSnapshotInput(commonText.replace(/\r\n/g, '\n'));
  const archive = readSnapshotArchive(published?.archive);
  const learning = freezeData(loadLearningEntries());
  const learningDigest = hashKnowledgeSnapshotInput(JSON.stringify(learning));
  if (published && published.archive.chunks === archive.chunks && published.archive.sources === archive.sources &&
      hierarchyDigest === published.hierarchyDigest && commonDigest === published.commonDigest &&
      learningDigest === published.learningDigest) {
    if (published.archive === archive && published.hierarchyInput === hierarchyInput) return published;
    // Source JSON with different line endings still has a new raw digest.
    // Keep all validated data and leave the old snapshot's identity untouched.
    const snapshotSha256 = snapshotSha256FromDigests({ 'hierarchy.json': hierarchyDigest, ...archive.indexDigests });
    return { ...published, archive, hierarchyInput, snapshotSha256 };
  }
  return buildCatalogInputs(archive, learning, learningDigest, navigation, commonText, commonDigest);
}

function buildCatalogInputs(archive: ReturnType<typeof readSnapshotArchive>, learning: ReturnType<typeof loadLearningEntries>,
  learningDigest: string, navigation: ReturnType<typeof readSnapshotHierarchy>, commonText: string, commonDigest: string) {
  // The hierarchy contains no card content. Keep one immutable parse
  // across card-only updates, but validate all links against the new rows.
  const { hierarchyInput, hierarchy, hierarchyDigest } = navigation;
  const commonData: unknown = freezeData(JSON.parse(commonText));
  const selectCatalog = buildKnowledgeCatalog(archive.chunks, archive.sources, hierarchy, commonData, learning, { lazy: true, publishedEntries: true });
  // buildKnowledgeCatalog already validates both structures. Reuse that generation,
  // without additional disk reads or an independent hierarchy/alias registry.
  const hierarchyEntries = (hierarchy as { entries: HierarchyRecord[] }).entries;
  const retrievalOrganization: RetrievalOrganization = published?.hierarchyDigest === hierarchyDigest && published.commonDigest === commonDigest
    ? published.retrievalOrganization : freezeData(buildRetrievalOrganization(hierarchyEntries, commonData as CommonFrameworkDefinition));
  const manualSourceIds = freezeData(archive.sources.filter(source =>
    /整机|使用.*(?:说明|手册)|维修手册|保养说明书|保养手册/.test(source.document_type ?? ''))
    .map(source => source.source_id));
  freezeData(archive.chunks);
  // Only community reports consume the row-and-edge digest. Its two
  // inputs are already frozen, and a reload owns a separate memoized value.
  // The catalog and retrieval digest still ships with every snapshot.
  let digest: string | undefined;
  const reportDigest = () => digest ??= computeKnowledgeSnapshotSha(archive.chunks, retrievalOrganization);
  const snapshotSha256 = snapshotSha256FromDigests({ 'hierarchy.json': hierarchyDigest, ...archive.indexDigests });
  // The vocabulary is a function of the validated archive, including all
  // secondary editions. Keep its descriptors private and re-install them
  // on every reload, including after a standalone archive read.
  const vocabulary: ReturnType<typeof collectIndexedModels> = published?.archive === archive ? published.vocabulary :
    collectIndexedModels(archiveRecords(archive.chunks));
  return { archive, vocabulary, hierarchy, hierarchyInput, hierarchyDigest, commonDigest, learningDigest, learning, selectCatalog, hierarchyEntries,
    retrievalOrganization, manualSourceIds, reportDigest, snapshotSha256 };
}

/** Read and validate everything before replacing any active consumer's data. */
export function reloadKnowledgeSnapshot(): KnowledgeSnapshot {
  const semanticBefore = readSemanticReport(process.cwd());
  const chunks: KnowledgeChunk[] = [];
  let fileCount = 0;
  for (const relative of walkMdFiles(KB_ROOT, '')) {
    if (relative.replace(/\\/g, '/').startsWith('00_说明/')) continue;
    chunks.push(...splitByHeading(relative.replace(/\\/g, '/'), fs.readFileSync(path.join(KB_ROOT, relative), 'utf8')));
    fileCount++;
  }
  const candidate = readCatalogInputs();
  const { archive, learning, selectCatalog, hierarchyEntries, retrievalOrganization, manualSourceIds, reportDigest, snapshotSha256 } = candidate;
  // Passing records as arguments to push can overflow the stack on a large archive.
  for (const chunk of archive.chunks) chunks.push(chunk);
  for (const chunk of learningChunks(learning)) chunks.push(chunk);
  freezeData(chunks);
  const entriesById = new Map<string, KnowledgeChunk>();
  for (const chunk of chunks) {
    if (chunk.entryId && !entriesById.has(chunk.entryId)) entriesById.set(chunk.entryId, chunk);
  }
  let baseCatalog: KnowledgeCatalog | undefined;
  let catalog: KnowledgeCatalog | undefined;
  // A repeated model navigation can keep its published identity while
  // resident. No raw selection outlives the bounded navigation window.
  const publishedModels = new WeakMap<KnowledgeCatalog, KnowledgeCatalog>();
  const kbVersion = readVersionMetadata();
  const manualCollection = freezeData(readManualCollection());
  const catalogMetadata = { kbVersion, snapshotSha256, manualCollection };
  const semanticAfter = readSemanticReport(process.cwd());
  const semantic = JSON.stringify(semanticBefore) === JSON.stringify(semanticAfter) ? semanticAfter : { reason: '载入知识快照期间语义审核报告或来源发生变化。' };
  const entryNodes = new Map<string, string[]>();
  const sourceModels = new Map(archive.sources.map(source => [source.source_id, source.model]));
  // Only graph exports and community reports consume this reverse lookup.
  // Build it on demand from this generation, never from the current global.
  let entryModels: ReadonlyMap<string, readonly string[]> | undefined;
  function modelsForEntries() {
    const rows = new Map<string, readonly string[]>();
    for (const chunk of archive.chunks) {
      if (!chunk.entryId) continue;
      const models = new Set<string>();
      for (const view of chunk.editionEvidence ? [chunk, ...chunk.editionEvidence] : [chunk]) {
        if (view.models) for (const model of view.models) models.add(model);
        else {
          const fallback = sourceModels.get(view.sourceId!);
          if (fallback) models.add(fallback);
        }
      }
      rows.set(chunk.entryId, Object.freeze([...models]));
    }
    return rows;
  }
  if (semantic.report) {
    const byEntry = new Map(hierarchyEntries.map(item => [item.entry_id, item]));
    for (const chunk of archive.chunks) {
      if (!chunk.entryId || !chunk.brand || !chunk.sourceId) continue;
      const ids = new Set<string>();
      for (const view of chunk.editionEvidence ? [chunk, ...chunk.editionEvidence] : [chunk]) {
        const links = linksForSource(byEntry.get(chunk.entryId)!, view.sourceId!);
        for (const model of view.models ?? [sourceModels.get(view.sourceId!)!]) for (const item of links) {
          const node = [chunk.brand, model, item.component_id];
          if (item.part_ids.length) item.part_ids.forEach(part => ids.add(JSON.stringify([...node, part])));
          else ids.add(JSON.stringify(node));
        }
      }
      entryNodes.set(chunk.entryId, [...ids]);
    }
  }
  const next: KnowledgeSnapshot = Object.freeze({
    kbVersion, snapshotSha256, get snapshotSha() { return reportDigest(); },
    get entryModels() { return entryModels ??= modelsForEntries(); },
    chunks, getEntry: (entryId: string) => entriesById.get(entryId),
    fileCount: fileCount + archive.fileCount + new Set(learning.map(entry => entry.knowledgePath)).size, archivedEntries: archive.chunks.length,
    learningEntries: learning.length,
    retrievalOrganization, manualSourceIds, semantic: { ...semantic, entryNodes },
    getCatalog: (filters: CatalogFilters = {}) => {
      baseCatalog ??= freezeData(selectCatalog());
      const selected = selectCatalog(filters);
      if (selected === baseCatalog) return catalog ??= freezeData({ ...selected, ...catalogMetadata });
      if (filters.q && filters.model && selected.library) {
        // Spreading a model lookup here would immediately invoke its getters.
        // Base fields and metadata are already frozen for this generation.
        // Freeze both navigation branches on first read, including JSON output.
        return Object.freeze({ ...baseCatalog, get common() { return freezeData(selected.common); },
          get selected() { return freezeData(selected.selected); },
          library: freezeData(selected.library), ...catalogMetadata });
      }
      if (!selected.selected || selected.library) return freezeData({ ...selected, ...catalogMetadata });
      let view = publishedModels.get(selected);
      if (!view) {
        view = freezeData({ ...selected, ...catalogMetadata });
        publishedModels.set(selected, view);
      }
      return view;
    },
  });
  // The archive loader's standalone API still configures models by default. Here it
  // is deferred until hierarchy/catalog validation succeeds, preserving old scope
  // recognition as well as old data when any input is invalid.
  configureModelVocabulary(candidate.vocabulary, archive.sources);
  published = candidate;
  current = next;
  return next;
}

export function loadKnowledgeSnapshot(): KnowledgeSnapshot {
  return current ?? reloadKnowledgeSnapshot();
}

export function peekKnowledgeSnapshot(): KnowledgeSnapshot | undefined { return current; }
