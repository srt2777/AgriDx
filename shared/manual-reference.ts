import type { CatalogEntry } from './knowledge-catalog';
import { hasFailedVerification } from './evidence-review';

// A deliberate, literal document request. Never treat free-form instructions,
// troubleshooting or a mention of the ID as permission to skip diagnosis.
const request = /^(查阅手册条目|Read manual entry) (KB-[A-Z0-9-]{2,144}) · (SRC-[A-Za-z0-9_.-]{2,144})(?: · ((?:CAB|ROPS|2WD|4WD|国三|国四)(?: (?:CAB|ROPS|2WD|4WD|国三|国四)){0,2}))?$/;
export function parseManualReference(text: string) {
  const match = request.exec(text.trim());
  if (!match) return;
  const [, language, entryId, sourceId, selection] = match;
  return { entryId, sourceId, english: language === 'Read manual entry', filters: selection?.split(' ') ?? [] };
}

type EntryLink = Pick<CatalogEntry, 'entryId' | 'sourceId' | 'entryType' | 'content' | 'status' | 'riskLevel'>;

/** Carry identifiers, not a copied answer or the other models in a shared table title. */
export function manualReferenceQuestion(entry: EntryLink, lang: string, selection: string) {
  if (entry.riskLevel === 'high' || hasFailedVerification(entry.status) ||
      entry.entryType !== '机型资料' || !/^- 手册要点：/m.test(entry.content)) return;
  const question = [`${lang === 'en' ? 'Read manual entry' : '查阅手册条目'} ${entry.entryId}`,
    entry.sourceId, selection].filter(Boolean).join(' · ');
  if (parseManualReference(question)) return question;
}
