import { cabRimBook, cabRimModel } from './cab-rims';
// Later wheel tables identify the actual diagram and part in addition to
// the tyre. A position without its diagram is not an assembly description.
export const clusterBook = /^OMAL23287[03]$/;
export const clusterHint = /(?:OMAL(?:23287[03]|229(?:676|717|725|766)|234(?:641|699|828)|243(?:692|722|731|767|791|816|842|877))|\b(?:LI?16X|RF16X|L32X|WF8X|I8X)\d\b|\bAL\d{6}\b|\bM[WX]\d\d\b|图组|轮辋图号|轮辋组号)/i;
export type ClusterField = 'book' | 'issue' | 'frame' | 'axle' | 'standard' | 'tyre' | 'part' | 'diagram' | 'position';
export type ClusterFields = Partial<Record<ClusterField, string>> & { note?: 'wide' | 'kit' | 'ban' };

const notePattern = /(?:(?:双星的)?限位件要求|(?:单星|双星)(?:号|标记|脚注|注释)?(?:是什么意思|表示什么|指什么|说明什么)?|(?:整车总宽|车宽)限制|单胎(?:禁用条件|运行限制|禁用标记|禁令|是否禁用|能不能运行))/;

export function withoutClusterNote(text: string) {
  return text.replace(notePattern, ' ');
}

const fields = [
  'book', 'issue', 'frame', 'axle', 'standard', 'tyre', 'part', 'diagram', 'position',
] as const;
const axleLabel: Record<string, string> = {
  '3f2': '三段式前桥版本 2',
  rf203: '法兰后桥螺栓孔分布圆 203 mm',
  rf275: '法兰后桥螺栓孔分布圆 275 mm',
  rf335: '法兰后桥螺栓孔分布圆 335 mm',
};

export function nextClusterField(info: ClusterFields): ClusterField | undefined {
  return fields.find(key => !info[key] && (key !== 'standard' || info.axle === '3f2'));
}

function columnCount(diagram: string) {
  return /^(?:wf|i|li|rf|l)(8|16|32)x[1-9]$/.exec(diagram)?.[1];
}

