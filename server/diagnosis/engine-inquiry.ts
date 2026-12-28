import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import type { KnowledgeChunk } from '../knowledge/types';
import { engineFact, engineRequest, TROUBLE_LIMIT } from '../knowledge/engine-trouble';
import { resolveScope, type RetrievalContext, type ResolvedScope } from '../knowledge/scope';
import type { Section } from './symptom-table';

const book = /OM[A-Z]+\d{4,7}/i;
const driver = /^(?:车|干活|发动机|爬坡)?(?:没劲儿?|无力|没力气?|打不着火?|不好打火|不好启动|起动困难|启动困难|冒[黑白灰]烟|油耗高|费油|老熄火)(?:了)?(?:是?啥原因|是?什么原因|咋回事|怎么回事)?$/;
const details = /^(?:整机序列号\s*[A-Z]{0,2}\d{6}[\s,]*)?(?:随车)?(?:操作手册|手册|说明书)?\s*OM[A-Z]+\d{5,7}[\s,]*(?:印次|版次)?\s*(?:[A-Z]\d|\d{2}[A-Z]{3}\d{4})\s*(?:欧洲版|澳大利亚版|北美版|阿根廷版|南美洲版|墨西哥及出口版|英文出口版)?$/i;
const clean = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。?!、:]/g, '');
const neutral = '只看已有记录，不用重新起动或带负荷试车。';

function next(topic: string) {
  if (/打火|起动|启动|打不|不着/.test(topic)) return '当时马达完全不转、转得慢，还是能带动发动机却着不了车？';
  if (/没劲|没力|无力|动力|出力/.test(topic)) return '没劲时发动机转速也往下掉，还是转速正常、车速却上不去？';
  if (/烟/.test(topic)) return '烟从排气管出来还是从机身冒出？当时是冷车、热车还是带负荷？';
  if (/电瓶|充电|蓄电池|整车|全车/.test(topic)) return '当时仪表还有电吗，充电指示灯是什么状态？';
  return '当时是刚起动、热车空转，还是已经带上负荷？仪表有没有报警？';
}

// Only literal details from the operator may complete a previous question.
// A number suggested by the assistant can never select a book.
export function engineInquiry(history: DiagnosticHistoryMessage[], scope: RetrievalContext) {
  if (scope.brand !== '约翰迪尔' || !scope.model || scope.engineModel || scope.faultCodes?.length ||
      /^(?:3036E|3045B|3050B)$/i.test(scope.model)) return;
  const user = history.filter(turn => turn.role === 'user').map(turn => turn.content.trim());
  if (!user.length || user.length > 2) return;
  let question = user[0];
  if (user.length === 2) {
    const answer = user[1].normalize('NFKC');
    if (details.test(answer) && driver.test(clean(question))) question = answer + '，' + question;
    else if (driver.test(clean(answer)) && details.test(question.normalize('NFKC'))) question += '，' + answer;
    else return;
  }
  if (book.test(question)) {
    const req = engineRequest(question, resolveScope(question, scope));
    if (req) return { question, query: question };
    return;
  }
  // Existing field intake owns unidentified equipment and urgent reports.
  if (user.length !== 1 || !driver.test(clean(question)) || /烟/.test(question)) return;
  const reply: DiagnosticReply = { topic: scope.model + ' · ' + clean(question), supportLevel: 'none', causes: [],
    suggestions: [], sourceNote: '', understanding: neutral + '如果手边有随车说明书，发封面编号和印次就能核对这台车的故障表。',
    questions: [{ text: next(question) }] };
  return { reply };
}

