import type { KnowledgeChunk } from '../knowledge/types';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { FieldReport } from './field-observations';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { assessSuggestedAction } from './answerGuard';

// The operator can ask about a previously reported symptom without repeating
// the part name. Keep this closed: no number, extra system or requested action.
export function coldSmokeFollowUp(text: string, report?: FieldReport) {
  if (report?.family !== 'start' || report.observed.exhaust !== '冒白烟' ||
      report.observed.when !== '低温下起动困难') return false;
  const question = text.normalize('NFKC').replace(/[,\s。!?、]/g, '');
  return question.length <= 55 &&
    /^(?:我|这台车|这个|没有|没|找不到|不知道|牌子|型号|铭牌|厂牌|品牌|整车|具体|的|那|了){0,9}(?:请|能不能|就|能|给我|想|先|讲讲|讲一下|说说|说下|说一下|给|个|一个|一般|通用|大概|的|不拆机|不拆){0,10}(?:排查思路|排查方向|怎么排查|什么原因|有啥原因|原理|怎么回事|咋回事|什么情况)(?:行吗|可以吗|吧|呢|啊|就行|不用拆|不用拆机|不拆机|不拆)?$/.test(question);
}

export const coldSmokeId = 'TK-1162';

export function coldSmokeExplanation(row: KnowledgeChunk): DiagnosticReply | undefined {
  const text = row.text.trim();
  if (row.entryId !== coldSmokeId || row.heading !== coldSmokeId + '｜白烟的物理本质' ||
      row.entryType !== '通识学习' || !row.generalEvidence || row.diagnosticEvidence !== false ||
      !row.status || referenceVerification(row.status) === 'failed' || !/冷起动/.test(text) || !/白烟/.test(text) || !/水汽/.test(text) ||
      text.length > 260 || /拆|试车|短接|调整|更换|测量|参数|[0-9]/.test(text) || assessSuggestedAction(text).restricted) return;
  return {
    topic: '低温起动时的白烟', supportLevel: 'general',
    understanding: '天冷时打不着、冒白烟，先区分起动时发动机有没有被带动，以及白烟是不是只在低温时出现。仅凭烟色还不能确定哪一个零件坏了。',
    background: [{ text, evidenceIds: [coldSmokeId] }],
    suggestions: [{ kind: 'observe', priority: 1, evidenceIds: [], text:
      '只回忆以前的情况。把起动方式、当时的转动快慢和以往热车是否也冒白烟告诉维修人员。不要反复起动、拆油管或用明火助起动。' }],
    questions: [], causes: [],
    sourceNote: coldSmokeId + ' · 通识（无手册页码） · ' + row.status + '。不能作为本机参数或维修操作依据。',
  };
}

export function asksForStartPage(question: string, report?: FieldReport) {
  return report?.family === 'start' && !!report.observed.crank &&
    /^(?:那|请问|这个|这块|想问){0,3}(?:随车)?(?:说明书|手册)(?:上|里)?(?:怎么看|看哪一?页|看哪一?节|去哪看|怎么查|查哪一?页|看哪里)(?:呢|啊)?$/.test(
      question.normalize('NFKC').replace(/[\s,。!?、]/g, ''));
}

// A chapter about starting precautions is suitable for a page locator.
// It is not a diagnosis. Keep the printed scope and the original heading.
export function isStartPage(row: KnowledgeChunk) {
  return row.entryType === '安全操作' && hasIndexedReference(row) &&
    referenceVerification(row.status) === 'verified' &&
    /(?:发动机|柴油机)(?:的)?[起启]动/.test(row.heading) &&
    /(?:发动机|柴油机)(?:的)?[启起]动/.test(row.locator ?? '') &&
    /第\s*\d+\s*页/.test(row.locator ?? '') && !!row.scopeBoundary;
}

