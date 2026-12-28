import type { IndexedChunk, RetrievalData } from '../server/knowledge/retrieval-data';
import type { KnowledgeChunk } from '../server/knowledge/types';
import { sameRevision, type GraphRevision } from './knowledge-view';

// Keep the publication selector in one place. A title match alone never
// admits a source, and no diagnostic answer is prewritten here.
export const seriesFaultTable = { source: 'SRC-JD-OMSU47928-I8-ASIA', number: 'OMSU47928', issue: 'I8', group: 'A' };
export const compactFaultTable = { source: 'SRC-JD-OMLVU28671-I5-EXPORT', number: 'OMLVU28671', issue: 'I5', group: 'B' };

export interface SymptomDirectory { digest: string; count: number }
interface TableSnapshot extends GraphRevision {
  schema: 1;
  retrieval: string;
  fileCount: number;
  retrievalOrganization: RetrievalData['retrievalOrganization'];
  manualSourceIds: readonly string[];
  causal?: RetrievalData['causal'];
  rows: IndexedChunk[];
}

/** All rows in the two original fault tables, in snapshot order. An
 * additional evidence edition needs the ordinary edition-aware reader. */
export function isTableSource(chunk: KnowledgeChunk) {
  return chunk.sourceId === seriesFaultTable.source || chunk.sourceId === compactFaultTable.source;
}

/** Earlier imports store one row per printed cause without an ordinal.
 * Include every row in this family, even a row held for review. The
 * diagnostic reader must see the entire group before deciding to use it. */
export function isPrintedCause(chunk: KnowledgeChunk) {
  return /^TF1000-[A-Z0-9]+-\d{3}$/.test(chunk.entryId ?? '');
}

export function packFaultTables(data: Omit<RetrievalData, 'chunks'>, retrieval: string, rows: IndexedChunk[]): TableSnapshot {
  const { symptoms, entryComponents: all, editionComponents: editions } = data.retrievalOrganization;
  const entryComponents: Record<string, readonly string[]> = {};
  const editionComponents: Record<string, Readonly<Record<string, readonly string[]>>> = {};
  for (const { chunk } of rows) {
    const id = chunk.entryId!;
    if (Object.hasOwn(all, id)) entryComponents[id] = all[id];
    if (editions && Object.hasOwn(editions, id)) editionComponents[id] = editions[id];
  }
  const { kbVersion, snapshotSha256, fileCount, archivedEntries, learningEntries, manualSourceIds, causal } = data;
  return { schema: 1, retrieval, kbVersion, snapshotSha256, fileCount, archivedEntries, learningEntries,
    manualSourceIds, causal, retrievalOrganization: { symptoms, entryComponents, editionComponents }, rows };
}

/** Only usable for a complete keyword lookup. The caller independently
 * rechecks model, version, page, review, topic and the numbered set. */
export function readFaultTables(value: unknown, expected: GraphRevision, retrieval: string, count: number): RetrievalData {
  const data = value as TableSnapshot;
  const entries = new Set<string>();
  if (data?.schema !== 1 || !sameRevision(data, expected) || data.retrieval !== retrieval ||
      !Number.isSafeInteger(count) || count < 1 || !Array.isArray(data.rows) || data.rows.length !== count ||
      !Array.isArray(data.manualSourceIds) || !Array.isArray(data.retrievalOrganization?.symptoms) ||
      !data.retrievalOrganization.entryComponents || (data.causal &&
        (data.causal.kbVersion !== expected.kbVersion || data.causal.snapshotSha256 !== expected.snapshotSha256))) {
    throw new Error('Invalid fault table generation');
  }
  const chunks = data.rows.map(view => {
    const row = view?.chunk;
    if (!row?.entryId || entries.has(row.entryId) || row.editionEvidence ||
        !(isPrintedCause(row) && row.sourceId || isTableSource(row) && view.manualTopic) ||
        !row.source || !row.text || !row.heading || !view.haystack || !view.applicabilityKey) {
      throw new Error('Invalid fault table row');
    }
    entries.add(row.entryId);
    return row;
  });
  const { kbVersion, snapshotSha256, fileCount, archivedEntries, learningEntries, retrievalOrganization, manualSourceIds, causal } = data;
  return { kbVersion, snapshotSha256, fileCount, archivedEntries, learningEntries,
    manualSourceIds, causal, retrievalOrganization, chunks, prepared: data.rows };
}