export function engineGroup(question: string, chunks: KnowledgeChunk[], scope: ResolvedScope): Section | undefined {
  const req = engineRequest(question, scope);
  if (!req || !chunks.length || chunks.length > TROUBLE_LIMIT) return;
  const first = chunks[0];
  const rows = [];
  for (const chunk of chunks) {
    const fact = engineFact(chunk, req, scope);
    if (!fact || chunk.sourceId !== first.sourceId || chunk.version !== first.version ||
        chunk.scopeBoundary !== first.scopeBoundary || chunk.applicability !== 'matched' ||
        chunk.retrieval?.referenceOnly || chunk.retrieval?.recall !== 'keyword' ||
        !['exact', 'series'].includes(chunk.retrieval.tier ?? '')) return;
    rows.push({ chunk, ...fact });
  }
  const { group, title } = rows[0];
  if (rows.some(r => r.group !== group || r.title !== title) || new Set(rows.map(r => r.value)).size !== rows.length) return;
  const selected = req.factor ? rows.filter(r => clean(r.value) === req.factor) : rows;
  const items = selected.map(({ chunk, value }, i) => ({ chunk, value, order: i + 1, check: false }));
  const book = { number: req.number, issue: req.issue, source: first.sourceId!, group: 'ENGINE' };
  return { group, title, items, count: rows.length, follow: next(title),
    req: { subject: req.subject, model: first.models!.find(m => clean(m) === clean(req.model))!, book, explicit: true, ordinal: 0, fold: false, factor: req.factor } };
}


function fieldFollowup(topic: string) {
  if (/悬挂|提升|油缸|机具/.test(topic)) return '上次是空载也抬不动，还是挂上农具才出现？只说当时的情况，不要再试。';
  if (/空调|鼓风机|暖风/.test(topic)) return '当时风量正常吗？是没有风，还是有风但温度不对？';
  if (/车速|换挡|起步|变速箱/.test(topic)) return '当时在哪个挡位，仪表上有没有报码？';
  if (/灯|马达|电瓶|继电器|开关/.test(topic)) return '当时其他电器还能用吗？有没有同时亮起的警告灯？';
  return next(topic);
}

function chapterReadout(section: Section, safety?: DiagnosticReply): DiagnosticReply {
  const { req, title, items } = section;
  const first = items[0].chunk;
  const stop = /制动|转向|方向盘|机油压力低|敲击|过热|关不掉|STOP|车轮紧固|高压|PTO|动力输出轴/i.test(title + items.map(i => i.value).join(' '));
  const precautions = [
    safety?.understanding,
    stop && '先安全停机，勿继续作业或带故障试车。涉及安全的检查交合格维修人员处理。',
    /过热/.test(title) && '热机时切勿开启冷却系统压力盖。',
    /挂接|液压|机具|悬挂|油缸/.test(title) && '远离机具下方和受压油路，切勿用手试漏。',
    /冒烟/.test(title) && '先确认是排气管冒烟。若机身冒烟或有焦味，立即安全停机、撤离并求助。',
    /启动|充电|电气|电瓶|马达/.test(title) && '不要短接启动或绕过保护。',
    items.some(i => /喷油|燃油/.test(i.value)) && '不要松动高压油管或用手试漏。',
  ].filter(Boolean);
  const label = first.scopeBoundary?.split('\n').at(-1)?.split('。')[0]
    .replace(/^仅 [A-Za-z0-9、]+[，]?/, '').replace(/([，]?)OM[A-Z]+\d+ 电子手册$/, '');
  const where = new Map<string, string[]>();
  for (const { chunk } of items) {
    const place = /^(.*，表 \d+)，第 (\d+) 行/.exec(chunk.locator ?? '');
    if (place) {
      const lines = where.get(place[1]) ?? [];
      lines.push(place[2]);
      where.set(place[1], lines);
    }
  }
  const positions = [...where].map(([source, lines]) => source + ' 第 ' + lines.join('、') + ' 行');
  const answer = items.length === 1 && !stop && !safety
    ? [items[0].value + '。', /^- 原文处理方向：(.+)$/m.exec(first.text)?.[1]].filter(Boolean).join('')
    : items.map(({ value, order }) => order + '. ' + value).join('\n');
  return {
    topic: req.model + ' · ' + title, supportLevel: 'reference_only', causes: [],
    understanding: [...precautions, req.model + ' · ' + title + (label ? '（' + label + '）' : '') + '。' +
      '以下只对应这册手册的核查项，实车还需核对印次和配置。', answer,
      items.length === 1 && '检修前须按手册停机隔离，专业操作交合格维修人员处理。'].filter(Boolean).join('\n'),
    suggestions: safety?.suggestions.filter(step => !step.evidenceIds.length) ?? [],
    questions: stop || safety || req.factor ? [] : [{ text: fieldFollowup(title) }],
    sourceNote: req.book.number + ' · ' + (positions.join(' / ') || first.locator),
  };
}

