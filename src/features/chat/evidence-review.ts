import type { ChatKnowledgeSource } from '../../../shared/chat';

/** Metadata checks only: no semantic entailment, scoring, model calls or authority upgrades. */
export function reviewEvidence(source: ChatKnowledgeSource) {
  const general = source.evidenceKind === 'general-knowledge' || source.entryType === '通识学习';
  const referenceOnly = source.usage === 'reference-only' || source.retrieval?.referenceOnly === true
    || source.evidenceKind === 'prompt' || (source.diagnosticEvidence === false && source.generalEvidence !== true);
  const provenance = source.referenceVerification === 'failed' ? 'failed'
    : general ? 'general'
    : source.referenceVerification === 'verified' && source.sourceIndexed === true ? 'verified' : 'pending';
  const scope = general ? 'general' : source.applicability === 'matched' ? 'matched' : 'pending';
  const location = general ? 'not-applicable' : source.pages?.pdf || source.pages?.printed || source.locator?.trim() ? 'present' : 'missing';
  const usage = referenceOnly ? 'reference-only' : source.usage ?? 'unknown';
  const needsReview = provenance === 'failed' || provenance === 'pending' || scope === 'pending' || location === 'missing' || usage === 'unknown';
  return { general, referenceOnly, provenance, scope, location, usage, needsReview } as const;
}
export type EvidenceReview = ReturnType<typeof reviewEvidence>;
export type EvidenceFilter = 'all' | 'needs-review' | 'general' | 'reference-only';
export function matchesEvidenceFilter(review: EvidenceReview, filter: EvidenceFilter) {
  return filter === 'all' || (filter === 'needs-review' ? review.needsReview : filter === 'general' ? review.general : review.referenceOnly);
}

/** Keep extra table/figure references while showing each physical or printed page once. */
export function evidenceLocation(source: Pick<ChatKnowledgeSource, 'locator' | 'pages'>,
  t: (zh: string, en: string) => string) {
  const locator = source.locator?.trim() ?? '';
  const normalized = locator.replace(/\s/g, '');
  const { pdf, printed } = source.pages ?? {};
  return [
    pdf && !normalized.includes('PDF第' + pdf + '页') && !normalized.includes('PDF物理第' + pdf + '页')
      ? t(`PDF第${pdf}页`, `PDF p. ${pdf}`) : '',
    printed && !normalized.includes('印刷第' + printed + '页')
      ? t(`印刷第${printed}页`, `Printed p. ${printed}`) : '',
    locator,
  ].filter(Boolean).join(' · ');
}
