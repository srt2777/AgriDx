import { firstSlot, loaderQuestion, selectedFenderField, slotCode } from './fender-chart';

/**
 * Front fender charts preceding the consolidated cm charts. A row can
 * answer a position question and independently give a steering stop.
 * Use the edition and printed selectors, never convert or round tyre sizes.
 */
const positionsOnly = /^OM(?:AL(?:211531|2125(?:00|24|32)|213(?:158|190)|2162(?:52|76))|ETN(?:78776|78900))$/;
const withStops = /^OMAL(?:213(?:126|150|162|186)|217682|218252|21939[26]|2196(?:16|52)|2228(?:27|51))$/;

export const steeringBook = (n: string) => positionsOnly.test(n) || withStops.test(n);

const fifthSlot = /位置\s*(?:v(?![a-z0-9])|五|5(?!\d))|第\s*(?:五|5)\s*(?:个)?位置/i;
const fifthReading = /(?<![a-z0-9./+-])(\d{1,3})\s*(?:毫米|mm\b)/;

export function steeringFields(text: string, model?: string) {
  if (text.length > 1100) return;
  let s = text.normalize('NFKC').toLowerCase();
  const numeric = fifthSlot.test(s) && fifthReading.test(s);
  const field = numeric ? undefined : selectedFenderField(s);
  const target = firstSlot.test(s) ? 'i' : numeric ? 'v' : undefined;
  if (field) s = field.text;
  let reverse = field?.reverse;
  if (target) {
    const first = target === 'i';
    s = s.replace(first ? firstSlot : fifthSlot, ' ');
    if (/位置|转向(?:限位|止动)|前装载机|板宽|板长|板型|调整/.test(s)) return;
    const value = first ? slotCode : fifthReading;
    const reading = value.exec(s)?.[1];
    if (reading) {
      // A small mm value is column V only on an explicit reverse lookup.
      // A mistyped track width must never select the other column.
      if (!/对应(?:的)?(?:哪些|哪几档|哪几个|多少)?(?:前)?轮距|反查(?:前)?轮距/.test(s)) return;
      reverse = (first ? '挡泥一位' : '挡泥五位') + reading;
      s = s.replace(value, ' ').replace(/哪些|哪几档|哪几个|反查/g, '');
    }
  }
  let conflict = false;
  function take(re: RegExp, normalize = (m: RegExpExecArray) => m[1]) {
    const values = new Set(Array.from(s.matchAll(re), normalize));
    s = s.replace(re, ' ');
    if (values.size > 1) conflict = true;
    return values.values().next().value;
  }
  const book = take(/\b(omal\d{6}|ometn\d{5})(?![\w./+-])/g, m => m[1].toUpperCase());
  if (!book || !steeringBook(book)) return;
  const named = take(/\b(6\d{3}[mr]c?)\b/g);
  if (model && named && model.toLowerCase() !== named) return;
  const machine = (named || model || '').toUpperCase();
  const tyre = take(/(?<![\w./+-])((?:vf\s*)?\d{2,3}(?:\.\d+)?(?:\/\d{2})?(?:r|-)\d{2}(?:\s*[-/]r[124])?)(?![\w./+-])/g,
    m => m[1].replace(/\s/g, ''));
  const sri = take(/(?<![\w./+-])sri\s*[:=]?\s*(\d{3})(?![\w./+-])/g);
  const width = take(/(?<![\w./+-])(\d{3})\s*(?:厘米|公分|cm\b)|(?<![\w./+-])(\d{4})\s*(?:毫米|mm\b)/g, m => m[1] || m[2]);
  const inch = take(/(?<![\w./+-])(\d{2}(?:\.\d)?)\s*(?:英寸|in(?:ches)?\b\.?)/g);
  const axle = take(/(两|二|2|三|3)(?:段|节|件|片)式?前(?:桥|轴)/g, m => /[三3]/.test(m[1]) ? '3' : '2');
  const version = take(/(?:版本|型式|第|\bv)\s*([12一二])(?![\d一二])\s*(?:型|版)?/g, m => /[一1]/.test(m[1]) ? '1' : '2');
  const issue = take(/(?<![\w./+-])(?:issue\s*)?([a-z]\d{1,2})(?![\w./+-])/g, m => m[1].toUpperCase());
  const category = take(/(?<![\w./+-])(73[035]|74[05]|750|755(?:hd)?)(?![\w./+-])/g);
  const style = take(/(固定|随动|转动|摆动)式?/g, m => m[1] === '固定' ? 'f' : 'p');
  const market = take(/欧洲(?:\/出口)?版|欧版|北美(?:\/出口)?版/g, m => m[0].startsWith('北美') ? 'NA' : 'EU');
  const loader = loaderQuestion.test(s);
  if (loader) {
    if (/位置|转向(?:限位|止动)|板宽|板长|板型|代码|尺寸|径向|安装/.test(s)) return;
    s = s.replace(loaderQuestion, ' ');
  }
  const stop = /转向(?:限位|止动)/.test(s);
  const position = /位置|径向|安装|板宽|板长/.test(s);
  // Reject requests for two different outputs and problem reports.
  if (conflict || stop && position || !stop && !loader && !/[挡档]泥[板瓦]/.test(s)) return;
  const rest = s.replace(/\b(?:john\s*deere|jd)\b|约翰迪尔|迪尔|拖拉机|我的车|我的|我这台|这台|我想|想|麻烦|帮我|请问|请|英文版?|随车|操作|使用|手册|说明书|版次|印次|封面|书号|前桥|桥型|类别|前轮距|轮距|前胎|前轮胎|前轮|胎号|规格|前?[挡档]泥[板瓦]|转向(?:限位|止动)(?:螺钉|螺丝|螺栓|块)?|安装位置|位置|对应|和|跟|还有|有多长|多长|多少|哪个|什么|几号|尺寸|查一下|查下|查|看一下|原表|表列|表值|表|读数|列|数值|长度|代码|写的|写着|写|是|为|的|上|里|这|块|呢|啊|[()\s,.。?、:]/g, '');
  if (rest || (reverse && (width || inch))) return;
  const simple = positionsOnly.test(book);
  const versioned = axle === '3' || book === 'OMAL219616';
  const cm = version === '2' && /^OMAL2196(?:16|52)$/.test(book);
  const dual = version === '2';
  const needsSri = !simple && !(axle === '2' && category === '740');
  if (simple && (axle || version || category || style || stop) || !needsSri && sri ||
      axle && !versioned && version || !dual && inch && (simple || !!axle && (!versioned || !!version))) return;
  return { book, named, issue, market, axle, version, category, style, tyre, sri, width, inch,
    simple, versioned, cm, dual, needsSri, stop, machine, loader, target, reverse, field };
}

