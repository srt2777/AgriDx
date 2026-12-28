import type { KnowledgeChunk } from './types';
import { queryWithoutIdentity } from './scope';

// For a lookup by ID the retriever has already checked the original
// manual, model, edition, market and serial. Remove only matched values
// when deciding whether the remaining question is a standalone citation.
export function standaloneFigureId(subject: string, issue?: string, serial?: string): boolean {
  let rest = subject.normalize('NFKC').toLowerCase();
  if (issue && /^\d{2}[A-Z]{3}\d{4}$/.test(issue)) {
    rest = rest.replace(/(?:版次\s*)?\b\d{2}[a-z]{3}\d{4}\b/g,
      date => date.endsWith(issue.toLowerCase()) ? ' ' : date);
  }
  if (serial) {
    rest = rest.replace(/(?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:=#]?\s*([a-z]{1,2}\d{6}|[a-z][a-z0-9]{9}\d{7})(?![a-z0-9._-])/g,
      (declared, value: string) => value === serial.toLowerCase() ? ' ' : declared);
  }
  return !rest.replace(/查阅|查看|查询|检索|随车|简体中文出口版|英文出口版|北美版|欧洲版|澳大利亚版|日本版|日本出口版|阿根廷版|墨西哥及出口版|南美洲版|操作手册|手册|说明书|知识条目?|[\s,。?!、:()]/g, '');
}

// These names identify an illustration in a specific publication. A caption
// never establishes what is fitted to a tractor or how to repair it.
export function isFigureLabel(chunk: KnowledgeChunk): boolean {
  return chunk.entryType === '机型资料' && !!chunk.entryId?.includes('-LEGEND-P');
}

type Mark = { slot: string; printed: string; physical: string; name: string; text: string };
const normalized = (s: string) => s.normalize('NFKC').replace(/[‐‑–—]/g, '-').replace(/\s/g, '').toLowerCase();
const artwork = /^- 图表查值：图例印页(\d{1,3}[A-Z]?-\d{1,3})、图例物页([1-9]\d{0,3})＋图例标号([A-Z][A-Z0-9]?|[1-9]\d?)｜(图中 \3 指“([^\r\n｜]+?)”。见《[^\r\n｜]+》。)$/m;

function markOf(chunk: KnowledgeChunk): Mark | undefined {
  if (!isFigureLabel(chunk)) return;
  // Earlier reviewed attachments carry a single PDF page plus the old
  // citation, sometimes also a plain printed page. Never derive the printed
  // number from the PDF offset or interpret an arbitrary "(A)" as artwork.
  if (chunk.locator?.includes('。附件定位；')) {
    const location = /^PDF物理第([1-9]\d{0,3})页。附件定位；证据：/.exec(chunk.locator);
    const id = /-LEGEND-P([1-9]\d{0,3})-([A-Z]{1,2})$/.exec(chunk.entryId ?? '');
    const row = /^- 手册要点：(本页标记 ([A-Z]{1,2}) 指“([^“”\r\n｜]+?)”。见《[^《》\r\n｜]+》。)$/m.exec(chunk.text);
    if (!location || !id || !row || !chunk.sourceId || !chunk.requiredManualNumber || !chunk.requiredManualIssue ||
        id[1] !== location[1] || id[2] !== row[2]) return;
    const fields = chunk.text.split('\n');
    const marks = fields.filter(line => line.startsWith('- 标记原文：'));
    if (marks.length !== 1 || !fields.includes('- 证据：' + chunk.sourceId + '。' + chunk.locator)) return;
    const mark = marks[0].slice('- 标记原文：'.length);
    const [, , slot, name] = row;
    const afterName = mark === name + '（' + slot + '）' || mark === name + '(' + slot + ')';
    // Also accept the literal leading key of a reviewed legend list. Do
    // not strip the separator, since A and AA can coexist on one page.
    if (!afterName && ![' ', ' 为', ' 为 ', ' 指', '—', '–'].some(sep => mark === slot + sep + name)) return;
    const printed = /；印刷页(?:第)?([1-9]\d{0,3}|[0-9]{1,3}[A-Z]?-\d{1,3})(?:页)?[；。]/.exec(chunk.locator);
    return { slot: row[2], printed: printed?.[1] ?? '', physical: location[1], name: row[3], text: row[1] };
  }
  const match = artwork.exec(chunk.text);
  if (!match) {
    // An alternate view carries its own reviewed summary and its own
    // citation. Do not inherit the page, chapter or wording of the first.
    const loc = /^PDF物理第([1-9]\d{0,3})页，印刷第(\d{1,3}[A-Z]?-\d{1,3})页$/.exec(chunk.locator ?? '');
    const row = /^- 手册要点：(图中 ([A-Z][A-Z0-9]?|[1-9]\d?) 指“([^\r\n｜]+?)”。见《[^\r\n｜]+》。)$/m.exec(chunk.text);
    if (!loc || !row || !chunk.text.split('\n').includes(
      '- 依据 ' + chunk.sourceId + '｜' + loc[0] + '｜' + row[2] + '—' + row[3])) return;
    return { slot: row[2], printed: loc[2], physical: loc[1], name: row[3], text: row[1] };
  }
  if (chunk.locator !== 'PDF物理第' + match[2] + '页，印刷第' + match[1] + '页') return;
  return { slot: match[3], printed: match[1], physical: match[2], name: match[5], text: match[4] };
}

function names(mark: Mark, chunk: KnowledgeChunk): string[] {
  // English manuals keep the original printed name at the end of a
  // bilingual caption. Never infer an alias from a configuration qualifier
  // in an older Chinese publication. Match a whole reviewed name only.
  if (!chunk.source?.endsWith('-英文图示标号与名称.md')) return [mark.name];
  const label = /^([^\r\n]*[\u4e00-\u9fff][^\r\n]*)（([\x20-\x7e]+)）$/.exec(mark.name);
  return label ? [mark.name, label[1], label[2]] : [mark.name];
}

function keys(mark: Mark, chunk: KnowledgeChunk) {
  const p = /^\d+$/.test(mark.printed) ? 'print:' + mark.printed : mark.printed.toLowerCase();
  const slot = 's:' + mark.slot.toLowerCase();
  const result = new Set([mark.physical + ':' + slot]);
  if (p) result.add(p + ':' + slot);
  for (const name of names(mark, chunk)) {
    const label = 'n:' + normalized(name);
    if (p) result.add(p + ':' + label);
    result.add(mark.physical + ':' + label);
    result.add(label);
  }
  return [...result];
}

export function figureLabelKeys(chunk: KnowledgeChunk): string[] {
  const mark = markOf(chunk);
  return mark ? keys(mark, chunk) : [];
}

// The export must use this edition's locator and label. An alternate
// citation has no primary table row from which to derive these fields.
export function figureLabelFields(chunk: KnowledgeChunk) {
  const mark = markOf(chunk);
  if (!mark) return;
  return {
    groups: [mark.printed ? ['图例印页' + mark.printed, '图例物页' + mark.physical] : ['图例物页' + mark.physical],
      ['图例标号' + mark.slot]],
    names: names(mark, chunk),
  };
}

const page = /^(?:(?:(?:印刷|印刷页|纸质)?第?(\d{1,3}[a-z]?-\d{1,3})页|(?:pdf物理|pdf|物理)第?([1-9]\d{0,3})页|(?:印刷页?|纸质)第?([1-9]\d{0,3})页)的?)?图(?:中|里|上|示|注)(?:中|里|上)?的?(.+)$/;
const forward = /^(?:字母|标记|代号|标号|编号|序号|数字)?([a-z][a-z0-9]?|[1-9]\d?)(?:号|这个标号)?(?:指的|表示的|代表的|对应的|标的)?(?:是啥|是哪个|是什么|啥意思|什么意思|代表什么|指什么|表示什么|对应什么|指哪|怎么叫|叫什么)(?:东西|部件|件|零件|元件|位置|开关|名称|意思|含义)?[呢啊嘛]?$/;
const backward = /^(?:“(.{1,100})”|「([^」]{1,100})」|"([^"]{1,100})"|([^“”「」"]{2,100}?))(?:对应的?是?|标的是?|是|标注为|标成|用)?(?:在哪一?页|在哪页|见哪一?页|是?第几页|哪个(?:标号|字母|编号|代号|数字)|几号|标号是多少)(?:呢|啊)?$/;

