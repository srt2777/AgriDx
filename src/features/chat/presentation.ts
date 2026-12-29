import { risingCoolantGauge } from '../../../shared/coolant-observation';

/**
 * 回答正文之外的附带信息，默认收进折叠区，只在用户手动展开时显示。
 * 正文（理解、可能原因、建议、追问）始终直接显示；这里只决定展示层，
 * 不改变回答内容、诊断路由或模型行为。
 */
export const DEFAULT_FOLDED_ANSWER_EXTRAS = ['background', 'evidence-line', 'source-note'] as const;
export type AnswerExtraSection = (typeof DEFAULT_FOLDED_ANSWER_EXTRAS)[number];

export function isAnswerExtraFoldedByDefault(section: string): boolean {
  return (DEFAULT_FOLDED_ANSWER_EXTRAS as readonly string[]).includes(section);
}

/** Compact the older, repeated general-source note without discarding any status. */
export function compactLegacyGeneralSourceNote(note: string): string {
  const match = /^本次参考(.+?)通识（无手册页码），只能解释一般原理，不能作为本机参数或维修操作依据。([\s\S]*)$/.exec(note);
  if (!match) return note;
  const entries = match[1].split('、').map(entry => /^(TK-[A-Za-z0-9-]+)（([^（）]+)）$/.exec(entry));
  if (entries.length < 2 || entries.some(entry => !entry)) return note;
  const groups = new Map<string, string[]>();
  for (const entry of entries) {
    if (!entry) return note;
    const ids = groups.get(entry[2]) ?? [];
    ids.push(entry[1]);
    groups.set(entry[2], ids);
  }
  if (groups.size === entries.length) return note;
  const grouped = [...groups].map(([status, ids]) => `${ids.join('、')}（${status}）`).join('；');
  return `本次参考${grouped}通识（无手册页码），只能解释一般原理，不能作为本机参数或维修操作依据。${match[2]}`;
}

/** Scope lines often share a complete opening sentence. Remove only a
 * repeated prefix from this same source. Never apply substring matching to
 * conditions, decimal points, configuration names or a later safety step. */
export function compactAnswerBoundaries(scope: string, answer: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  // The original, including download integrity checks, is always available
  // in EvidenceReview. Never drop a review status, exception or page note.
  const raw = scope.split('\n').map(s => s.trim()
    .replace('；完整下载指HTTP长度与MD5一致、可解析至末页；', '；')).filter(Boolean);
  // Match the cover exactly. A row may cover fewer models and include
  // conditions such as front weights or factory track width. Omit a row
  // qualifier only if it is already the full final sentence in the finding.
  if (raw[0] === '限本文件封面型号及原始配置；当前国四机型和改款适用性待厂家核实；未进行逐页内容审核；前言落款2017年1月；PDF创建2017-06，2021-08上传路径不等于新版本；来源网页介绍LF804S/LF904S/LF954S/LF1004S/LF1104S，原件封面仅前三个机型；不扩展到LF1004S/LF1104S') {
    const row = raw[1]?.match(/^东方红 (LF(?:804|904|954)S(?:、LF(?:804|904|954)S)*)，2017 年 1 月版原厂配置。(.*)改装车及后续改款另核。$/);
    const [finding, ...limits] = answer.split('\n');
    if (row && finding.startsWith('按 2017 年 1 月版原厂配置，' + row[1] + ' ') &&
        limits.includes('限原厂配置，改款和改装车另核。')) {
      const detail = row[2] && !finding.endsWith('。' + row[2]) ? row[2] : '';
      raw.splice(0, 2, detail + '国四机型和改款需厂家核实。本册未涵盖 LF1004S、LF1104S，未做全书逐页审核。');
    }
  }
  // Imported fault tables repeat the same book restriction three times.
  // Keep the model list, exceptions and any row-specific scope not already
  // visible in the answer. Unrecognised templates are displayed in full.
  const [base, models, qualified, complete] = raw;
  if (raw.length === 4 && models.startsWith('- 型号：') && qualified === '- 仅适用：' + base + '。' &&
      (complete === base || complete.startsWith(base + '；'))) {
    const extra = complete.slice(base.length + 1);
    const show = extra && !answer.split('\n').includes('适用条件为' + extra);
    return [models.slice(2), base, ...(show ? [extra] : [])];
  }
  const lines = [...new Set(raw)];
  // Some table rows contain both the publication preamble and its
  // model-qualified form. Collapse only a verbatim, contiguous prefix,
  // preserving every later condition and the longer model list.
  if (lines.length === 2) {
    const qualified = lines.find(line => /^限OM[A-Z]+\d+ /.test(line));
    const plain = lines.find(line => /^OM[A-Z]+\d+ /.test(line));
    const parts = qualified?.match(/^限(OM[A-Z]+\d+ [^。，]+)，([A-Z0-9-]+(?:、[A-Z0-9-]+)*)。(.+。)$/);
    if (qualified && plain && parts && plain.startsWith(parts[1] + '。' + parts[3])) {
      lines.splice(0, 2, qualified + plain.slice(parts[1].length + 1 + parts[3].length));
    }
  }
  for (const line of lines) {
    const parts = line.split(/(?<=。)/).filter(Boolean);
    let repeated = 0;
    while (repeated < parts.length && seen.has(parts.slice(0, repeated + 1).join(''))) repeated++;
    const rest = parts.slice(repeated).join('').trim();
    if (rest && !answer.split('\n').includes(rest)) result.push(rest);
    let prefix = '';
    for (const part of parts) {
      prefix += part;
      seen.add(prefix);
    }
  }
  return result;
}

// A saved answer may carry a transport notice after the last finding.
// Only separate a complete, known notice, never safety or evidence text.
export function separateServiceNotice(understanding: string) {
  const notice = /(?:当前服务端未配置外部 AI 密钥|当前环境只启用本地知识检索|当前 AI 配置无效)，本次没有调用外部模型。$/.exec(understanding);
  if (!notice || !understanding.slice(0, notice.index).trim()) return { finding: understanding };
  return { finding: understanding.slice(0, notice.index).trimEnd(), notice: notice[0] };
}

/** Offer a specialist workspace only for a reported engine/coolant symptom. */
export function offerOverheatWorkspace(question: string): boolean {
  return question.split(/[，。！？,.;\n]/).some(clause => {
    if (/(?:没有|并未|并不|不是|未出现|排除|\b(?:not|no|never|isn't)\b)/i.test(clause)) return false;
    const engine = /(?:发动机|柴油机|引擎|水箱|冷却液|冷却水)(?:一直|又|总是|有点|好像)?(?:过热|高温|开锅)/;
    const temperature = /(?:水温|(?:发动机|柴油机|冷却液|冷却水)温度).{0,5}(?:高|过热|开锅|报警|红区|飙升)/;
    const english = /\b(?:engine|coolant|radiator)\b.{0,18}\b(?:overheat\w*|boiling|too hot|high temperature)\b|\bhigh (?:engine|coolant) temperature\b/i;
    return risingCoolantGauge(clause) || engine.test(clause) || temperature.test(clause) || english.test(clause);
  });
}
