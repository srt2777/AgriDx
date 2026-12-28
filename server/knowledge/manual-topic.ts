import { tyreMatches } from './small-tyre';

// Topic groups belong to individual, reviewed facts. They are neither
// conversation examples nor alternate answers supplied by a document.
export const MANUAL_TOPIC = /^- 检索主题：([^\r\n]+)$/m;

function normal(text: string) {
  return text.normalize('NFKC').toUpperCase().replace(/[×*]/g, 'X')
    .replace(/[‐‑–—]/g, '-').replace(/(?<=\d)\s*X\s*(?=\d)/g, 'X');
}

function hasTerm(query: string, name: string): boolean {
  const term = normal(name.trim());
  // The sulphur content of diesel is often asked as 柴油硫含量.
  if (term === '燃油硫含量' && /柴油(?:中|的)?硫含量/.test(query)) return true;
  if (!term || !query.includes(term)) return false;
  // Capacity loss and drive noise are symptoms, not nameplate lookups.
  if (/^(?:蓄电池|电瓶)容量$/.test(term) && /(?:蓄电池|电瓶)容量(?:偏低|低|不足|下滑|下降|变小|不够)/.test(query)) return false;
  if (term === '后桥最终传动' && /后桥最终传动(?:有)?(?:异响|噪声|发热|漏油)/.test(query)) return false;
  if (/^油箱(?:容量|多大|多少升|能装多少)/.test(term) &&
      /(?:液压|转向|机|变速(?:箱)?|传动|副|附加|备用|后桥|前桥|制动|尿素|润滑|齿轮)(?:系统)?(?:的)?\s*油箱/.test(query)) return false;
  // Asking whether to check a setting or which wheel to set first is
  // different from asking for the value from the specification table.
  // “发动机型号为 SF138-2，空载磨合几分钟” supplies the engine.
  // A model label followed by an identifier is not the lookup subject.
  // Keep the untouched question for scope checks and equipment conflicts.
  if (/^(?:发动机|柴油机)型号$/.test(term)) {
    const declared = query.replace(/(?:发动机|柴油机)型号\s*(?:是|为|[:=])?\s*(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9.-]*/g, '');
    return declared.includes(term);
  }
  if (term === '主传动齿轮' && /主传动齿轮轴承座/.test(query)) return false;
  if (term === '前束' && /磨合/.test(query) && !/多少|多大|毫米|范围|数值/.test(query)) return false;
  if (/^[前后]轮(?:轮)?距$/.test(term) && /前后轮距先调|先选前轮距还是后轮距|先定后轮距/.test(query)) return false;
  if (!/^[A-Z0-9]/.test(term)) return true;
  // Preserve the entire implement number, pitch and strength grade. E.g.
  // 2BML-6A, 2BML-60 and 2BML-6/8 are not the 2BML-6 row.
  const part = /[A-Z][\w]*-\d|^\d[A-Z]+-|^M\d+X\d|^\d+(?:[-·]\d+){2,}$/.test(term);
  const continuation = part ? /[A-Z0-9./_-]/ : /[A-Z0-9.]/;
  let pos = query.indexOf(term);
  while (pos >= 0) {
    if (!continuation.test(query.charAt(pos - 1)) && !continuation.test(query.charAt(pos + term.length))) return true;
    pos = query.indexOf(term, pos + 1);
  }
  return false;
}

// Match a complete, single-field table request after a supplied publication
// and serial. "额定转速" must not win a question about "额定转速下的扭矩".
export function printedFieldRequest(question: string, text: string): boolean {
  const selectors = /^- 图表(?:查值|边界)：([^｜\r\n]+)｜/m.exec(text)?.[1];
  if (!selectors || !manualTopicMatches(question, selectors)) return false;
  const name = selectors.split('＋')[0];
  const q = normal(question).trim().replace(/[?。!]+$/, '').split(/[。,;:!?]/).at(-1)?.trim() ?? '';
  const label = q.replace(/^(?:请问|这车的?|这台车的?|查一下|想查|帮我查)\s*/, '').replace(/\s/g, '');
  return name.split('、').some(term => {
    const field = normal(term).replace(/\s/g, '');
    return field.length >= 3 && label.startsWith(field) && /^(?:的)?(?:是|有|为)?(?:几升|多大|多少|什么|什么类型|什么型式|什么结构)?(?:啊|呀|呢)?$/.test(label.slice(field.length));
  });
}

