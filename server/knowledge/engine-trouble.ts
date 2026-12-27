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

// Only route a complete symptom heading or its spoken equivalent. Part
// names like 发动机 also occur in speed, displacement and maintenance
// questions. Never use a token inside such a question as a symptom.
// This is a routing vocabulary only. The selected edition's card must
// independently contain the exact term and verified evidence.
const symptoms = new Set([
  '发动机冒烟、冒烟、排气冒烟、排气管冒烟、车冒烟',
  '发动机冒白烟、冒白烟、排气冒白烟、排气管冒白烟、排白烟、发动机冒白烟了、车冒白烟、吐白烟、冒白色的烟、冒白烟了、排气管白烟',
  '发动机冒黑烟或灰烟、冒黑烟、冒灰烟、冒黑烟了、冒灰烟了、发动机冒黑烟、发动机冒灰烟、排气管冒黑烟、排气管冒灰烟、排气冒黑烟、排气冒灰烟、车冒黑烟、排黑烟、吐黑烟、黑烟大、老是冒黑烟、黑烟多、烟筒冒黑烟、排气管黑烟、排气管灰烟',
  '发动机动力不足、没劲、没有劲、没力气、没力、没劲儿、动力不足、发动机没劲、干活没劲、发动机无力、发动机没力、出力不足、没力气了、干活没力、发动机功率不足、没劲了、车没劲、车没力、车没劲了、感觉没劲、爬坡没劲',
  '发动机敲击、发动机有敲击声、发动机敲缸、发动机敲击声、发动机敲缸响、敲缸、发动机里有敲击声',
  '发动机机油压力低、机油压力低、机油压力太低、机油压力不足、机油压力偏低、机油压力过低、机油压力不够、发动机机油压力不足、机油压力小',
  '发动机机油消耗过高、机油消耗大、机油消耗过多、机油消耗高、费机油、机油用得快、耗机油、耗机油多、机油消耗快、机油消耗过高、机油消耗量大、机油掉得快、机油耗得快',
  '发动机温度低于正常、发动机温度低、发动机温度过低、发动机温度上不来、发动机温度太低、发动机温度偏低',
  '发动机能被带动但不起动、马达转但打不着、启动机转但打不着、马达能转就是不着火、能转但是打不着、起动机带动发动机但不着火、发动机转但是打不着、发动机转但不着火、能盘车但不起动、转得动打不着、转得动但打不着、马达转不着火',
  '发动机起动困难、发动机不容易起动、启动费劲、起动费劲、很难打火',
  '发动机过热、发动机高温、水温高、水温太高、水温过高、发动机温度高、发动机温度过高、冷却液温度过高、发动机过热了、水温高了、老是高温、发动机发热、水温偏高、发动机水温高、车高温',
  '发动机运转不平稳或熄火、运转粗暴或熄火、运转粗糙、发动机熄火、发动机转得不稳',
  '发动机运转不稳或频繁熄火、老熄火、频繁熄火、经常熄火、运转不稳、发动机老熄火、发动机经常熄火、发动机运转不稳、发动机老是熄火、发动机不稳定、发动机运转不平稳、老是熄火、运转不平稳',
  '发动机运转时充电系统指示灯亮、着车后充电灯亮、发动机运转时充电灯亮、发动后充电指示灯亮、车着了充电灯还亮、启动后充电灯还亮',
  '发动机难起动或无法起动、不好打火、发动机难启动、发动机难起动、启动困难、起动困难、打不着火、不好启动、启动不了、发动机打不着、发动机打不着火、打不着、点不着火、发动机启动不了、发动机起动不了、无法启动、不能启动、打不起来火、着不了车、打不着车、车打不着、车打不着火',
  '整车电气系统不工作、整车没电、全车没电、全车没反应、全车不通电、整车不通电、整个电气系统不工作、整车都没电、全车都没电、整车电路不工作',
  '油门无法使发动机达到全转速、油门到底转速上不去、油门加到头达不到最高转速、满油门转速上不去、加满油门也到不了最高转速',
  '燃油消耗过高、油耗高、费油、柴油用得快、耗油量大、燃油消耗大、油耗太大、耗油高、很费油、费柴油、柴油耗得快、油耗突然变高、油耗变高了',
  '电气系统充电不足、充电不足、整车充电不足、充不满电',
  '蓄电池不能充电、电瓶充不进电、电瓶不充电、电瓶充不上电、电瓶充不进去电、蓄电池不充电、蓄电池充不上电、蓄电池充不进电、电瓶充不进去、电瓶不进电、蓄电池无法充电',
  '蓄电池耗水过多、电瓶水消耗快、电瓶耗水多、蓄电池耗水量大、电瓶掉水快',
  '起动机不工作、起动机不转、启动机不转、马达不转、启动机不工作、起动机没反应、启动机没反应、马达没反应、启动马达不转、起动马达不转、马达不动、启动机不动、起动机不动、启动马达没反应、打火马达不转、打火时马达不转、打火马达没反应、马达不工作',
  '起动机转动缓慢、起动机转得慢、启动机转得慢、马达转得慢、马达转得很慢、起动机转速低、马达转速慢、马达转不快、马达转得特别慢、启动机转速低、马达转得慢没劲、启动马达转得慢、起动机转动慢、启动机转动慢、开机马达转得慢、打火马达转得慢',
].flatMap(line => line.split('、')));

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
  if (!symptoms.has(subject)) return;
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
