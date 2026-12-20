/** The only feedback-derived input a request may carry. No scores, vote IDs,
 * free text, ranking instructions or evidence are accepted from the client. */
export const ANSWER_STYLES = ['balanced', 'conditions', 'focused', 'evidence', 'steps'] as const;
export type AnswerStyle = typeof ANSWER_STYLES[number];
export function isAnswerStyle(value: unknown): value is AnswerStyle {
  return typeof value === 'string' && (ANSWER_STYLES as readonly string[]).includes(value);
}

export const ANSWER_TOPICS = ['specification', 'maintenance', 'diagnosis', 'explanation'] as const;
export type AnswerTopic = typeof ANSWER_TOPICS[number];

/** This category selects a writing preference only. It is never diagnostic scope. */
export function answerTopic(question: string): AnswerTopic {
  if (/故障|报警|报码|异常|异响|不启动|不起动|打不着|漏油|失灵|过热|熄火|无力|DTC|SPN|FMI/i.test(question)) return 'diagnosis';
  if (/保养|保修|润滑|更换|清洗|清洁|检查|多久|小时|维护|maintenance|service interval/i.test(question)) return 'maintenance';
  if (/规格|型号|胎压|尺寸|轮距|参数|间隙|扭矩|力矩|额定|多大|多少|容量|千瓦|转速|\b(?:rpm|psi|mm|kPa|specs?|pressure|torque)\b/i.test(question)) return 'specification';
  return 'explanation';
}
