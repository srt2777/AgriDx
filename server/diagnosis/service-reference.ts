import { archiveApplicability, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import type { KnowledgeChunk } from '../knowledge/types';
import { electricEntryId, electricReference, type ElectricIntake } from './electric-intake';
import { sixMReadout } from './six-m-service';

type ManualChoice = Parameters<typeof sixMReadout>[0];
type ReadEntry = (id: string, signal?: AbortSignal) => Promise<KnowledgeChunk[] | undefined>;

/** A closed request identifies one entire record before retrieval. Load all
 * its editions from this generation, then require the same scope, locator,
 * review and actual content that the answer uses. The evidence still goes
 * through normal coordination, safety, exclusions and attribution. Nothing
 * here is cached as a model-wide search or reused by an unrelated turn. */
export async function serviceReference(
  choice: ManualChoice | undefined, electric: ElectricIntake | undefined,
  query: string, scope: RetrievalContext, read: ReadEntry, signal?: AbortSignal,
): Promise<KnowledgeChunk | undefined> {
  const id = choice?.entryId ?? electricEntryId(electric?.lookup);
  if (!id || (choice && electric) || scope.engineModel || scope.faultCodes?.length) return;
  const resolved = resolveScope(query, scope);
  if (resolved.ambiguous || resolved.identityConflict || resolved.trial || resolved.customBuild ||
      resolved.models.length !== 1) return;
  signal?.throwIfAborted();
  const views = await read(id, signal);
  signal?.throwIfAborted();
  if (!views?.length || views.some(row => row.entryId !== id)) return;
  const matches = views.filter(row => archiveApplicability(row, resolved) === 'matched');
  if (matches.length !== 1) return;
  const [row] = matches;
  if (!hasIndexedReference(row) || referenceVerification(row.status) !== 'verified' ||
      row.trialSample || row.guidance || row.diagnosticEvidence === false || row.retrieval?.recall === 'vector' ||
      row.retrieval?.referenceOnly || row.applicability && row.applicability !== 'matched') return;

  const candidate: KnowledgeChunk = { ...row, applicability: 'matched',
    retrieval: { tier: row.models && row.models.length > 1 ? 'series' : 'exact',
      basis: [choice ? '按实车型号、随车手册、序列号和具体项目核对原页' : '按品牌、型号、报道日期与原文核对机型资料'],
      referenceOnly: !!electric, recall: 'keyword' },
    relevance: { score: 100, method: 'keyword-weighted-overlap', calibrated: false } };
  const checked = choice ? sixMReadout(choice, [candidate], scope) :
    electric && electricReference(electric, [candidate]);
  if (checked) return candidate;
}