// The syntax is deliberately closed. A second tyre, an unknown service
// suffix, an instruction, a negation or a measurement must survive as
// unconsumed text and cannot be passed on as a simple table lookup.
export function clusterFields(text: string): ClusterFields | undefined {
  let q = text.normalize('NFKC').toLowerCase();
  const result: ClusterFields = {};
  // A footnote is specific to this tyre, diagram, and column. Unknown
  // qualifiers, conflicting requests and adjustment instructions stay in q.
  const mark = notePattern.exec(q);
  if (mark) {
    result.note = mark[0].startsWith('单胎') ? 'ban' : /^(?:单星|车宽|整车)/.test(mark[0]) ? 'wide' : 'kit';
    q = q.replace(notePattern, ' ');
  }
  let ambiguous = false;
  const take = (pattern: RegExp, parse: (row: RegExpExecArray) => string) => {
    const values = new Set([...q.matchAll(pattern)].map(parse));
    if (values.size > 1) ambiguous = true;
    q = q.replace(pattern, ' ');
    return values.values().next().value;
  };
  const book = take(/\b(omal\d{6})(?=\s*(?:[a-z]\d{1,2}\b|[^a-z0-9]|$))/g, m => m[1].toUpperCase());
  if (book && !clusterBook.test(book) && !cabRimBook.test(book)) return;
  if (book) result.book = book;
  if (/驾驶室/.test(q) && (!book || !cabRimBook.test(book))) return;
  // L32 before a multiplication sign belongs to the diagram, not the cover issue.
  const diagram = take(/\b((?:wf8|i8|li16|rf16|l32)[x×]\d)\b/g, m => m[1].replace('×', 'x'));
  if (diagram) result.diagram = diagram;
  const issue = take(/(?:(?:issue|版本|版次|印次)\s*)?(?<!-)\b([a-uw-z]\d{1,2}|\d{2}(?:jun|jul|aug)20\d{2})\b/g, m => m[1].toUpperCase());
  if (issue) result.issue = issue;
  const axle = take(/(?:三|3)(?:段|节|件|片)式?前(?:桥|轴)\s*[,、(]?\s*(?:版本|型式|第|v)\s*(?:2|二)(?:版)?(?![\d.])|法兰(?:式)?后(?:桥|轴)\s*[(,、]?\s*(?:(?:螺栓)?(?:孔)?(?:分布圆|节圆|孔距圆)(?:直径)?|pcd)\s*(203|275|335)\s*(?:mm|毫米)(?![a-z0-9])/g,
    m => m[1] ? 'rf' + m[1] : '3f2');
  if (axle) result.axle = axle;
  const frame = take(/\b(m[cxmwr](?:\d{2})?)\b/g, m => m[1]);
  if (frame) result.frame = frame;
  if (/标准(?:轮辋|轮圈|钢圈)/.test(q)) result.standard = '标准轮辋';
  const tyre = take(/(?<![a-z0-9./-])(?:(?:vf\s*)?\d{2,3}(?:\.\d+)?(?:\/\d{2,3})?(?:r|-)\d{2}(?:\s*-(?:r[1-4]))?)(?![a-z0-9./-])/g,
    m => m[0].replace(/\s/g, ''));
  // Open-station publications do not define these later variants.
  if (book && clusterBook.test(book) && (tyre?.startsWith('vf') || axle === 'rf335' ||
      diagram?.startsWith('rf') || diagram?.startsWith('i8') || frame && !/^m[wx]\d{2}$/.test(frame))) return;
  if (tyre) result.tyre = tyre;
  const part = take(/\b(al\d{6})\b/g, m => m[1]);
  if (part) result.part = part;
  const position = take(/(?:安装)?位置\s*(?:编号|号|第)?\s*([1-9]|[12]\d|3[0-2])(?![\d.])|第\s*([1-9]|[12]\d|3[0-2])\s*(?:个|号)?位置/g,
    m => m[1] ?? m[2]);
  if (position) result.position = position;
  const count = take(/(?<![\d.])(8|16|32)\s*(?:个)?(?:位置|位)\s*(?:的)?\s*(?:标准)?\s*(?:轮辋|轮圈|钢圈)/g,
    m => m[1]);
  if (ambiguous || count && diagram && columnCount(diagram) !== count) return;
  if (position && diagram && Number(position) > Number(columnCount(diagram))) return;
  if (axle === '3f2' && /后(?:胎|轮|轴|桥)/.test(q) ||
      axle?.startsWith('rf') && /前(?:胎|轮|轴|桥)/.test(q)) return;
  const rest = q.replace(/(?:我的|我这台|我这辆|这台|这辆)\s*(?=(?:约翰迪尔|迪尔|john\s*deere|jd|6\d{3}mh?|6(?:mh?|r)\s*\d{2,3}|车|拖拉机))/g, ' ')
    .replace(/\b(?:john\s*deere|jd|6\d{3}mh?|6(?:mh?|r)\s*\d{2,3})\b/g, ' ')
    .replace(/约翰迪尔|迪尔|拖拉机|欧洲(?:\/出口)?版|欧版|北美版|英文版?|英语|随车|使用|操作|手册|说明书|带驾驶室|驾驶室版|原表|查表|想查一下|想查|查一下|帮我查|请查|请问|是多少|多大|多宽|怎么看|怎么查|查轮距|前轮距表?|后轮距表?|轮距表?|标准|前轮|后轮|前胎|后胎|轮胎|轮辋|轮圈|钢圈|轮盘|规格|标注|读数|数值|对应|多少|什么|是|为|的|在|表列|列|车架(?:代号)?|零件号|件号|图组|图号|组号|[()\s.,。?、:]/g, '');
  if (rest) return;
  return result;
}

export function clusterSubjects(text: string, model?: string): Set<string> {
  const empty = new Set<string>();
  const f = clusterFields(text);
  if (!f?.axle || !f.frame || !f.part || !f.tyre || !f.diagram || !f.position) return empty;
  const count = columnCount(f.diagram);
  if (!count || f.axle === '3f2' && !f.standard) return empty;
  let key = f.frame;
  if (f.book && cabRimBook.test(f.book)) {
    // The 6M 155 and 6MH 155 share MW27. Only the high-clearance
    // model can use the separate 6MH 155 diagram and position values.
    const identity = model || text.match(/\b(?:6(?:mh?|r)\s*\d{2,3}|6\d{3}mh?)\b/i)?.[0];
    const series = identity && cabRimModel(f.book, identity);
    if (identity && (!series || !series.frame.toLowerCase().startsWith(f.frame))) return empty;
    if (series && f.book.startsWith('OMAL229') && series.frame === 'MX' &&
        f.axle === 'rf203' && identity?.toUpperCase().replace(/\s+/g, '') === '6145M') return empty;
    key = series ? series.key : f.frame.slice(0, 2);
  }
  const selector = '轮辋表型' + f.axle + 'k' + count + key + f.part + f.diagram + (f.note ?? '');
  return new Set([selector, '轮辋胎号' + f.tyre, '轮辋栏' + f.position]);
}

export function clusterQuestion(f: ClusterFields) {
  if (nextClusterField(f) || !f.axle || !f.diagram || !f.frame || !f.part || !f.tyre) return;
  const wheel = f.axle === '3f2' ? '前' : '后';
  const standard = wheel === '前' ? '标准' : '';
  return '随车手册 ' + f.book + ' ' + f.issue + '，' + f.frame.toUpperCase() + ' 车架，' +
    axleLabel[f.axle] + '，' + columnCount(f.diagram) + ' 位' + standard + '轮辋，' +
    wheel + '胎 ' + f.tyre.toUpperCase() + '，零件号 ' + f.part.toUpperCase() + '，图组 ' +
    f.diagram.toUpperCase() + ' 位置 ' + f.position + '，' + wheel + '轮距' +
    (f.note === 'wide' ? '单星表示什么？' : f.note === 'kit' ? '双星表示什么？' :
      f.note === 'ban' ? '单胎运行限制是什么？' : '表列多少？');
}
