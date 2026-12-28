import { isWheelTable, wheelTableReference } from './wheel-table';
import { archiveModelKey, manualNumbersIn, queryWithoutIdentity, type ResolvedScope } from './scope';
import type { KnowledgeChunk } from './types';

// A tyre's load index is not a whole-axle reading. Keep these two tables
// separate, including in the compact, secondary-edition view.
// Some historical tables identify a column by load index alone.
// Other books have an explicit speed grade. Never guess a missing grade,
// copy one from a nearby column, or infer a serial range from the model.
const chineseIndex = ['OMAL213153', 'OMAL213189', 'OMETN78802', 'OMRE321411'];
const chineseGraded = [
  'OMRE299306', 'OMRE558745', 'OMRE583535', 'OMRE589198', 'OMRE589322', 'OMRE591484',
  'OMRE592054', 'OMRE592208', 'OMRE593243', 'OMRE594847',
];
const chineseBooks = new Set([...chineseIndex, ...chineseGraded]);
const chinaMarket = new Set(['OMRE593243', 'OMRE594847']);

// Chinese-language export editions are not China-market manuals. Also
// reject an explicitly different language even when the book number fits.
export function axleMarketConflict(code: string | undefined, scope: ResolvedScope) {
  if (!code || !chineseBooks.has(code)) return scope.nonEnglishManual;
  return chinaMarket.has(code) ? scope.incompatibleChinaEdition : scope.incompatibleDtcExport;
}

const indexColumns = new Set([
  ...chineseIndex,
  'OMAL211531', 'OMAL212500', 'OMAL212524', 'OMAL212532', 'OMAL213126', 'OMAL213150',
  'OMAL213158', 'OMAL213162', 'OMAL213186', 'OMAL213190', 'OMAL216252', 'OMAL216276',
  'OMAL217682', 'OMAL218252', 'OMAL219392', 'OMAL219396', 'OMAL222827', 'OMAL222851',
  'OMETN78776', 'OMETN78900', 'OMRE317037', 'OMRE317087', 'OMRE346473', 'OMRE346524',
  'OMRE346563', 'OMRE558762', 'OMRE560402', 'OMRE564172',
]);
const gradedColumns = new Set([
  ...chineseGraded,
  'OMAR276030', 'OMAR276055', 'OMAR287583', 'OMAR287586', 'OMAR287594', 'OMRE299303',
  'OMRE314023', 'OMRE314063', 'OMRE325992', 'OMRE335713', 'OMRE573317',
]);
const boundedSeries = new Set([
  ...chineseGraded, 'OMRE321411',
  'OMAR276055', 'OMAR287583', 'OMAR287586', 'OMAR287594', 'OMRE299303', 'OMRE314023',
  'OMRE314063', 'OMRE317037', 'OMRE317087', 'OMRE325992', 'OMRE335713', 'OMRE346473',
  'OMRE558762', 'OMRE564172', 'OMRE573317',
]);
export const listedAxleModels = new Set([
  '6090MC', '6090RC', '6095MC', '6095RC', '6100MC', '6100RC',
  '6105M', '6105MC', '6105R', '6105RC', '6110MC', '6110R',
  '6110RC', '6115M', '6115MC', '6115R', '6115RC', '6120R',
  '6125M', '6125R', '6130M', '6130R', '6135R', '6140M',
  '6140R', '6145R', '6150M', '6150R', '6155R', '6170M',
  '6170R', '6175R', '6190R', '6195R', '6210R', '6215R',
  '7200R', '7215R', '7230R', '7260R', '7280R', '7630',
  '7730', '7830', '7930', '8130', '8225R', '8230',
  '8235R', '8245R', '8260R', '8270R', '8285R', '8295R',
  '8310R', '8320R', '8330', '8335R', '8345R', '8360R',
  '8430', '8530', '8370R', '8400R', '7210R', '7250R', '7270R', '7290R', '7310R',
  '7M2204', '8R2304', '8R2704', '8R3004',
]);
export function printedAxleBook(code = '') {
  return indexColumns.has(code) || gradedColumns.has(code);
}

export function axleNeedsSerial(code = '') {
  return !printedAxleBook(code) || boundedSeries.has(code);
}

