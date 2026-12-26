import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import type { DiagnosticReply } from '../../shared/diagnosis';
import { MANUAL_TOPIC, manualTopicMatches } from '../knowledge/manual-topic';
import { peekKnowledgeSnapshot, type KnowledgeSnapshot } from '../knowledge/snapshot';
import { canonicalBrand, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { assessSuggestedAction } from './answerGuard';

const cover = '随车手册封面上的编号和市场版本怎么写？';
const market = '封面或版权页印的是哪个市场版本？';
const number = '随车操作手册的编号怎么写？';
const drive = '实车是两轮驱动还是四轮驱动？';
const fluid = '想核对的是发动机机油、变速箱油、燃油，还是单独的液压油箱？';
const prompts = [cover, market, number, drive, fluid];
const tank = /(?:液压(?:系统)?|发动机|机|变速(?:箱)?|副|附加|备用)(?:的)?\s*油箱(?:的)?(?:容量|多大|多少升|能装多少)/;
const source = 'SRC-KB-M7040SU-3C34199711';
const topics = new WeakMap<KnowledgeSnapshot, { topic: string; needsDrive: boolean; number: string }[]>();

// Store only the selectors of the current reviewed document. A reply must
// still pass the normal lookup, market, configuration and citation checks.
function selectors() {
  const snapshot = peekKnowledgeSnapshot();
  if (!snapshot) return [];
  let list = topics.get(snapshot);
  if (!list) {
    list = [];
    for (const row of snapshot.chunks) {
      if (row.sourceId !== source || row.requiredMarket !== 'US' || !row.requiredManualNumber ||
          row.entryType === '维护/故障知识' || !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified') continue;
      const topic = MANUAL_TOPIC.exec(row.text)?.[1];
      if (topic) list.push({ topic, needsDrive: !!row.requiresExplicitDrive, number: row.requiredManualNumber });
    }
    topics.set(snapshot, list);
  }
  return list;
}

const unknown = /^(?:我(?:也|还|现在)?|暂时)?(?:没带(?:手册)?|不清楚|不确定|不知道|没看清|看不清|没有手册|没找到|手边没有)$/;
const field = /^(?:实车|实际是|是|编号是|封面是|手册号是|手册编号是|补充[:：]?)?\s*(?:(?:美(?:国)?版|美国市场|美规|3C341-9971-1|[24]WD|[两二四]驱|[两二四]轮驱动)[，,、 ]*){1,3}$/i;

export function kubotaInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { question: string; query: string; reply?: undefined } | { reply: DiagnosticReply; question?: undefined; query?: undefined } | undefined {
  const model = scope.model?.trim().toUpperCase();
  if (!model || !/^M7040SUD?$/.test(model) || canonicalBrand(scope.brand) !== '久保田') return;
  const label = model + ' 手册核对';
  let start = history.length - 1;
  while (start >= 2 && history.length - start < 7 && history[start - 1].role === 'assistant' &&
    history[start - 1].content.includes(label) && prompts.some(prompt => history[start - 1].content.includes(prompt))) start -= 2;
  if (start < 0 || history[start].role !== 'user') return;
  const original = history[start].content;
  if (original.length > 220 || /漏油|冒烟|黑烟|蓝白烟|过热|开锅|失灵|异常|失效|报警|打不着|故障|熄火了|怎么办|现在|没劲|不转|不动|怎么修|怎么调|怎么换|怎么拆|还在|继续|着火|比较|对比|是否可以|试车/.test(original) ||
      assessSuggestedAction(original).restricted) return;
  const ask = (message: string, prompt?: string) => {
    const reply: DiagnosticReply = { topic: label, understanding: label + '。' + message, supportLevel: 'none', causes: [], suggestions: [],
      questions: prompt ? [{ text: prompt }] : [], sourceNote: prompt ? '待核对随车资料。' : '未引用具体参数。' };
    return { reply };
  };
  let question = original;
  if (tank.test(question)) {
    if (start === history.length - 1) return ask('不同油液的容量和检查位置不能混用。', fluid);
    if (!history[start + 1].content.includes(fluid) || history[start + 2]?.role !== 'user') return;
    const value = history[start + 2].content.normalize('NFKC').trim().replace(/[。.!?]+$/, '');
    if (/^(?:就是|是)?(?:单独的?)?液压油箱$/.test(value)) {
      return ask('还没有该车独立液压油箱的核验值。请核对油箱铭牌或附件手册，别套用变速箱容量。');
    }
    const selected = /^(?:我问的?是?|我要查|就是|是)?(发动机机油|机油|变速箱油|变速器油|燃油|柴油)(?:的?容量)?$/.exec(value)?.[1];
    if (!selected) return;
    const topic = /机油/.test(selected) ? '发动机机油容量' : /变速/.test(selected) ? '变速箱油容量' : '燃油箱容量';
    question = question.replace(tank, topic);
    start += 2;
  }
  const rows = selectors().filter(row => manualTopicMatches(question, row.topic));
  if (!rows.length) return;
  for (let i = start; i < history.length; i += 2) {
    const resolved = resolveScope(question, scope);
    if (resolved.identityConflict || resolved.ambiguous || resolved.models.length !== 1 ||
        resolved.models[0].toUpperCase() !== model || resolved.driveConfigurations.length > 1) return;
    const ids = resolved.manualNumbers ?? [];
    if (ids.length > 1 || ids.length && !rows.some(row => row.number === ids[0]) ||
        /欧洲|加拿大|日本|中国|国行|北美版|欧版|日版|不是美|非美/.test(question)) return;
    const missing = !ids.length ? (resolved.unitedStatesEdition ? number : cover) :
      !resolved.unitedStatesEdition ? market :
      rows.some(row => row.needsDrive) && !resolved.driveConfigurations.length ? drive : undefined;
    if (!missing) {
      if (start === i && original === question || i !== history.length - 1) return;
      return { question, query: '久保田 ' + model + ' ' + question };
    }
    if (i === history.length - 1) return ask(missing === drive ?
      '这项数据分两驱和四驱，不能只凭型号后缀选列。' : '要先确认手册适用于这台车。', missing);
    if (history[i + 1]?.role !== 'assistant' || !history[i + 1].content.includes(missing) || history[i + 2]?.role !== 'user') return;
    const value = history[i + 2].content.normalize('NFKC').trim().replace(/[。.!?]+$/, '');
    if (unknown.test(value)) return ask(missing === drive ?
      '先核对车辆资料中的 2WD 或 4WD 标记，确认前不要套用前桥或底盘参数。' :
      '可以稍后看封面或已有铭牌记录，无需启动车辆。');
    // Comparing both columns is not a vehicle selection. Ask for one vehicle.
    if (missing === drive && /^(?:两驱和四驱|四驱和两驱|两驱四驱|2WD和4WD|两个|两种)(?:都有|都要|全有|都看)?$/i.test(value)) {
      if (i + 2 === history.length - 1) return ask('这项数据按实车分列。请一次核对一台车。', drive);
      continue;
    }
    if (/^(?:日本版|日版|欧洲版|欧版|国行|中国版|加拿大版|非美版)\s*(?:3C341-9971-1)?$/i.test(value)) {
      return ask('该市场版本与已核对的美国版不符，请按随车手册的对应表格确认。');
    }
    if (value.length > 62 || !field.test(value)) return;
    question = value + '。' + question;
  }
}