export function engineReadout(section: Section, safety?: DiagnosticReply): DiagnosticReply {
  if (section.group === 'WEB') return chapterReadout(section, safety);
  const { req, title, group, items } = section;
  const first = items[0].chunk;
  const pages = [...new Set(items.map(({ chunk }) => Number(/^PDF物理第(\d+)页/.exec(chunk.locator!)?.[1])))].sort((a, b) => a - b);
  const bookLine = first.scopeBoundary?.split('\n').at(-1)?.split('随车手册 ').at(-1)?.split('。')[0];
  const hazards = /^(?:HOT|LOWOIL|KNOCK)$/.test(group) ? '先安全停机，勿带故障试车。' +
    (group === 'HOT' ? '热机时不要打开冷却系统压力盖。' : '') :
    group === 'SMOKE' ? '先确认烟源。若机身冒烟或有焦味，立即安全停机、撤离并求助，以下仅适用于发动机排气。' :
    /^(?:CHARGE|LAMP|DEAD|WATER|START|SLOW|UNDER|HARD|CRANK|DIFF)$/.test(group) ? '不要短接起动或绕过保护。' : '';
  const precaution = safety?.understanding.split('\n').filter(line =>
    !items.some(item => line === '手册对这一现象列出的可能原因：' + item.value + '。')).join('\n').trim();
  // Organize long groups by the wording of the cited causes. The order
  // is a reading aid, never a probability estimate or a repair sequence.
  const sections = new Map<string, string[]>();
  for (const { value } of items) {
    const name = /负载|负荷|气温|海拔|环境|操作|挡位|温度低|天气/.test(value) ? '工况' :
      /进气|空气|排气|涡轮|增压|中冷/.test(value) ? '进排气' :
      /燃油|柴油|喷油|油箱|供油|油水分离/.test(value) ? '燃油系统' :
      /机油|冷却|水箱|散热|风扇/.test(value) ? '润滑与冷却' :
      /电|保险丝|线束|接头|开关|起动机|传感器/.test(value) ? '电气' : '其他';
    const list = sections.get(name) ?? [];
    list.push(value);
    sections.set(name, list);
  }
  const list = items.length > 5 && sections.size > 1
    ? Array.from(sections, ([name, values]) => '• ' + name + '　' + values.join('；') + '。')
    : items.map(({ value, order }) => (items.length === 1 ? '' : order + '. ') + value + '。');
  const action = /^- 原文处理方向：(.+)$/m.exec(first.text)?.[1];
  const fuel = items.some(i => /燃油|喷油|油管/.test(i.value)) ? '不要松开高压油管或用手试漏。' : '';
  return { topic: req.model + ' · ' + title, supportLevel: 'reference_only', causes: [],
    understanding: [precaution, hazards + fuel, req.model + ' · ' + title + '。' +
      (req.factor ? '手册将它列为可能原因，需结合实车核实。' : '手册列出的可能原因，需结合实车核实。'),
      ...list, items.length === 1 && action && '原表处理方向供合格维修人员核对，作业前须按本机规程停机隔离。' + action].filter(Boolean).join('\n'),
    suggestions: safety?.suggestions.filter(step => !step.evidenceIds.length) ?? [],
    questions: safety || req.factor || /^(?:HOT|LOWOIL|KNOCK)$/.test(group) ? [] : [{ text: section.follow }],
    sourceNote: (bookLine || req.book.number + ' ' + req.book.issue) + ' · ' +
      (pages.every(p => Number.isInteger(p) && p > 0) ? 'PDF 第 ' + pages.join('、') + ' 页' : first.locator) };
}