export function startPageReply(row: KnowledgeChunk, model: string): DiagnosticReply | undefined {
  if (!isStartPage(row) || row.applicability !== 'matched' || !row.locator || !row.entryId) return;
  // Preserve the card-specific restriction. The full source-level audit
  // and publication history stay attached to the evidence in the drawer.
  const clauses = row.scopeBoundary?.split('\n') ?? [];
  const limit = clauses.at(-1)?.trim();
  if (!limit || limit.length > 130 || (clauses.length > 1 &&
      (!limit.toUpperCase().includes(model.toUpperCase()) || !/仅|限|匹配|配置/.test(limit)))) return;
  const label = '- 证据：' + row.sourceId + '；';
  const locator = row.sourceId && row.locator.startsWith(label) ? row.locator.slice(label.length) : row.locator;
  return {
    topic: '柴油机起动章节', supportLevel: 'manual',
    understanding: '可先看 ' + model.toUpperCase() + ' 随车手册的“' + row.heading.replace(/^[\w-]+｜/, '') +
      '”。本节讲起动注意事项，不能据此判定打不着火的原因。请勿反复起动。\n' + limit,
    questions: [], causes: [], suggestions: [],
    sourceNote: [row.version, locator.replace(/。$/, ''), row.entryId].filter(Boolean).join(' · '),
  };
}

// Keep the reported engine state separate from conditions in adjacent
// troubleshooting rows. An absent battery reading cannot be treated as a
// confirmed low charge. Check only the symptom, never a candidate's cause.
export function compatibleStart(report: FieldReport | undefined, row: KnowledgeChunk) {
  if (report?.family !== 'start' || !report.observed.crank) return true;
  const { crank } = report.observed;
  if (!/^(?:马达能转但未着火|起动机能转，发动机没着|起动机空转，未带动发动机|马达能带着发动机转)$/.test(crank)) return true;
  const symptom = /^- 故障现象[：:]\s*([^\n]+)/m.exec(row.text)?.[1] ??
    row.heading.replace(/^[\w-]+｜/, '').split(/[：:]/, 1)[0];
  const spinsFree = crank === '起动机空转，未带动发动机';
  if (/^(?:[启起]动机|马达)空转/.test(symptom)) return spinsFree;
  if (/^(?:[启起]动机|马达)(?:不(?:运?转|工作|动作)|没转|没有反应|松开|仍然)/.test(symptom) ||
      /松开.{0,6}开关后[启起]动机/.test(symptom)) return false;
  if (/^(?:[启起]动机|马达)(?:无力|转动无力|转动缓慢)/.test(symptom)) return false;
  return !/^蓄电池容量不足[、，,]/.test(symptom);
}

// A general card's retrieval score can come entirely from expanded terms
// (e.g. "vehicle" or "fault"). For real ranked hits, check for a technical
// subject in the user's words before including an excerpt in a reply.
function terms(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/发动不起来|打不着火?|启动|打火/g, '起动')
    .replace(/没劲|没力气/g, '无力').replace(/电瓶/g, '蓄电池').replace(/刹车/g, '制动')
    .replace(/方向盘/g, '转向').replace(/水箱/g, '散热器').replace(/抬不起来/g, '提升')
    .replace(/拖拉机|农用车|车子|这个|那个|问题|故障|知道|现象|出现|症状|原因|可能|请问|怎么|什么|判断|维修|资料|说明书|手册|排查|通用|原理|技术|机械|系统|正常|检查|一下|有没有|情况|可以|是否|为什么|没有|需要|应该|一般|时候|已经|自己|就是|还是|如何|使用|有什么|相关|我的|车上|了解|哪个|有点|怀疑|异常|查询|能不能|思路|讲讲|说说|方向性|概述|请讲|有个|用的|确认|确定|所以|是吧/g, ' ')
    .match(/[\u3400-\u9fff]{2,}|[a-z]{2,}/g) ?? [];
}

