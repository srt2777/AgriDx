// Steering stops and front fenders. One row depends on the complete tyre
// marking (including suffix), SRI, two axle selectors, fender and tread.
// Preserve the printed inch column. It can disambiguate two equal cm labels.
export const fenderBook = /^OMAL(?:225(?:902|926|932|960|966|969)|226(?:005|029|045|049|089|282)|23287[03])$/i;
// A recommendation mark is a lookup, never an approval to install.
export const loaderQuestion = /(?:前装载机(?:作业)?(?:能不能|可不可以|可以|能)用这(?:个|一)?(?:前)?轮距|这(?:个|一)?(?:前)?轮距(?:能不能|可不可以|可以|能)用(?:于)?前装载机(?:作业)?)(?:吗|么|呢)?|(?:这(?:个|一)?(?:前)?轮距|这一行|本行|这行|表中|原表)?(?:是|算|是否为|是不是|有没有|有|标了|在|属于|有没有标为|有没)?前装载机(?:的)?(?:推荐(?:的)?轮距(?:标记)?|轮距标记|(?:作业)?(?:轮距)?范围(?:内)?|单星标记)(?:是什么|是啥|是多少|吗|么|没有|没|呢)?/;
const asksColumn = /转向(?:限位|止动)|位置|板宽|板长|板型|代码|[挡档]泥[板瓦]的?尺寸/;

// Column I can be looked up in either direction. A reverse key is
// published only if the complete printed set has the same conditions.
export const firstSlot = /位置\s*(?:i(?![a-z0-9])|一|1(?!\d))|第\s*(?:一|1)\s*(?:个)?位置/i;
export const slotCode = /(?<![a-z0-9./+-])([a-e]-[12]-(?:out|in))(?![a-z0-9./+-])/i;

export const fenderHint = /前装载机(?:作业)?(?:能不能|可不可以|可以|能)用这|轮距(?:能不能|可不可以|可以|能)用(?:于)?前装载机|前装载机的?(?:推荐|轮距标记|作业范围|单星标记)|(?:档|挡)泥[板瓦]|转向(?:限位|止动)(?:螺钉|螺丝|螺栓|块)?/;
export const fenderModel = /^6\d{3}[mr]c?$/i;

// An ordinal is a column, never a substitute for a row selector.
// "IN" in a printed inch reading must not be taken as a direction.
const otherSlot = /位置\s*(vi|iv|iii|ii|v|[二三四五六2-6])(?![a-z0-9])|第\s*([二三四五六2-6])\s*个?位置/i;
const dimensions = /板宽(?:与|及|和)板长|板长(?:与|及|和)板宽|板型长宽|板的长宽/;
const fieldCode = /(?<![a-z0-9./+-])([a-d][3-6]-[b-e][1-3]|in|out|ctr|tire|up|down)(?![a-z0-9./+-])/i;
const byCode = /对应(?:的)?(?:哪些|哪几档|哪几个|多少)?(?:前)?轮距|反查(?:前)?轮距/;

export function selectedFenderField(q: string) {
  const match = otherSlot.exec(q);
  const pair = dimensions.test(q);
  if (!match && !pair) return;
  const token = (match?.[1] ?? match?.[2] ?? '').toLowerCase();
  const ordinal = ['ii', 'iii', 'iv', 'v', 'vi'].indexOf(token);
  const index = ordinal >= 0 ? ordinal : token && '二三四五六'.includes(token)
    ? '二三四五六'.indexOf(token) : Number(token) - 2;
  const suffix = pair ? 'qd' : 'q' + (index + 2);
  let text = q.replace(pair ? dimensions : otherSlot, ' ');
  if (asksColumn.test(text.replace(/代码/g, '')) || /前装载机|调整/.test(text)) return;
  const code = !pair && byCode.test(text) ? fieldCode.exec(text)?.[1] : undefined;
  if (code) text = text.replace(fieldCode, ' ').replace(/哪些|哪几档|哪几个|反查/g, '');
  return { text, suffix, code, reverse: code ? '挡泥' + '二三四五六'[index] + '位' + code : undefined };
}