/** Only a standalone legend question is eligible. Strip identity on the
 * prefix only: a label like B1 or 15A-2 can otherwise look like a model. */
export function figureLabelQuery(question: string, model?: string): string | undefined {
  if (!/图[中里上示注]/.test(question) || question.length > 520) return;
  const raw = question.normalize('NFKC').replace(/[‐‑–—]/g, '-').trim();
  const start = raw.search(/(?:(?:印刷页?|纸质|PDF\s*(?:物理)?|物理)?\s*第?\s*\d{1,4}(?:[A-Z]?-\d{1,3})?\s*页\s*的?\s*)?图[中里上示注]/i);
  if (start < 0) return;
  // Calendar editions and letter-prefixed serials are identity fields.
  // Eligibility is checked on the original request, including these values.
  const before = raw.slice(0, start)
    .replace(/((?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:：=#]?\s*)(?:[A-Z]{1,2}\d{6}|[A-Z][A-Z0-9]{9}\d{7})(?![A-Z0-9._-])/gi, ' ')
    .replace(/(\bOM[A-Z]{1,6}\d{4,9}[A-Z]{0,3}\s+)\d{2}[A-Z]{3}\d{4}(?![a-z0-9])/gi, '$1');
  let prefix = normalized(queryWithoutIdentity(before))
    .replace(/请问|请帮我查一下|请查|查一下|我这台|这台|我的|拖拉机|随车|操作手册|说明书|手册|简体中文出口版|中文出口版|简体中文|英文|日本出口版|墨西哥及出口版|澳大利亚版|阿根廷版|南美洲版|欧洲版|北美版|出口版|版次|机型|里的|的|[,。:、]/g, '');
  if (model && prefix === normalized(model)) prefix = '';
  if (prefix) return;
  const match = page.exec(normalized(raw.slice(start)).replace(/[?。!]+$/, ''));
  if (!match) return;
  const loc = match[3] ? 'print:' + match[3] : match[1] || match[2];
  const direct = forward.exec(match[4]);
  if (direct && loc) return loc + ':s:' + direct[1];
  const reverse = backward.exec(match[4]);
  if (reverse) return (loc ? loc + ':' : '') + 'n:' + (reverse[1] || reverse[2] || reverse[3] || reverse[4]);
}

export function figureLabelReference(question: string, chunk: KnowledgeChunk, model?: string) {
  if (!isFigureLabel(chunk) || chunk.applicability !== 'matched' || chunk.retrieval?.referenceOnly ||
      chunk.retrieval?.recall === 'vector') return;
  const mark = markOf(chunk);
  const item = figureLabelQuery(question, model);
  if (!mark || !item || !keys(mark, chunk).includes(item)) return;
  return { chunk, text: mark.text, score: 100, boundary: false, subjectMatch: true, scopedFilter: false };
}
