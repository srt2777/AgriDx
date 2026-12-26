// Topic groups belong to individual, reviewed facts. They are neither
// conversation examples nor alternate answers supplied by a document.
export const MANUAL_TOPIC = /^- 检索主题：([^\r\n]+)$/m;

function normal(text: string) {
  return text.normalize('NFKC').toUpperCase().replace(/[×*]/g, 'X')
    .replace(/[‐‑–—]/g, '-').replace(/(?<=\d)\s*X\s*(?=\d)/g, 'X');
}

function hasTerm(query: string, name: string): boolean {
  const term = normal(name.trim());
  if (!term || !query.includes(term)) return false;
  if (/^油箱(?:容量|多大|多少升|能装多少)/.test(term) &&
      /(?:液压|转向|机|变速(?:箱)?|传动|副|附加|备用|后桥|前桥|制动|尿素|润滑|齿轮)(?:系统)?(?:的)?\s*油箱/.test(query)) return false;
  if (!/^[A-Z0-9]/.test(term)) return true;
  // Preserve the entire implement number, pitch and strength grade. E.g.
  // 2BML-6A, 2BML-60 and 2BML-6/8 are not the 2BML-6 row.
  const part = /[A-Z][\w]*-\d|^\d[A-Z]+-|^M\d+X\d/.test(term);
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

export function manualTopicMatches(question: string, topic: string): boolean {
  const q = normal(question);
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
