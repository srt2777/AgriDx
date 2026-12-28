const dottedCode = '\\d{1,7}\\.\\d{1,2}';
const printedSpnFmi = /^SPN (\d{1,7}) FMI (\d{1,2})$/;
export const integerDisplayCode = /^\d{4,5}$/;
const controller = '[A-Z][A-Z0-9]{1,7}';
const vehicleReferenceCode = '(?:P[A-F0-9]{4}|U[0-3][A-F0-9]{3})';
const displayCode = 'ERROR[-‐‑–]\\s*(?:[0-9]{1,3}|ENG|ECU|ACU|NET)';
const threeFieldCode = '\\d[ \\t]*[/／][ \\t]*\\d{3}[ \\t]*[/／][ \\t]*\\d{2}';
const namedCode = `(?:${vehicleReferenceCode}|${displayCode})`;
const partialThreeFieldCode = '(?:\\d[ \\t]*[/／][ \\t]*\\d{1,3}[ \\t]*[/／][ \\t]*\\d{1,2}|\\d{3}[ \\t]*[/／][ \\t]*\\d{2}|\\d[ \\t]*[/／][ \\t]*\\d{3})';
const compactDotted = /(?<![a-z0-9_.-])(HV1(?=\d{6}\.\d{2}(?![a-z0-9_.-]))|[a-z]{2,8})(\d{1,7}\.\d{1,2})(?![a-z0-9_.-])/gi;
let knownCompactDotted = new Set<string>();

export function asksForPrintedFaultCodeComparison(question: string): boolean {
  return /原印|原表|印刷/.test(question) && /两行|两处|写法|哪一行|行有何不同|区别/.test(question);
}

export function configureCompactControllerCodes(codes: string[], modelNames: ReadonlySet<string>) {
  knownCompactDotted = new Set(codes.filter(code => /^(?:HV1|[A-Z]{2,8}) \d+\.\d+$/.test(code) &&
    !modelNames.has(code.toLowerCase().replace(' ', ''))).map(faultCodeKey));
}

// Several displays print ICU523971.14 without a space. Unknown model-like
// strings stay intact; only a code actually present in the archive is split.
export function readCompactControllerCodes(text: string, mask = false): string {
  return text.replace(compactDotted, (value, controller: string, number: string) => {
    const code = controller.toUpperCase() + ' ' + number;
    if (!knownCompactDotted.has(faultCodeKey(code))) return value;
    return mask ? ' '.repeat(value.length) : code;
  });
}
const fullCode = new RegExp(`^(?:(${controller})[ \\t]+(${dottedCode})|(${namedCode}))$`, 'i');
export const displayFaultCodePattern = new RegExp(`(?<![a-z0-9_.-])${displayCode}(?![a-z0-9_.-])`, 'gi');
export const threeFieldFaultCodePattern = new RegExp(`(?<![a-z0-9_./／-])${threeFieldCode}(?![a-z0-9_./／-])`, 'gi');
const incompleteFaultCodePattern = new RegExp(`^${partialThreeFieldCode}(?![a-z0-9_.-]|[ \\t]*[/／])`, 'i');

/** Only an explicit documentary field assigns a code to the card. */
export function documentedFaultCodes(body: string): string[] {
  if (!body.includes('故障码')) return [];
  const codes = new Set<string>();
  for (const field of body.matchAll(/^[-*]\s+(?:故障码|诊断故障码)[：:]([^\r\n]+)$/gm)) {
    for (const value of field[1].split(/[、，,；;]/)) {
      const code = value.trim().replace(/。$/, '');
      if (isThreeFieldFaultCode(code) || integerDisplayCode.test(code)) {
        codes.add(faultCodeKey(code));
        continue;
      }
      const match = fullCode.exec(code);
      if (match) codes.add(match[3] ? faultCodeKey(match[3]) : `${match[1].toUpperCase()} ${match[2]}`);
    }
  }
  return [...codes];
}

