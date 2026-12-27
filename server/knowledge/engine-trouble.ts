import type { KnowledgeChunk } from './types';
import { archiveApplicability, type ResolvedScope } from './scope';
import { hasIndexedReference, referenceVerification } from './evidence';

// One cause can have several remedies, depending on the publication. Index
// only the view for that book. No symptoms, values or remedies are inferred
// from other models or copied into the index.
export const TROUBLE_LIMIT = 24;
const key = /^KB-JD-OM[A-Z]+\d+-(?:[A-Z]\d|\d{2}[A-Z]{3}\d{4})-ENGINE-([A-Z]+)-P\d+-\d{3}$/;
export const isEngineRow = (c: KnowledgeChunk) => !!c.entryId && c.entryId.includes('-ENGINE-') && key.test(c.entryId);
const fold = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。?!、:]/g, '');
const markets: Record<string, string> = {
  北美版: 'NA', 欧洲版: 'EU', 英文出口版: 'EXPORT', 澳洲版: 'AU', 澳大利亚版: 'AU',
  阿根廷版: 'AR', 南美洲版: 'SA', 墨西哥及出口版: 'MX',
};

// The whole utterance must be a lookup. Never extract a fragment from a
// denial, a second machine, an incident or a proposed repair operation.
export function engineRequest(question: string, scope: ResolvedScope) {
  if (question.length > 200 || scope.brand !== '约翰迪尔' || scope.models.length !== 1 ||
      scope.ambiguous || scope.customBuild || scope.nonEnglishManual || scope.identityConflict ||
      scope.engineModels?.length || scope.manualNumbers?.length !== 1 || scope.manualIssues?.length !== 1) return;
  const model = scope.models[0];
  const number = scope.manualNumbers[0], issue = scope.manualIssues[0];
  if (!/^OM[A-Z]+\d+$/.test(number) || !/^(?:[A-Z]\d|\d{2}[A-Z]{3}\d{4})$/.test(issue)) return;
  let text = fold(question).replace(/^(?:请问|帮我查一下|查一下)?(?:约翰迪尔|迪尔|JOHNDEERE|JD)?/, '');
  if (text.startsWith(fold(model))) text = text.slice(fold(model).length);
  const serial = /^(?:整机序列号|拖拉机序列号|整机号)(?:是|为)?([A-Z]{0,2}\d{6})(?!\d)/.exec(text);
  if (serial?.[1] !== scope.machineSerial) return;
  text = text.slice(serial?.[0].length ?? 0).replace(/^(?:随车)?(?:操作手册|手册|说明书)?/, '');
  if (!text.startsWith(number)) return;
  text = text.slice(number.length).replace(/^(?:版次|印次)/, '');
  if (!text.startsWith(issue)) return;
  text = text.slice(issue.length);
  const market = Object.keys(markets).find(name => text.startsWith(name));
  if (market) text = text.slice(market.length);
  text = text.replace(/^(?:故障表|排查表|手册)(?:里|上|中)?/, '');
  const factor = /(?:和|跟|与)(.{2,68}?)(?:有关系|有关)(?:吗|么)?$/.exec(text);
  const reason = /(?:可能的?原因(?:是什么|有哪些)?|都有哪些原因|是?什么原因|是?啥原因|咋回事|怎么回事|怎么了|有哪些可能|为啥|怎么排查|怎么查|是咋了|呢)$/.exec(text);
  const subject = text.slice(0, (factor ?? reason)?.index ?? text.length);
  if (subject.length < 2 || subject.length > 56) return;
  return { model, number, issue, subject, factor: factor?.[1], market: market && markets[market] };
}

// The browser selects just the parts containing this symptom, including
// each edition of a shared cause. Selection is never a match by itself.
export function engineTerms(text: string): string[] {
  const title = /^- 故障现象：(.+)$/m.exec(text)?.[1];
  const aliases = /^- 检索同义问法：(.+)$/m.exec(text)?.[1];
  return title && aliases ? [title, ...aliases.split('、')].map(fold) : [];
}

type Request = NonNullable<ReturnType<typeof engineRequest>>;
export function engineFact(c: KnowledgeChunk, req: Request, scope: ResolvedScope) {
  if (req.number === 'OMTR145064' && scope.machineSerial) {
    const first = fold(req.model) === '5090EN' ? '087000' : '000002';
    if (!/^\d{6}$/.test(scope.machineSerial) || scope.machineSerial < first) return;
  }
  if (scope.machineSerial && /^OMAL22596[69]$/.test(req.number)) return;
  if (!isEngineRow(c) || c.requiredManualNumber !== req.number || c.requiredManualIssue !== req.issue ||
      req.market && c.requiredMarket !== req.market || c.brand !== scope.brand ||
      !c.models?.some(model => fold(model) === fold(req.model)) || c.entryType !== '维护/故障知识' ||
      !c.sourceId || !c.locator || !c.scopeBoundary || !hasIndexedReference(c) ||
      referenceVerification(c.status) !== 'verified' || archiveApplicability(c, scope) !== 'matched') return;
  const title = /^- 故障现象：(.+)$/m.exec(c.text)?.[1];
  const aliases = /^- 检索同义问法：(.+)$/m.exec(c.text)?.[1];
  if (!title || !aliases || ![title, ...aliases.split('、')].some(term => fold(term) === req.subject)) return;
  const value = /^- 原表可能原因：(.+)$/m.exec(c.text)?.[1];
  const action = /^- 原文处理方向：(.+)。$/m.exec(c.text)?.[1];
  const group = key.exec(c.entryId!)?.[1];
  if (!value || !action || !group || !c.text.includes(value + '。对应核查方向为' + action + '。')) return;
  return { title, value, action, group };
}

/** Never return a top-K subset as a whole group, or combine two editions. */
export function engineRows(candidates: KnowledgeChunk[], request: Request, scope: ResolvedScope, limit: number) {
  const filtered = candidates.filter(c => engineFact(c, request, scope));
  if (request.factor && !filtered.some(c => fold(engineFact(c, request, scope)!.value) === request.factor)) return [];
  if (filtered.length > Math.min(limit, TROUBLE_LIMIT) ||
      new Set(filtered.map(c => c.sourceId)).size !== 1 ||
      new Set(filtered.map(c => c.entryId)).size !== filtered.length) return [];
  return filtered;
}