// Only for fault rows with an explicit set of colloquial symptom names.
// A denied or recovered symptom is not a second fault. Keep separate clauses
// independent, e.g. “不冒黑烟了，发动机还是没劲”.
export function reportedFaultTopic(question: string, topic: string): boolean {
  if (topic.includes('＋')) return manualTopicMatches(question, topic);
  const phrases = normal(topic).split('、').map(value => value.trim()).filter(Boolean);
  const enginePower = /动力不足|发动机没劲/.test(topic);
  return normal(question).split(/[。!?、,;，\n]/).some(part => {
    if (enginePower && /液压|油缸|提升|升降|转向|方向盘|制动|刹车|电瓶|起动机|启动机|马达/.test(part) &&
        !/(?:发动机|柴油机|引擎)(?:也|还是|仍然|有点|现在|感觉|总是|一直|突然|就|很|不太|特别){0,4}(?:没劲|没力|无力|拉不动|动力|乏力)/.test(part)) return false;
    return phrases.some(phrase => {
      const offset = part.lastIndexOf(phrase);
      if (offset < 0) return false;
      const before = part.slice(0, offset);
      const after = part.slice(offset + phrase.length);
      return !/(?:并非|并不|不是|没有|没再|没见|不再|不是说|没说|没|不|无|未见|未|排除)(?:出现过?|发生|发现|感觉到?|明显的?|再|过|冒|排|吐|出|有|说|看到|看到过|发动机|排气管|车子|车|任何|什么|了){0,6}$/.test(before) &&
        !/^(?:的情况|的现象|的问题)?(?:已经|早就|现在|已|也)?(?:没有了|消失|解决|已排除|排除了|恢复正常|没了)/.test(after);
    });
  });
}