export function axleNeedsGrade(code = '', fields?: AxleFields) {
  if (code === 'OMRE558762' && fields?.side === '后') {
    // This publication mixes index-only and rated columns on the same
    // page. The printed selectors, including mounting, must agree exactly.
    return fields.mount === '单胎' && ['620/70r42', '650/65r42', '520/85r46', '620/70r46'].includes(fields.size ?? '') ||
      fields.mount === '双胎' && fields.size === '620/70r42';
  }
  return !indexColumns.has(code);
}

const previousAxleBook = /(?:^|[^a-z0-9])OM(?:TA(?:30(?:581|775)|288(?:84|66)|172(?:89|92|95)|226(?:19|2[12])|28(?:689|70[14]))|RE(?:59(?:3213|2061|72(?:43|69))|57(?:3841|9745)))(?![a-z0-9])/i;
export const axleBook = new RegExp(previousAxleBook.source + '|(?:^|[^a-z0-9])(?:' +
  [...indexColumns, ...gradedColumns].join('|') + ')(?![a-z0-9])', 'i');
const printedCell = /^KB-JD-OM[A-Z]{2,3}\d{5,6}-[A-Z]\d-AXP-P\d+-\d{3}$/;
export const axleEntry = /^KB-JD-OM(?:TA(?:30(?:581|775)|288(?:84|66)|172(?:89|92|95)|226(?:19|2[12])|28(?:689|70[14]))|RE(?:59(?:3213|2061|72(?:43|69))|57(?:3841|9745)))-[A-Z]\d-(?:TP|LOAD)-P\d+-\d+$/;

// The EU evidence is attached to the original 7R entry, whose export
// reference uses a different lookup format. Classify each edition separately.
export function isAxleEntry(row?: KnowledgeChunk): boolean {
  return !!row?.entryId && (axleEntry.test(row.entryId) ||
    printedCell.test(row.entryId) && printedAxleBook(row.requiredManualNumber) ||
    row.sourceId === 'SRC-JD-OMRE579745-J5-EU' && row.requiredManualNumber === 'OMRE579745' &&
    /^KB-JD-7R-J5-P\d+-\d+$/.test(row.entryId) && /^- 图表查值：(?:胎压规格|胎载指数)/m.test(row.text));
}

export interface AxleFields {
  type?: 'pressure' | 'load';
  side?: string;
  size?: string;
  mount?: string;
  index?: string;
  speed?: string;
  kg?: string;
  group?: string;
}

// Consume each discriminator at most once. Unknown suffixes, named tyre
// makers, competing measurements and working conditions stay unconsumed.
// Neither a loose text match nor a vector result may fill a missing field.
export function readAxleFields(text: string): AxleFields | undefined {
  let q = queryWithoutIdentity(text.normalize('NFKC')
    .replace(/(?<!整机|拖拉机|发动机)序列号\s*(?:为|是|[=:])?\s*(\d{6})(?![\da-z.-])/gi, '整机序列号$1')).toLowerCase();
  const take = (pattern: RegExp) => {
    const hit = pattern.exec(q);
    if (hit) q = q.slice(0, hit.index) + ' ' + q.slice(hit.index + hit[0].length);
    return hit;
  };
  const tyre = take(/(?<![a-z0-9.])((?:(?:if|vf)\s*)?\d{3}\s*\/\s*\d{2,3}\s*r\s*\d{2}|lsw\s*\d{4}\s*\/\s*\d{2}\s*r\s*\d{2})(?![a-z0-9.])/);
  const mount = take(/(单|双|三联)(?:轮)?胎/);
  const index = take(/(?:载荷指数|载重指数|负载指数|负荷指数|(?<![a-z])li)\s*(?:为|是|[=:])?\s*(\d{3})(?![\da-z.])/);
  const speed = take(/(?:速度(?:级别|等级|符号|代号|级)|speed\s*rating)\s*(?:为|是|[=:])?\s*(a8|b|d)(?![a-z0-9/])/);
  const kg = take(/(?:(?:整桥)?轴荷|轴载荷?|桥荷|(?:车)?桥(?:的)?(?:载荷|负荷|重量|质量))\s*(?:是|为|[=:])?\s*(\d{4,5})\s*(?:kg(?![a-z])|千克|公斤)/);
  const side = take(/([前后])(?:车)?(?:轮胎(?!压)|轮|胎(?!压)|桥|轴)|([前后])(?=\s|胎压|$)/);
  const group = take(/(?:第\s*)?(\d{2})\s*组|(?:组别|group)\s*(\d{2})/);
  const rating = take(/(?:厂家规定的?)?(?:最大|最高)额定(?:胎压|充气压力)(?:下|时)?/);
  const each = take(/(?:每(?:一?条|个)?|单条)(?:轮胎|胎)/);
  const load = take(/(?:最大|最高)(?:允许|额定)?(?:载荷|承载量|承重|负荷)|(?:最多|最大)(?:能)?(?:承载|承受|承重|载重|承多少|扛|载)/);
  const pressure = take(/(?:基准|基础)?(?:胎压|(?:轮胎的?)?充气压力|轮胎的?压力)/);
  // Any extra unit, number, qualifier or second topic blocks a numeric answer.
  q = q.replace(/简体中文出口版|中文出口版|简体中文版|中文版|中国版|国行|北美版|欧洲版|欧版|英文出口版|出口版|英文版?|美版|随车|随机|原车|操作手册|使用说明书|说明书|手册|拖拉机|这台车?|我的|我想|我这|帮我|麻烦|请问|请查|看一下|查一下|看看|核对|查表|原表|表里|表上|表中|表列|胎侧|实测|称重|称了|装的|安装|装了|配置|轮胎|标的|写的|标注|规格|型号|胎号|标记|读数|对应|数值|应该|是|为|的|查|多少|几公斤|几千克|公斤|千克|多重|多大|呢|啊|呀|嘛|[\s,。?!、:()]/g, '');
  if (q || each && !load || load && (!each || pressure || tyre || speed || kg || group) ||
      rating && !load) return;
  return { type: load ? 'load' : pressure ? 'pressure' : undefined, side: side?.[1] ?? side?.[2],
    size: tyre?.[1].replace(/\s/g, ''), mount: mount ? mount[1] + '胎' : undefined,
    index: index?.[1], speed: speed?.[1], kg: kg?.[1], group: group?.[1] ?? group?.[2] };
}