export function fenderFields(text: string, model?: string) {
  let q = text.normalize('NFKC').toLowerCase();
  if (q.length > 1100 || !fenderHint.test(q)) return;
  if (loaderQuestion.test(q)) {
    if (asksColumn.test(q)) return;
    q = q.replace(loaderQuestion, ' ');
  }
  // A loader recommendation (star) and a stop length are different columns.
  // Only accept an explicit installation state with a single stop question.
  let mounting: string | undefined;
  if (/前装载机/.test(q)) {
    if (!/转向(?:限位|止动)/.test(q) || /位置|板宽|板长|板型|代码|[挡档]泥[板瓦]的?尺寸/.test(q)) return;
    const state = /(未安装|未装|没装|没安装|没有|没带|未配|不带|无|已安装|带有|配有|装有|安装了|装了|已装|有|带)前装载机(?:时|的情况下)?/g;
    const states = new Set(Array.from(q.matchAll(state), m => /^(?:未|没|不|无)/.test(m[1]) ? 's0' : 's1'));
    if (states.size !== 1) return;
    mounting = states.values().next().value;
    q = q.replace(state, ' ');
  }
  const field = selectedFenderField(q);
  if (field) q = field.text;
  let code: string | undefined = field?.code;
  if (firstSlot.test(q)) {
    q = q.replace(firstSlot, ' ');
    if (/转向(?:限位|止动)|位置|板宽|板长|板型|尺寸/.test(q)) return;
    code = slotCode.exec(q)?.[1];
    if (code) q = q.replace(slotCode, ' ').replace(/哪些|哪几档|哪几个|查到|反查/g, '');
  }
  let conflict = false;
  function take(re: RegExp, read: (m: RegExpExecArray) => string = m => m[1]) {
    const found = new Set(Array.from(q.matchAll(re), read));
    if (found.size > 1) conflict = true;
    q = q.replace(re, ' ');
    return found.values().next().value;
  }
  const named = take(/\b(6\d{3}[mr]c?)\b/g);
  if (named && model && named !== model.toLowerCase()) return;
  const book = take(/\b(omal\d{6})(?![a-z0-9.-])/g, m => m[1].toUpperCase());
  const tyre = take(/(?<![a-z0-9./+-])((?:vf\s*)?\d{2,3}(?:\.\d+)?(?:\/\d{2})?(?:r|-)\d{2}(?:\s*-r[124])?)(?![a-z0-9./+-])/g,
    m => m[1].replace(/\s/g, ''));
  const sri = take(/(?<![a-z0-9])sri\s*[:=]?\s*(\d{3})(?![a-z0-9./+-])/g);
  const width = take(/(?<![a-z0-9./+-])(\d{3})\s*(?:厘米|公分|cm\b)/g);
  const inch = take(/(?<![a-z0-9./+-])(\d{2}(?:\.\d)?)\s*(?:英寸|in\b\.?)/g);
  const axle = take(/(?:两|二|2)(?:段|节|件|片)式?前(?:桥|轴)|(?:三|3)(?:段|节|件|片)式?前(?:桥|轴)(?:\s*[,、(]?\s*(?:版本|型式|第|v)\s*[2二](?!\d)\s*(?:型|版)?\s*\)?)?/g,
    m => /^[三3]/.test(m[0]) ? /[2二]/.test(m[0]) ? '3' : 'unconfirmed' : '2');
  const issue = take(/(?<![\w./+-])(?:issue\s*)?([a-z]\d{1,2})(?![\w./+-])/g, m => m[1].toUpperCase());
  const category = take(/(?<![a-z0-9./+-])(73[035]|75[05])(?![a-z0-9./+-])/g);
  const style = take(/(固定|随动|转动|摆动)式?/g, m => m[1] === '固定' ? 'f' : 'p');
  const market = take(/欧洲(?:\/出口)?版|欧版|北美(?:\/出口)?版/g, m => m[0].startsWith('北美') ? 'NA' : 'EU');
  // Whitelist lookup language only. Do not discard unknown measurements,
  // conditions, added diagnoses, negative statements or adjustment requests.
  const rest = q.replace(/\b(?:john\s*deere|jd)\b|约翰迪尔|迪尔|拖拉机|我的车|我的|我这台|这台|我想|想|麻烦|帮我|请问|请|英文版?|随车|操作|使用|手册|说明书|版次|印次|封面|书号|前桥|桥型|类别|前轮距|轮距|前胎|前轮胎|前轮|胎号|规格|前?[挡档]泥[板瓦]|转向(?:限位|止动)(?:螺钉|螺丝|螺栓|块)?|安装位置|位置|板长|板宽|板型|对应|和|跟|还有|有多长|多长|多少|哪个|什么|几号|尺寸|查一下|查下|查|看一下|原表|表列|表|读数|列|数值|长度|代码|写的|写着|写|是|为|的|上|里|这|块|呢|啊|[()\s,.。?、:]/g, '');
  if (rest || conflict || (code && (width || inch || !/轮距/.test(q)))) return;
  return { named, book, issue, market, tyre, sri, width, inch, axle, category, style, code, field, mounting };
}