// A callout is local to its figure. Match both full identifiers, including
// the two parts of a chapter figure, before any general phrase matching.
function figureCallout(query: string, topic: string): boolean | undefined {
  const key = /^图(\d+(?:-\d+)?)(?:、图 \1)?＋(?=\d+号(?:、|$))/.exec(topic);
  const circuit = /^电气原理图、电路图、线路图、电气图＋(?=\d+号(?:、|$))/.exec(topic);
  if (!key && !circuit) return undefined;
  const figures = new Set(Array.from(query.matchAll(/(?:图(?:号)?|FIG\.?)\s*(\d+(?:\s*-\s*\d+)?)(?![A-Z0-9]|\s*[-./]\s*\d)/g),
    match => match[1].replace(/\s/g, '')));
  const electrical = /电气原理图|电路图|线路图|电气图/.test(query);
  if (key ? electrical || figures.size !== 1 || !figures.has(key[1]) : !electrical || figures.size > 0) return false;
  // Do not answer one end of a range, a list or a correction.
  const labels = query.replace(/(?:图(?:号)?|FIG\.?)\s*\d+(?:\s*-\s*\d+)?/g, '#');
  if (/\d\s*(?:号)?\s*(?:和|或|及|、|,|到|至|~|与|以及|还有|跟|跟着)\s*(?:第|编号|标号|序号)?\s*\d|不是|并非|别看|不要查|排除/.test(labels)) return false;
  const numbers = new Set<string>();
  for (const match of query.matchAll(/(?:标号|编号|件号|序号|标注|位置号)\s*[:#]?\s*(\d+)(?![A-Z0-9]|[./-]\d)|(?<![A-Z0-9./-])(\d+)\s*号(?!图|[A-Z0-9])/g)) {
    numbers.add(match[1] || match[2]);
  }
  if (numbers.size !== 1) return false;
  return topic.slice(topic.indexOf('＋') + 1).split('、').includes([...numbers][0] + '号');
}

export function manualTopicMatches(question: string, topic: string): boolean {
  if (/^[前后]轮、[前后]胎＋/.test(topic) && topic.endsWith('＋胎压、气压、充气压力、打多少气')) {
    return tyreMatches(question, topic);
  }
  const q = normal(question);
  // Distinguish the beam indicator inside the tachometer from a flood
  // light or an aiming instruction that also mentions the dip switch.
  if (!topic.includes('＋') && topic.split('、').includes('远光灯') && topic.split('、').includes('转速显示') &&
      /远光(?:灯)?指示(?:灯|器)|变光开关.{0,5}脚踏/.test(q)) return true;
  if (topic.startsWith('图') || topic.startsWith('电气原理图、')) {
    const callout = figureCallout(q, topic);
    if (callout !== undefined) return callout;
  }
  // Suffixes distinguish bearing types. Do not accept a base number
  // inside 6307-2RS, a longer size or the other member of a comparison.
  const code = /^([A-ZК\d.×]+)(?:、[^＋]+)?＋(?:轴承|滚针|O形圈|油封)(?:、|$)/.exec(topic)?.[1];
  if (code) {
    // Retain the Cyrillic К in the designation printed in the Russian book.
    // A bare size is not interchangeable with a complete oil seal designation.
    const items = q.replace(/(?<![A-Z0-9._/-])(?:DF(?:254|304|354|404)G2-?6|SF24[04])(?![A-Z0-9._/-])/g, ' ')
      .replace(/\b(FB|W|PD|SD|PG|SG)\s+(?=\d+X)/g, '$1')
      .match(/(?<![A-ZК0-9._/-])(?:[A-Z]{0,2}\d+(?:\.\d+)?(?:X\d+(?:\.\d+)?){1,2}|[A-Z]{0,2}\d{3,8}[A-ZК0-9]*|\d+[A-Z]+\d+)(?:[-/._][A-ZК0-9]+)*(?![A-ZК0-9._/-])/g) ?? [];
    if (new Set(items).size !== 1 || items[0] !== normal(code) || /不是|并非|排除|通用吗|互换|替代/.test(q)) return false;
  }
  if (topic.startsWith('半轴壳与后桥壳、') || topic.startsWith('主传动齿轮轴承座与后桥壳、')) {
    const threads = new Set(q.match(/(?<![A-Z0-9./_-])M\s*\d+[A-Z0-9./_-]*/g));
    const grades = new Set(q.match(/(?<![\d.])\d{1,2}\.\d+(?![\d.])/g));
    if (threads.size !== 1 || !threads.has('M12') || grades.size !== 1 || !grades.has('8.8') ||
        /不是|并非|替代|换成|改用|螺距|细牙|粗牙|润滑|干装|涂油|涂胶/.test(q)) return false;
  }
  // The ordinary table heading explains how to read the columns. For a
  // supplied thread designation use a matching row or ask for missing data.
  if (/^(?:普通装配|螺丝|螺栓)、/.test(topic) && /查表条件/.test(topic) &&
      /(?<![A-Z0-9])M\s*\d+/.test(q) && /扭矩|力矩/.test(q)) return false;
  if (/^M\d+×/.test(topic)) {
    // A table for ordinary assembly never sets the torque of a particular
    // component. Do not choose a default pitch, grade or assembly column.
    if (!/普通装配|一般装配|通用装配|通用螺栓/.test(q) ||
        /专用|轮辋|轮毂|车轮|轮胎|飞轮|缸盖|气缸|连杆|喷油|转向|制动|液压|刹车|安全带|防翻|支架|放油|机滤|车桥|底盘|缸体|排气管|PTO|机脚|配重|悬挂/.test(q) ||
        new Set(q.match(/M\s*\d+(?:X[\d.]+)?/g)).size !== 1 ||
        new Set(q.match(/(?<![\d.X])\d{1,2}\.\d(?![\d.])/g)).size !== 1) return false;
  }
  return topic.split('＋').every(group => group.split('、').some(name => hasTerm(q, name)));
}
