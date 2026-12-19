import { encodeKnowledgePoints, type KnowledgePointGroup, type KnowledgePoints } from '../../shared/knowledge-points';
import { loadKnowledgeSnapshot, type KnowledgeSnapshot } from './snapshot';

const encodedPoints = new WeakMap<KnowledgeSnapshot, string>();

/** One point per canonical public index record. Evidence editions share that record's ID. */
export function knowledgePointsJson(): string {
  const snapshot = loadKnowledgeSnapshot();
  const cached = encodedPoints.get(snapshot);
  if (cached !== undefined) return cached;

  const groups = new Map<string, KnowledgePointGroup>();
  const ids = new Set<string>();
  for (const chunk of snapshot.chunks) {
    if (!chunk.entryId) continue;
    const collection = chunk.indexedReference ? 'archive' : chunk.diagnosticEvidence === false ? 'learning' : undefined;
    if (!collection) continue;
    const label = collection === 'archive' ? (chunk.brand ?? '') : (chunk.locator?.split('／')[0] ?? '');
    if (ids.has(chunk.entryId)) throw new Error(`Duplicate knowledge point: ${chunk.entryId}`);
    ids.add(chunk.entryId);
    const key = JSON.stringify([collection, label]);
    let group = groups.get(key);
    if (!group) {
      group = { collection, label, entries: [] };
      groups.set(key, group);
    }
    group.entries.push([chunk.entryId, chunk.heading.slice(chunk.entryId.length + 1)]);
  }
  if (ids.size !== snapshot.archivedEntries + snapshot.learningEntries) throw new Error('Knowledge point count does not match the canonical index');
  const payload: KnowledgePoints = {
    kbVersion: snapshot.kbVersion,
    snapshotSha256: snapshot.snapshotSha256,
    groups: [...groups.values()],
  };
  const json = encodeKnowledgePoints(payload);
  encodedPoints.set(snapshot, json);
  return json;
}
