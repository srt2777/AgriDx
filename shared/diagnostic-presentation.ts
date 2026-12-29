import type { DiagnosticReply } from './diagnosis';

export const SAFE_STOP = '先停止危险作业，按本机规程安全停机。不安排试车、拆检或调压。';
export const SAFE_SERVICE = '远离运动、高温和带压部件，不要绕过安全联锁。请有资质的维修人员到场核对。';

/** A single precaution for an observed hazard is not a sequence of repair
 * steps. Keep procedures, source references and multi-step advice separate. */
export function singlePrecaution(reply: DiagnosticReply) {
  const [step] = reply.suggestions;
  if (reply.supportLevel === 'none' && !reply.causes.length && !reply.aiSupplement && !reply.background?.length &&
      reply.suggestions.length === 1 && step.kind === 'professional' && step.priority === 0 && !step.evidenceIds.length) {
    return step.text;
  }
}

/** Keep the complete, fixed precaution beside the hazard and above the
 * fault table, even on a phone. Don't move an evidence-based procedure or
 * infer a safety instruction from a mention in an arbitrary answer. */
export function safetyOpening(reply: DiagnosticReply, text = reply.understanding) {
  const [step] = reply.suggestions;
  if (reply.suggestions.length !== 1 || step.kind !== 'professional' || step.priority !== 1 ||
      step.evidenceIds.length || step.text !== SAFE_SERVICE || reply.supportLevel !== 'reference_only') return;
  const lineEnd = text.indexOf('\n');
  if (lineEnd < 1) return;
  const warning = text.slice(0, lineEnd);
  const finding = text.slice(lineEnd).trimStart();
  if (!warning.endsWith('。' + SAFE_STOP) || !finding) return;
  return { warning, advice: step.text, finding };
}