export function axleSubjects(text: string): Set<string> {
  const result = new Set<string>();
  const f = readAxleFields(text);
  if (!f?.type || !f.mount || !f.index || f.side === '前' && f.mount === '三联胎') return result;
  if (f.type === 'load') {
    result.add('胎载指数' + f.index);
    result.add('胎载布置' + f.mount);
  } else if (f.side && f.size && f.kg) {
    if (!f.speed) {
      const manuals = manualNumbersIn(text);
      if (manuals.length !== 1 || axleNeedsGrade(manuals[0], f)) return result;
    }
    result.add('胎压规格' + f.side + f.size + f.mount);
    result.add('胎压组别' + (f.group ?? '*'));
    result.add('胎压等级' + f.index + (f.speed ?? '原表'));
    result.add('胎压轴荷' + f.kg);
  }
  return result;
}

/** Materialize only the discrete kg values actually printed in each cell.
 * A group-free lookup still needs an unambiguous result after scope checks. */
export function axleIndexKeys(groups?: readonly (readonly string[])[]) {
  if (groups?.length === 2 && groups[0].length && groups[0].every(li => /^胎载指数\d{3}$/.test(li)) &&
      groups[1].length === 1 && /^胎载布置(?:单|双|三联)胎$/.test(groups[1][0])) {
    return groups[0].map(li => [li, groups[1][0]].join('＋'));
  }
  if (groups?.length !== 4 || groups[0].length !== 1 || !groups[0][0].startsWith('胎压规格') ||
      groups[1].length !== 1 || !/^胎压组别\d{2}$/.test(groups[1][0]) ||
      !groups[2].length || !groups[2].every(t => /^胎压等级\d{3}(?:a8|b|d|原表)$/.test(t)) ||
      groups[3].length !== 1 || !/^胎压轴荷\d{4,5}(?:,\d{4,5})*$/.test(groups[3][0])) return;
  const kg = groups[3][0].slice(4).split(',');
  return [groups[1][0], '胎压组别*'].flatMap(group => groups[2].flatMap(grade =>
    kg.map(value => [groups[0][0], group, grade, '胎压轴荷' + value].join('＋'))));
}

