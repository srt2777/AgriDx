import { loadKnowledgeSnapshot, peekKnowledgeSnapshot, type KnowledgeSnapshot } from './snapshot';
import type { VectorScan } from './vectorRecall';
import type { KnowledgeChunk } from './types';
import type { KnowledgeCausalEdges } from '../../shared/knowledge-causal';

/** Retrieval consumes only this subset of the validated archive. The browser build
 * can supply the precomputed scoring fields while keeping the same ranker. */
export interface IndexedChunk {
  chunk: KnowledgeChunk;
  heading: string;
  haystack: string;
  tableSymptom?: string;
  requiredSubjects?: string[][];
  manualTopic?: string;
  figureSubjects?: string[][][];
  tableBoxes?: string[];
  applicabilityKey: string;
}

export type PreparedFact = IndexedChunk | IndexedChunk[];

export type RetrievalData = Pick<KnowledgeSnapshot,
  'kbVersion' | 'snapshotSha256' | 'chunks' | 'retrievalOrganization' | 'fileCount' |
  'archivedEntries' | 'learningEntries' | 'manualSourceIds'> & {
    prepared?: readonly PreparedFact[];
    vectorScan?: VectorScan;
    causal?: KnowledgeCausalEdges;
  };

export function peekRetrievalData(): RetrievalData | undefined { return peekKnowledgeSnapshot(); }
export function loadRetrievalData(): RetrievalData { return loadKnowledgeSnapshot(); }