/** A handbook may print just SPN and FMI, without a controller or an alternate P code. */
export function documentedSpnFmiRows(body: string) {
  const rows: { code: string; meaning: string }[] = [];
  if (!body.includes('- 报码释义：SPN')) return rows;
  const seen = new Set<string>();
  for (const line of body.split('\n').filter(line => line.startsWith('- 报码释义：'))) {
    const [code, meaning, extra] = line.slice('- 报码释义：'.length).split('｜');
    const key = faultCodeKey(code);
    if (!printedSpnFmi.test(code) || !meaning?.trim() || extra !== undefined || seen.has(key)) {
      throw new Error('SPN/FMI 原表每行须有唯一的完整报码和释义：' + line);
    }
    seen.add(key);
    rows.push({ code, meaning: meaning.trim() });
  }
  return rows;
}

/** A printed interval describes one fact shared by all codes in that interval. */
export function documentedFaultCodeRange(body: string) {
  const range = /^- 手册要点：原印 ([A-Z][A-Z0-9]{1,7}) (\d{1,7})\.(\d{1,2}) 至 \1 (\d{1,7})\.\3 的条目含义是[^\r\n]+$/m.exec(body);
  if (!range) return;
  const [, controller, start, fmi, end] = range;
  const first = Number(start), last = Number(end);
  if (last > first) return { controller, first, last, fmi };
}

export interface FaultCodeQuery {
  number: string;
  controller?: string;
  explicit: boolean;
  incomplete?: true;
  spnFmi?: true;
}

export interface FaultCodeClarification {
  text: string;
  question: string;
}

/** A single printed cell must have distinct numbers with one controller. */
export function isControllerCell(codes: unknown): codes is string[] {
  return Array.isArray(codes) && codes.length >= 1 && codes.length <= 28 &&
    codes.every(code => typeof code === 'string' && /^[A-Z][A-Z0-9]{1,7} \d{1,7}\.\d{1,2}$/.test(code)) &&
    new Set(codes.map(code => code.split(' ')[0])).size === 1 && new Set(codes.map(faultCodeKey)).size === codes.length;
}

/** A P code may accompany a dotted code. Never infer a numeric range. */
export function matchesSingleFaultRow(codes: readonly string[], request: FaultCodeQuery): boolean {
  if (request.incomplete) return false;
  const number = faultCodeKey(request.number);
  if (codes.length === 1 && printedSpnFmi.test(codes[0])) {
    return request.spnFmi === true && !request.controller && faultCodeKey(codes[0]) === number;
  }
  const qualified = codes.find(code => {
    if (!code.includes('.')) return false;
    const [controller, value] = code.split(' ');
    return value && (!request.controller || controller === request.controller) &&
      (!request.number.includes('.') || faultCodeKey(value) === number);
  })?.split(' ');
  if (!qualified || request.controller && qualified[0] !== request.controller) return false;
  if (request.number.includes('.')) return Boolean(request.controller || request.spnFmi) && faultCodeKey(qualified[1]) === number;
  return codes.some(code => faultCodeKey(code) === number);
}

const exactThreeFieldPattern = new RegExp(`^${threeFieldCode}$`);
function isThreeFieldFaultCode(text: string) {
  return exactThreeFieldPattern.test(text);
}

/** Normalize lookup punctuation while keeping zero padding in three-field display codes. */
export function faultCodeKey(code: string) {
  const pair = printedSpnFmi.exec(code);
  if (pair) return Number(pair[1]) + '.' + Number(pair[2]);
  if (code.includes('/') || code.includes('／')) return code.replace(/[ \t]/g, '').replaceAll('／', '/');
  return code.includes('.') ? code.replace(/\d+/g, digits => String(Number(digits))) :
    code.toUpperCase().replace(/^ERROR[-‐‑–]\s*/, 'ERROR-');
}

