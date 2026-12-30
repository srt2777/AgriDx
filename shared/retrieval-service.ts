import type { KnowledgeChunk } from '../server/knowledge/types';
import { sameRevision, type GraphRevision } from './knowledge-view';
import { serviceIds } from './service-topics';

interface ServiceBundle extends GraphRevision {
  schema: 1;
  retrieval: string;
  records: KnowledgeChunk[][];
}

/** A small, optional, content-addressed copy of every edition of each
 * selected entry. Each view is unpacked from the same fact that goes in
 * the ordinary shard. No diagnostics, answers or additional archive rows. */
export function packServiceEntries(generation: GraphRevision, retrieval: string, records: KnowledgeChunk[][]): ServiceBundle {
  const { kbVersion, snapshotSha256, archivedEntries, learningEntries } = generation;
  return { schema: 1, kbVersion, snapshotSha256, archivedEntries, learningEntries, retrieval, records };
}

export function readServiceEntries(value: unknown, generation: GraphRevision, retrieval: string) {
  const data = value as ServiceBundle;
  if (data?.schema !== 1 || !sameRevision(data, generation) || data.retrieval !== retrieval ||
      !Array.isArray(data.records) || !data.records.length || data.records.length > serviceIds.size) {
    throw new Error('Invalid service reference bundle');
  }
  const byId = new Map<string, KnowledgeChunk[]>();
  for (const views of data.records) {
    const id = views?.[0]?.entryId;
    if (!Array.isArray(views) || !id || !serviceIds.has(id) || byId.has(id) ||
        views.some(row => row?.entryId !== id || !row.sourceId || !row.source ||
          typeof row.text !== 'string' || typeof row.heading !== 'string' || row.editionEvidence ||
          row.retrieval || row.relevance || row.applicability)) throw new Error('Invalid service reference or edition');
    byId.set(id, views);
  }
  return byId;
}
