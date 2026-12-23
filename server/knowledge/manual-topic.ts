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