export function steeringKeys(f: NonNullable<ReturnType<typeof steeringFields>>) {
  const { book, issue, axle, version, category, style, tyre, sri, width, inch, machine } = f;
  if (!issue || !tyre || f.needsSri !== !!sri) return;
  if (!f.reverse && (!width || f.dual !== !!inch || width.length !== (f.cm ? 3 : 4))) return;
  let table: string;
  if (f.simple) table = 'ee';
  else {
    if (!category || !style || !axle || f.versioned && !version) return;
    if (axle === '2') {
      const c = /^73/.test(category) ? '73' : category;
      if (version === '2') {
        if (c !== '73' || book !== 'OMAL219616') return;
        table = 'a2' + style + c;
      } else {
        if (style !== 'p') return;
        table = (c === '740' ? 'g2g' : 'd2d') + c;
      }
    } else if (version === '1') {
      const code = machine === '6110R' ? '735' : machine === '6120R' ? '740' : machine === '6130R' ? '745' : undefined;
      if (code ? category !== code : category !== '750') return;
      const c = code ? '40' : /^6175[MR]$/.test(machine) ? '750l' : '750';
      table = 'b3' + (style === 'f' ? 'b' : 'd') + c;
    } else {
      if (category !== '750' && category !== '755') return;
      table = (f.cm ? 'a3' : 'f3') + style + category;
    }
  }
  // Six-column plates print millimetres at V. Five-column plates
  // print a direction instead. Do not cross between the layouts.
  const numericV = /^(?:ee|d2d|g2g)/.test(table);
  if (f.target === 'v' && !numericV || numericV && f.field?.suffix === 'q5' && f.reverse) return;
  const selected = numericV && f.field?.suffix === 'q5' ? 'v' : f.field?.suffix ?? f.target;
  return new Set(['挡泥表型x' + table + (f.stop ? 's' : f.loader ? 'l' : selected ?? 'p'),
    '挡泥胎号' + tyre + (sri ? 's' + sri : ''), f.reverse ?? ('挡泥轮距' + width + (inch ? 'x' + inch : ''))]);
}
