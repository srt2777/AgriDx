import { exhibitReferences } from './exhibit-references';
import type { ChatMessage } from './session';

type Copy = (zh: string, en: string) => string;
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export function findInThread(messages: ChatMessage[], input: string): number[] {
  const needle = normalize(input);
  if (!needle) return [];
  return messages.flatMap((m, index) => {
    if (m.role !== 'user' && m.role !== 'assistant') return [];
    const bodies = [m.content, m.diagnosticReply?.sourceNote, ...(m.knowledgeSources ?? []).flatMap(s =>
      [s.entryId, s.sourceId, s.heading, s.sourceTitle, s.version, s.locator, s.scopeBoundary, s.answerScope, s.evidenceLabel, ...(s.models ?? []), ...(s.faultCodes ?? [])])];
    return bodies.some(text => text && normalize(text).includes(needle)) ? [index] : [];
  });
}

/** A user-triggered, plain-text handover. No session/profile IDs, provider
 * metadata, diagnostics logs, system prompts or unsubmitted input. */
export function threadReport(messages: ChatMessage[], t: Copy): string {
  const blocks = [t('司稼 · 本次诊断记录', 'Sijia · Diagnostic conversation'),
    t('用户描述来自现场反馈。请按实车配置核对资料，可能原因仍需检查确认。',
      'Observations are user reports. Check the machine configuration and verify possible causes.')];
  for (const m of messages) {
    if ((m.role !== 'user' && m.role !== 'assistant') || !m.content.trim()) continue;
    blocks.push((m.role === 'user' ? t('用户描述', 'User report') : t('诊断答复', 'Response')) + '\n' + m.content);
    if (m.role !== 'assistant') continue;
    const exhibit = exhibitReferences(m.diagnosticReply);
    if (exhibit) blocks.push([t('展机资料 · 仅供参考', 'Exhibit references · Reference only'),
      m.diagnosticReply!.sourceNote, ...exhibit.links.map(link => link.href)].join('\n'));
    if (!m.knowledgeSources?.length) continue;
    const sources = new Set(m.knowledgeSources.map(source => {
      const identity = [source.entryId, source.sourceId, source.heading].filter(Boolean).join(' · ');
      const reference = [source.sourceTitle, source.version, source.locator].filter(Boolean).join(' · ');
      const use = source.usage === 'reference-only' || source.applicability === 'pending' || source.diagnosticEvidence === false
        ? t('仅供参考', 'Reference only') : source.usage === 'answer-evidence' ? t('答复依据', 'Cited evidence')
          : t('检索资料', 'Retrieved material');
      const status = [use, source.entryType, source.status].filter(Boolean).join(' · ');
      return [...new Set([identity, reference || source.evidenceLabel, status, source.answerScope, source.scopeBoundary]
        .filter(Boolean))].join('\n');
    }).filter(Boolean));
    if (sources.size) blocks.push([t('引用和参考资料', 'Citations and references'),
      ...[...sources].map((source, i) => '[' + (i + 1) + '] ' + source)].join('\n'));
  }
  return blocks.join('\n\n') + '\n';
}