/** A bare interval request has no part, fluid, hour mark or edition.
 * Preserve explicit service questions and codes for the manual reader. */
export function asksServiceInterval(text: string) {
  if (text.length > 68) return false;
  const query = text.replace(/[\s，,。.!！?？]/g, '');
  if (!/保养|维护/.test(query)) return false;
  return /^(?:我|我们|这台|我的|的|车子?|这车|拖拉机|没(?:有)?(?:什么|啥)?(?:问题|毛病|故障)|请|请问|就是|只是|就|想|看一下|看看|查一?下|查查|查|问一?下|保养手册|正常|日常|定期|常规|不知道|不清楚){0,9}(?:保养周期|保养间隔|维护周期|多久保养|多长时间保养)(?:一般|是|多长|多久|多少|时间|一次|呢|啊|呀|吗|小时){0,5}$/.test(query);
}

/** A component can be named after the model. Only user turns may
 * supply the service request. Do not interpret a symptom (such as oil
 * pressure loss) as an interval question, or transfer across machines. */
export function serviceIntervalPrompt(question: string, recent: string[], model?: string): DiagnosticReply | undefined {
  if (question.length > 90 || !/油|滤|冷却液/.test(question)) return;
  const q = question.replace(/[\s，,。.!！?？]/g, '');
  const parts = /^(?:(?:我|想|查|问|看|核对|的是|是|一下|请问|什么时候|多久|多长时间|多少小时|换|更换){0,7})((?:发动机)?机油(?:和机油滤芯)?|液压油|机油滤芯|柴油滤芯|空气滤芯|冷却液)(?:的|更换|换|保养|维护|周期|间隔|是|多久|多长|多长时间|多少|小时|一次|才|什么时候|呢|啊|呀|吗){0,8}$/.exec(q);
  if (!parts || !/周期|间隔|多久|多长|多少小时|什么时候/.test(q) && !recent.some(asksServiceInterval)) return;
  const item = parts[1];
  return {
    topic: item + '保养周期', supportLevel: 'none', causes: [], suggestions: [],
    understanding: model
      ? '还没查到适用于 ' + model.toUpperCase() + ' 的' + item + '保养间隔。需同时核对首次保养、常规保养和特殊工况。'
      : item + '的保养间隔要按机型和工况核对。',
    questions: [{ text: model ? '随车手册封面的编号和版次是什么？也可以提供保养表里这一行的原文。'
      : '铭牌上的品牌和完整机型是什么？' }],
    sourceNote: '',
  };
}

export function supportsReportedTopic(question: string, row: KnowledgeChunk) {
  if (!row.entryId || !/^TK-\d{4}$/.test(row.entryId)) return true;
  if (question.toUpperCase().match(/\bTK-\d{4}\b/g)?.includes(row.entryId)) return true;
  // Cold starting is a specific operating condition, not implied by the
  // mere fact that a starter cranks. Keep a cold-only card out of that turn.
  if (/冷起动|冷启动|低温起动|低温启动|冷车起动|低温下蓄电池/.test(row.heading + row.text) &&
      (!/冷车|凉车|天冷|低温|冷起动|冷启动|冬天|冬季|预热|严寒/.test(question) ||
        /不是冷|并非冷|不是低温|不是天冷|并非低温|只在热车|仅在热机/.test(question))) return false;
  const title = terms(row.heading.replace(/^TK-\d{4}｜/, '')).join(' ');
  const body = terms(row.text).join(' ');
  let first = '';
  for (const word of terms(question)) {
    if (/^[a-z]/.test(word)) {
      if (title.split(' ').includes(word) || body.split(' ').includes(word)) return true;
      continue;
    }
    for (let i = 1; i < word.length; i++) {
      const pair = word.slice(i - 1, i + 1);
      if (title.includes(pair)) return true;
      if (!body.includes(pair)) continue;
      if (first && first !== pair) return true;
      first = pair;
    }
  }
  return false;
}