export function fenderSubjects(text: string, model?: string) {
  const fields = fenderFields(text, model);
  const keys = new Set<string>();
  if (!fields) return keys;
  const { book, tyre, sri, width, inch, axle, category, style } = fields;
  if (!book || !fenderBook.test(book) || !fields.issue || !tyre || !sri || (!width && !fields.code) ||
      !axle || axle === 'unconfirmed' || !category || !style) return keys;
  const group = category.startsWith('73') ? '73' : category;
  keys.add('挡泥表型' + axle + style + group + (fields.field?.suffix ?? fields.mounting ?? ''));
  keys.add('挡泥胎号' + tyre + 's' + sri);
  keys.add(fields.field?.reverse ?? (fields.code ? '挡泥一位' + fields.code : '挡泥轮距' + width + (inch ? 'x' + inch : '')));
  return keys;
}

export function fenderIndexKeys(groups?: readonly (readonly string[])[]) {
  if (groups?.length !== 3 || groups[0].length !== 1 || groups[1].length !== 1 ||
      !groups[0][0].startsWith('挡泥表型') || !groups[1][0].startsWith('挡泥胎号') ||
      !groups[2].length || groups[2].length > (/q[2-6d]$/.test(groups[0][0]) ? 49 : 21) ||
      !groups[2].every(t => /^挡泥(?:轮距\d{3,4}(?:x\d{2}(?:\.\d)?)?|一位[a-e]-[12]-(?:out|in)|五位[0-9]{1,3}|[二三四五六]位(?:[a-d][3-6]-[b-e][1-3]|in|out|ctr|tire|up|down))$/i.test(t))) return;
  return groups[2].map(t => [groups[0][0], groups[1][0], t].join('＋'));
}

// Keep the fender type as a selector. "固定式挡泥板，转向限位多长"
// requests just the stop, not the position. A position query may also
// request both columns on the same manual row.
export function fenderColumn(text: string) {
  if (loaderQuestion.test(text.normalize('NFKC'))) return 'loader';
  if (firstSlot.test(text.normalize('NFKC'))) return 'first';
  if (otherSlot.test(text.normalize('NFKC')) || dimensions.test(text)) return 'detail';
  const stop = /转向(?:限位|止动)/.test(text);
  const position = /位置|板宽|板长|板型|代码|[挡档]泥[板瓦]的?尺寸/.test(text);
  return stop ? position ? 'both' : 'stop' : 'position';
}

// Reassemble only the two readings of the same printed row. Neither
// article is mutated. Shared scope, safety notes and key appear once.
export function pairedFenderText(stop: string, plate: string) {
  const value = /^- 图表查值：([^｜\r\n]+｜)([^\r\n]+)$/m;
  const first = value.exec(stop);
  const second = value.exec(plate);
  if (!first || !second || first[1] !== second[1]) return;
  const start = /^(?:无前装载机时，)?转向限位螺钉图示长度[^。]+。(?:该轮距超出[^。]+。)?/.exec(first[2]);
  const position = /^(?:固定式|随动式)挡泥板位置 I 至 V 依次为 [^。]+。(?:板宽 [^。]+。)?/.exec(second[2]);
  if (!start || !position) return;
  const tail = first[2].slice(start[0].length);
  if (!tail || !second[2].endsWith(tail)) return;
  return stop.replace(first[0], '- 图表查值：' + first[1] + start[0] + position[0] + tail);
}