/** Documentary restrictions are evaluated on the original question, including explicit manual editions. */
export function controllerTableMatches(query: string, version: string, body: string, code?: string): boolean {
  const text = query.toUpperCase();
  const book = version.toUpperCase();
  const publications = text.match(/\bOM[A-Z]+\d+\b/g) ?? [];
  if (publications.some(id => !book.includes(id))) return false;
  for (const hit of text.matchAll(/(?:版次|版本)\s*[：:]?\s*([A-Z]\d{1,2})(?![A-Z0-9])|\b([A-Z]\d{1,2})\s*版/g)) {
    if (!book.includes(hit[1] || hit[2])) return false;
  }
  for (const hit of text.matchAll(/\bOM[A-Z]+\d+\s*(?:[,，(（-]\s*)?(?:(?:ISSUE|EDITION|版次|版本)\s*[:：]?\s*)?([A-Z]\d{1,2})(?![A-Z0-9])|\b(?:ISSUE|EDITION)\s+([A-Z]\d{1,2})\b/g)) {
    if (!book.includes(hit[1] || hit[2])) return false;
  }
  const values = (label: string) => body.split('\n').find(line => line.startsWith('- ' + label + '：'))?.split('：')[1]?.split('、') ?? [];
  const absent = /(?:未(?:安装|配备|选装|装|配)?|没(?:有)?(?:安装|配备|选装|装|配)?|不(?:带|配备|具备)|无)\s*$/;
  const mentioned = (name: string, negative: boolean) => {
    const term = name.trim().toUpperCase();
    if (!term) return false;
    let at = text.indexOf(term);
    while (at >= 0) {
      if (absent.test(text.slice(0, at)) === negative) return true;
      at = text.indexOf(term, at + term.length);
    }
    return false;
  };
  if (body.includes('- 报码所需配置：') && code) {
    const equipment = body.split('\n').filter(line => line.startsWith('- 报码所需配置：')).map(line => line.slice('- 报码所需配置：'.length).split('｜'))
      .find(([codes]) => codes.split('、').some(printed => faultCodeKey(printed) === faultCodeKey(code)))?.[1];
    if (equipment) {
      const normalized = text.normalize('NFKC').replace(/\s+/g, '');
      const descriptions: Record<string, string[]> = {
        'AutoPowr 无级变速箱': ['AUTOPOWR', '无级变速箱', 'IVT'],
        'PowerShift 变速箱': ['POWERSHIFT', '全动力换挡变速箱'],
        'ActiveSeat 主动座椅': ['ACTIVESEAT', '主动座椅'],
        'AutoTrac 自动转向': ['AUTOTRAC', '自动转向系统'],
        'GreenStar 显示器': ['GREENSTAR'], '悬浮前桥': ['悬浮前桥', '前桥悬架', '悬架前桥'],
        '空调系统': ['空调'], '气制动系统': ['气制动', '气刹'], '选择控制阀系统': ['选择控制阀', 'SCV'],
      };
      for (const name of equipment.split('、')) {
        const choices = descriptions[name] ?? [name.normalize('NFKC').toUpperCase().replace(/\s+/g, '')];
        if (!choices.some(alias => normalized.includes(alias))) return false;
        if (choices.some(alias => {
          const pos = normalized.indexOf(alias);
          return pos >= 0 && /(?:无|非|没有|未|未装|没装|未配|没配|未安装|没安装|未配备|不带|不是|并非|WITHOUT|NO)$/.test(normalized.slice(0, pos));
        })) return false;
      }
    }
  }
  return !values('互斥配置').some(term => mentioned(term, false)) &&
    !values('所需配置').some(term => mentioned(term, true));
}

export function requestedFaultCodes(query: string, reported: readonly string[]): FaultCodeQuery[] {
  const normalizeReport = (value: string) => readCompactControllerCodes(value)
    // The 9x30T handbook prints the hydraulic controller label with a spaced letter I.
    .replace(/(?<![a-z0-9_.-])HV[ \t]+I[ \t]+(?=\d{1,7}\.\d{1,2}(?![a-z0-9_.-]))/gi, 'HV1 ')
    .replace(/\b([A-Z][A-Z0-9]{1,7})\s*(?:报(?:出|了)?|显示)\s*[:：]?\s*(?=\d{1,7}\.\d{1,2})/gi, '$1 ');
  query = normalizeReport(query);
  const requests = new Map<string, FaultCodeQuery>();
  const label = /(?:故障代码|错误代码|故障码|报码|报警码|错误码|\b(?:dtc|fault code|error code)\b)\s*[：:=]?\s*/gi;
  const codePattern = new RegExp(`(?<![a-z0-9_.-])(?:(?:(${controller})[ \\t]+)?(${dottedCode})|(${namedCode}))(?![a-z0-9_.-])`, 'gi');
  const controllerName = (word?: string) => word &&
    !/^(?:SPN|FMI|DTC|CODE|FAULT|ERROR|REPORTS?|SHOWS?|READS?|IS|AND|OR|JP|KUBOTA)$/i.test(word) ? word.toUpperCase() : undefined;
  const declarations = new Set<string>();
  for (const value of reported) {
    const name = controllerName(value.trim());
    if (name && /^[A-Z]{2,7}\d?$/.test(name)) declarations.add(name);
  }
  for (const text of [query, ...reported]) {
    for (const match of text.matchAll(/(?:控制器|控制单元|前缀|\bcontroller)\s*(?:名称|型号)?\s*(?:显示|是|为|is)?\s*[:：=]?\s*([A-Z]{2,7}\d?)(?![A-Z\d])|(?<![a-z0-9_.-])([A-Z]{2,7}\d?)\s*(?:控制器|控制单元)/gi)) {
      const name = controllerName(match[1] ?? match[2]);
      if (name) declarations.add(name);
    }
  }
  // A subsystem name on its own does not identify the abbreviation used by another manual.
  if (!declarations.size) {
    for (const text of [query, ...reported]) {
      for (const match of text.matchAll(/(?:发动机|变速箱|车身|液压|制动|后处理|仪表)(?:电子)?控制(?:器|单元)(?!\s*[A-Z]{2,7}\b)/gi)) declarations.add(match[0]);
    }
  }
  function readPrintedFields(text: string) {
    let found = false;
    const owner = (position: number) => {
      const before = /(?<![a-z0-9_.-])([A-Z]{2,7}\d?)\s*(?:(?:仪表|控制器|单元)?(?:的|报(?:码|出|了)?|显示)\s*)?[:：,，、]?\s*$/i.exec(text.slice(0, position));
      const prefix = controllerName(before?.[1]);
      const owners = new Set(declarations);
      if (prefix) owners.add(prefix);
      return owners.size > 1 ? 'CONFLICT' : [...owners][0];
    };
    const pair = /(?<![a-z0-9_.-])(?:SPN\s*[:：=#]?\s*(\d{1,7})(?![.\da-z_])[\s、,，/／;；:：-]*(?:和|与|及)?\s*FMI\s*[:：=#]?\s*(\d{1,2})|FMI\s*[:：=#]?\s*(\d{1,2})(?![.\da-z_])[\s、,，/／;；:：-]*(?:和|与|及)?\s*SPN\s*[:：=#]?\s*(\d{1,7}))(?![.\da-z_])/gi;
    for (const match of text.matchAll(pair)) {
      found = true;
      const controller = owner(match.index);
      const number = (match[1] ?? match[4]) + '.' + (match[2] ?? match[3]);
      const record = (value: string) => requests.set(`${controller ?? ''} ${faultCodeKey(value)}`, { number: value, controller, explicit: true, spnFmi: true });
      record(number);
      // Keep shorthand lists distinct, e.g. SPN 3071 FMI 01/02. They cannot select one row.
      const tail = /^(?:\s*(?:[/／、,，~～-]|或|和|与|至)\s*\d{1,7}(?![.\da-z_]|\s*(?:分钟|小时|秒|年|月|日|次|伏|转)))+/i.exec(text.slice(match.index + match[0].length));
      for (const digits of tail?.[0].match(/\d+/g) ?? []) record(match[1] ? match[1] + '.' + digits : digits + '.' + match[3]);
    }
    for (const match of text.replace(pair, value => ' '.repeat(value.length)).matchAll(/(?<![a-z0-9_.-])(SPN|FMI)\s*[:：=#]?\s*(\d{1,7})(?![.\da-z_])/gi)) {
      found = true;
      const field = match[1].toUpperCase() + ' ' + match[2];
      requests.set(field, {number:field, controller:owner(match.index), explicit:true, incomplete:true});
    }
    for (const match of text.matchAll(new RegExp(`(?<![a-z0-9_.-])${vehicleReferenceCode}(?![a-z0-9_.-])`, 'gi'))) {
      const controller = owner(match.index);
      if (!controller) continue;
      const number = faultCodeKey(match[0]);
      requests.set(controller + ' ' + number, { number, controller, explicit: true });
    }
    return found;
  }
  function read(text: string, explicit: boolean) {
    const standalone = text.trim().replace(/[?？。！!]+$/u, '');
    let found = false;
    for (const match of text.matchAll(codePattern)) {
      const prefix = match[1]?.toUpperCase();
      const wholeCode = explicit || match[0] === standalone;
      if (!prefix && !wholeCode && !match[3]) continue;
      // A grade in a fastener table can resemble a controller-qualified DTC.
      if (!wholeCode && prefix && /^(?:M\d{1,2}|CLASS)$/.test(prefix) &&
          /^(?:4\.8|8\.8|9\.8|10\.9|12\.9)$/.test(match[2] ?? '') &&
          /^[^。；;！？?!\n]{0,36}(?:级|螺栓|螺钉|螺母|紧固|扭矩|识别标记)/.test(text.slice(match.index + match[0].length))) continue;
      found = true;
      const number = match[3] ? faultCodeKey(match[3]) : match[2];
      const key = `${prefix ?? ''} ${faultCodeKey(number)}`;
      requests.set(key, { number, controller: prefix, explicit: wholeCode || requests.get(key)?.explicit === true });
    }
    return found;
  }
  function readIncomplete(text: string) {
    if (isThreeFieldFaultCode(text)) return;
    const number = faultCodeKey(text);
    if (!requests.has(` ${number}`)) requests.set(` ${number}`, { number, explicit: true, incomplete: true });
  }
  // Inspect labeled values and unlabelled qualified codes separately. A measurement
  // elsewhere in the same sentence must not inherit the fault-code label.
  const labeledCode = new RegExp(`^(?:(?:${controller}[ \\t]+)?${dottedCode}|${namedCode})(?![a-z0-9_.-])`, 'i');
  for (const match of query.matchAll(label)) {
    const suffix = query.slice(match.index + match[0].length);
    // Ordinary measurements and model numbers must not become display codes.
    const integers = /^(?:(?:ECM|EDC|EHR|ADIC|PTO)[ \t]+)?(\d{4,5}(?:[、，,][ \t]*\d{4,5})*)(?![a-z\d._/／-]|\s*(?:转|小时|分钟|毫米|伏|千帕|升|rpm|kPa|mm))/i.exec(suffix);
    for (const number of integers?.[1].split(/[、，,]\s*/) ?? []) requests.set(' ' + number, { number, explicit: true });
    const value = labeledCode.exec(suffix);
    if (value) read(value[0], true);
    const incomplete = incompleteFaultCodePattern.exec(suffix);
    if (incomplete) readIncomplete(incomplete[0]);
  }
  read(query.replace(label, ' '), false);
  readPrintedFields(query);
  const bare = query.trim().replace(/[?？。！!]+$/u, '');
  for (const match of query.matchAll(threeFieldFaultCodePattern)) {
    const [code] = match;
    const number = faultCodeKey(code);
    const labelBeforeCode = /(?:故障码|报码|报警码|错误码|\b(?:dtc|fault code|error code)\b|(?:仪表|屏幕)\s*(?:显示|跳出))\s*[：:=]?\s*$/i;
    requests.set(` ${number}`, { number, explicit: code === bare || labelBeforeCode.test(query.slice(0, match.index)) });
  }
  if (incompleteFaultCodePattern.exec(bare)?.[0] === bare) readIncomplete(bare);
  const unrecognizedReports: string[] = [];
  for (const value of reported) {
    const text = normalizeReport(value).replace(label, '').trim();
    const hasCode = read(text, false);
    const hasPrintedField = readPrintedFields(text);
    if (isThreeFieldFaultCode(text) || integerDisplayCode.test(text)) {
      const number = faultCodeKey(text);
      requests.set(` ${number}`, { number, explicit: true });
    } else if (incompleteFaultCodePattern.exec(text)?.[0] === text) readIncomplete(text);
    else if (fullCode.test(text) || new RegExp(`^${dottedCode}$`).test(text)) read(text, true);
    else if (text && !hasCode && !hasPrintedField) unrecognizedReports.push(text);
  }
  if ([...requests.values()].some(request => request.spnFmi)) {
    for (const number of unrecognizedReports) requests.set('reported ' + number, { number, explicit: true, incomplete: true });
  }
  // When both the query and the structured context carry the same code, use the
  // explicitly supplied controller instead of adding a second bare request.
  const qualifiedNumbers = new Set([...requests.values()].filter(request => request.controller).map(request => faultCodeKey(request.number)));
  return [...requests.values()].filter(request => request.controller || !qualifiedNumbers.has(faultCodeKey(request.number)));
}