export function axleReading(row: KnowledgeChunk, question: string, terms: string, answer: string) {
  if (!isAxleEntry(row)) return answer;
  const kg = readAxleFields(question)?.kg;
  const values = terms.split('＋').find(term => term.startsWith('胎压轴荷'))?.slice(4).split(',');
  return kg && values?.includes(kg) ? answer.replace('符合原表 ' + values.length + ' 档之一', kg + ' kg') : answer;
}

export function axleReference(row: KnowledgeChunk, model?: string) {
  if (isWheelTable(row)) return wheelTableReference(row, model);
  const { entryId, requiredManualNumber: manual, requiredManualIssue: issue, locator, minimumMachineSerial: lo, maximumMachineSerial: hi } = row;
  if (!entryId || !isAxleEntry(row) || !model || !manual || !issue || !locator) return;
  const singlePage = printedCell.test(entryId);
  const chinese = chineseBooks.has(manual);
  const china = chinaMarket.has(manual);
  const china8R = manual === 'OMRE593243' && issue === 'A3';
  // In this manual a general pressure cell and the Trelleborg exception
  // can be on separate pages. Keep both in the evidence and citation.
  const regularLocator = /^PDF物理第[1-9]\d*页，印刷第\d+[AC]?-\d+页$/.test(locator);
  const withCaution = china8R && /^PDF物理第[1-9]\d*、(?:171页，印刷第80C-\d+、80C-5|187页，印刷第80C-\d+、80C-21)页$/.test(locator)
    && row.text.includes('Trelleborg');
  if (!lo && (!singlePage || axleNeedsSerial(manual)) || singlePage && (!printedAxleBook(manual) ||
      Boolean(lo) !== axleNeedsSerial(manual) || !regularLocator && !withCaution)) return;
  if (chinese && (row.requiredMarket !== (china ? 'CN' : 'EXPORT') ||
      !china && !row.version?.includes('简体中文出口版'))) return;
  const name = row.models?.find(item => archiveModelKey(item) === archiveModelKey(model));
  const market = china ? '中国版' : chinese ? '简体中文出口版' :
    row.requiredMarket === 'EXPORT' ? '英文出口版' : row.requiredMarket === 'EU' ? '欧洲版' :
    row.requiredMarket === 'NA' ? '北美版' : undefined;
  const range = hi ? lo + ' 至 ' + hi : lo + ' 起';
  const identity = '随车' + market + ' ' + manual + ' ' + issue + (lo ? '，整机序列号 ' + range : '') + '。';
  const boundary = row.scopeBoundary?.split('\n').find(line => line.startsWith('限约翰迪尔 ') && line.includes(identity));
  const expected = china8R ? 'SRC-JD-8R-CN-OMRE593243-A3' :
    singlePage && manual === 'OMRE314063' && issue === 'D1' && market === '欧洲版'
    ? 'SRC-JD-8R-OMRE314063-D1-EU-FACTORY-PDF' : 'SRC-JD-' + manual + '-' + issue + '-' + row.requiredMarket;
  if (!name || !market || !boundary || row.sourceId !== expected) return;
  const conditions = '约翰迪尔 ' + name + '，' + identity + boundary.split(identity)[1];
  // The first locator(s) point to the value. Retain the full set of
  // supporting pages on the source, without repeating them in the reply.
  const pages = locator.split('；').flatMap(item => {
    const parts = /^PDF物理第([\d、]+)页，印刷第([\dA-Z、-]+)页$/.exec(item);
    if (!parts) return [];
    const prints = parts[2].split('、');
    return parts[1].split('、').map((p, i) => [p, prints[i]]);
  });
  // In the L3 and J5 charts the ordered value pages come first,
  // followed by the tyre fitment page. The load table has two copies.
  const paired = manual === 'OMRE573841' || manual === 'OMRE579745';
  const pressure = entryId.includes('-TP-') || row.text.includes('- 图表查值：胎压规格');
  const end = pressure
    ? pages.findIndex(([, no]) => paired ? /^8[01]-2$/.test(no) : !/^80[AC]-\d+$/.test(no))
    : paired ? 2 : 1;
  const selected = singlePage || end < 0 ? pages : pages.slice(0, end);
  if (!selected.length || selected.some(([, no]) => !no)) return;
  const citation = manual + ' ' + issue + '，PDF物理第' + selected.map(([p]) => p).join('、') +
    '页，印刷第' + selected.map(([, no]) => no).join('、') + '页。' + entryId;
  return { conditions, citation };
}
