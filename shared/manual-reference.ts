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

/** A separate, searchable fact is stored exactly once. Restore the sentence
 * with the original order of conditions and exceptions for the answer. */
export function manualFocusAnswer(content: string) {
  const lines = content.split(/\r?\n/);
  const facts = lines.filter(line => line.startsWith('- 手册要点：'));
  const frames = lines.filter(line => line.startsWith('- 本句条件：'));
  const context = lines.filter(line => line.startsWith('- 同段提示：'));
  if (facts.length !== 1 || frames.length !== 1 || context.length !== 1 ||
      context[0].split('〔本句〕').length !== 2) return;
  const clause = facts[0].slice('- 手册要点：'.length).trim();
  const sentence = frames[0].slice('- 本句条件：'.length).trim().split('〔本项〕');
  if (sentence.length !== 2 || !clause || /[〔〕]/.test(clause) ||
      !(sentence[0].trimEnd().endsWith('，') || sentence[1].trimStart().startsWith('，'))) return;
  return sentence[0] + '〔' + clause + '〕' + sentence[1];
}

export function isPublicationEntry(id: string | undefined) {
  return /^KB-(?:TT50-|(?:JD-)?OG50-|JD-(?:EF50|SI50)-)/.test(id ?? '');
}

/** Individually sourced manual records have a complete, cited point instead
 * of a generated parent link. A prefix alone never establishes review. */
export function handoffReferenceType(type: string | undefined, id: string | undefined, status: string | undefined, text: string) {
  if (!id || !status?.startsWith('证据页文本已核验。') || !status.endsWith('自动复核通过。') ||
      hasFailedVerification(status) || /待核|未核|待确认|未验证/.test(status)) return false;
  const known = type === '机型资料'
    ? /^KB-(?:TT50-(?:[A-Z0-9]{4,26}-)+[A-Z0-9]{4,26}|JD-(?:EF50|SI50-FIG)-[A-F0-9]{24})$/.test(id)
    : type === '系统安装/调试' ? /^KB-JD-SI50-ASM-[A-F0-9]{24}$/.test(id)
    : (type === '安全操作' || type === '操作/维护知识') &&
      /^KB-(?:(?:JD-)?OG50-[A-F0-9]{22}|JD-(?:EF50|SI50-SVC)-[A-F0-9]{24})$/.test(id);
  return known && (text.match(/^- 手册要点：\S.+$/gm)?.length === 1) && /^- 适用条件：\S.+$/m.test(text) &&
    /^- 整理边界：\S.+$/m.test(text) && /^- 依据：SRC-[A-Z0-9-]+，PDF物理第\d+页，印刷第.+页/m.test(text);
}

/** Only explicitly reviewed manual excerpts share the reference-only path. */
export function manualReferenceType(type: string | undefined, id: string | undefined, status: string | undefined, content: string) {
  if (isPublicationEntry(id)) {
    return handoffReferenceType(type, id, status, content);
  }
  // A focus is meaningful only inside the complete sentence. Reject a
  // partial export that has lost the neighbouring conditions or its parent.
  const focus = /^(KB-JD-[A-Z0-9-]+)-FOCUS-\d{3}$/.exec(id ?? '')?.[1];
  if (type === '机型资料' && !focus) return true;
  if (type !== '机型资料' && type !== '安全操作' && type !== '操作/维护知识') return false;
  const parent = focus ?? /^(KB-JD-[A-Z0-9-]+)-(?:GUIDE|RISK|RULE|SAFE|STEP|ITEM|POINT|CLAUSE|ACTION|DETAIL|CARE|FACT|FEATURE|PARAM)-\d{3}$/.exec(id ?? '')?.[1];
  if (!parent || !status?.startsWith('证据页文本已核验。已审') || !status.endsWith('自动复核通过。')) return false;
  const lines = content.split(/\r?\n/);
  if (focus && !manualFocusAnswer(content)) return false;
  return lines.includes('- 汇总条目：' + parent + '。') && lines.some(line => line.startsWith('- 整理边界：') && line.length > 7);
}

type EntryLink = Pick<CatalogEntry, 'entryId' | 'sourceId' | 'entryType' | 'content' | 'status' | 'riskLevel'>;

/** Carry identifiers, not a copied answer or the other models in a shared table title. */
export function manualReferenceQuestion(entry: EntryLink, lang: string, selection: string) {
  if (entry.riskLevel === 'high' || hasFailedVerification(entry.status) ||
      !manualReferenceType(entry.entryType, entry.entryId, entry.status, entry.content) || !/^- 手册要点：/m.test(entry.content)) return;
  const question = [`${lang === 'en' ? 'Read manual entry' : '查阅手册条目'} ${entry.entryId}`,
    entry.sourceId, selection].filter(Boolean).join(' · ');
  if (parseManualReference(question)) return question;
}
