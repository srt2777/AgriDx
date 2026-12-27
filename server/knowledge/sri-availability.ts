import { archiveModelKey } from './scope';
import { sriSpeedSubjects } from './sri-speed';

// Explain a failed lookup only. This module cannot supply a speed, change
// applicability, or suppress a verified correction in a later snapshot.
// Boundaries: 2026-12-27-约翰迪尔6R挡位和爬行理论车速/{暂缓读数,暂缓子表}.jsonl.
// Each group uses the table title page, not a guessed cell or a corrected label.
type Frame = 'MX' | 'MW' | 'MR';
type Hold = [frame: Frame, configuration: string, columns: number[], gears: RegExp, titlePage: number, reason: string];
const footnote = '限速星号无法与两种单位的读数一一对应';
const reverse = '倒车段的行标缺少 R，和前进挡重名';
const heading = '表题、列头和限速脚注给出的速度级不一致';
const column = '爬行挡子表的 SRI 列头与表题不一致';
const grid = '爬行倒挡的行列位置未能独立核准';
const units = '两个单位下的读数不相符';
const mxReverse = /^[ef]r[1-4]$/;
const creep = /^[abc]r?[1-4]$/;
const reverseCreep = /^[abc]r[1-4]$/;
const holds: Hold[] = [
  ['MX', 'aq4024ws', [725], /^fr4$/, 4, footnote],
  ['MX', 'aq4024ws', [875, 925], mxReverse, 8, reverse],
  ['MX', 'aq4024ns', [775], /^fr3$/, 9, footnote],
  ['MX', 'ae4024xs', [750], /^fr3$/, 12, '该格缺少确认限速条件所需的标记'],
  ['MX', 'ae4024xs', [875, 925], mxReverse, 15, reverse],
  ['MX', 'aq5024xs', [700, 725], /^[a-f]r?[1-4]$/, 16, heading],
  ['MX', 'aq5024xc', [700, 725], creep, 16, heading],
  ['MX', 'aq5024xc', [750, 775], creep, 17, column],
  ['MX', 'aq5024xs', [875, 925], mxReverse, 20, reverse],
  ['MW', 'aq4020xs', [800], /^er4$/, 4, footnote],
  ['MW', 'aq4020xc', [825, 875], reverseCreep, 5, grid],
  ['MW', 'aq4020xs', [975], /^er?4$/, 6, '地区限速标记与该格读数不一致'],
  ['MW', 'ae4020xc', [825, 875], reverseCreep, 9, grid],
  ['MW', 'ae4020xc', [925, 975], creep, 10, column],
  ['MR', 'aq4020xs', [925, 975, 1025], /^[de]r[34]$/, 7, '同一挡组内有两行都标为 R3，无法确定哪行对应这个倒挡'],
  ['MR', 'ae4020xs', [1025], /^[a-e]r?[1-4]$/, 12, '这一列有超出所列速度级的读数，整列暂缓使用'],
  ['MR', 'aq5020xs', [925, 975, 1025], /^[a-e]r?[1-4]$/, 16, heading],
  ['MR', 'dd4024xs', [1025], /^cr[678]$/, 19, units],
  ['MR', 'dd4024xs', [925, 975], /^cr[78]$/, 19, units],
];

// Checked against 2026-12-27-约翰迪尔6R与6M挡位理论车速/暂缓读数.jsonl.
// A column of zeroes in one unit is not evidence that reverse has failed.
function earlierSpeedHold(text: string, model: string) {
  const hits = [...text.matchAll(/\b(OMAL\d{6}|OMETN\d{5})\s+(?:(?:ISSUE|版次|版本)\s*)?([A-Z]\d{1,2})\b/g)];
  if (hits.length !== 1) return;
  const [, book, issue] = hits[0];
  const north = book === 'OMAL211531' || book === 'OMAL213190';
  const cover = book === 'OMETN78900' || book === 'OMAL213190' ? 'L4' : 'L3';
  if (issue !== cover || !north && !['OMETN78776', 'OMETN78900'].includes(book)) return;
  const labels = [...sriSpeedSubjects(text)];
  if (labels.length !== 3 || (text.match(/\bOM(?:AL|ETN)/g) ?? []).length !== 1) return;
  const id = archiveModelKey(model).toUpperCase();
  if (book === 'OMAL213190' ? id !== '6150M' : !['6140R', '6150R'].includes(id)) return;
  if (north ? /欧(?:洲|洲\/出口)?版/.test(text) : /北美版/.test(text)) return;
  const [config, sri, gear] = labels.map(key => key.slice(4));
  const edition = book + ' ' + issue;
  if (north && config === 'pq3016xc' && sri === '925' && /^[abc]r[1-4]$/.test(gear)) {
    return edition + ' 印刷页 45-5 的爬行倒挡一栏，两种单位的读数不一致。不能从英里栏的零值判断倒挡失效。请核对原表勘误。';
  }
  if (book === 'OMAL211531' && /^(?:825|875|925)$/.test(sri) &&
      (config === 'pq3016xs' && /^[abcd]r?[1-4]$/.test(gear) || config === 'pq3016xc' && creep.test(gear))) {
    return edition + ' 印刷页 45-3 和 145-5 对倒挡数量的说明不一致。请核对随车手册更新和变速箱铭牌。';
  }
  if (book === 'OMAL213190') return;
  const exportTable = book === 'OMETN78900';
  if (exportTable && /^ae4020x[sc]$/.test(config) && /^(?:825|875|925)$/.test(sri) && /^ar?[1-4]$/.test(gear)) {
    return edition + ' 的 EcoShift 表把首段印成了 Amps，无法确认它就是 A 段。请先核对表头和段号。';
  }
  if (!/^er[1-4]$/.test(gear)) return;
  if (config === 'ae4020xs' && sri === (exportTable ? '925' : '800') ||
      config === 'aq5020xs' && sri === '925' ||
      !north && /^(?:pq|aq)4020xs$/.test(config) && /^(?:825|875|925)$/.test(sri)) {
    return edition + ' 的 E 段' + reverse + '。请核对原表勘误，先不要用同名的前进挡读数。';
  }
}

export function sriMissReason(query: string, model?: string): string | undefined {
  if (!model) return;
  const text = query.normalize('NFKC').toUpperCase();
  if (!/OMAL\s*234/.test(text)) return earlierSpeedHold(text, model);
  const books = [...text.matchAll(/\bOMAL\s*(234(?:790|820|828|699|641))\s+(?:(?:ISSUE|版次|版本)\s*)?(\d{2}[A-Z]{3}20\d{2})\b/g)];
  if (books.length !== 1 || books[0][2] !== '07AUG2026') return;
  const [, book] = books[0];
  const labels = [...sriSpeedSubjects(text)];
  if (labels.length !== 3) return;
  const na = book === '234828' || book === '234641';
  if (na && /欧(?:洲)?版/.test(text) || !na && /北美版/.test(text)) {
    return '手册编号和所说的市场不一致。请核对这台车随车手册封面的地区、编号和印次。';
  }
  const id = archiveModelKey(model).toUpperCase();
  if (book === '234828' && id === '6R150') {
    return 'OMAL234828 封面列了 6R 150，出版目录却未列。请先核对随车资料中 6R 150 的适用范围，不能套用相邻型号。';
  }
  const four = /^234(?:790|820|828)$/.test(book);
  const frame = four && /^6R1[1-5]0$/.test(id) ? 'MX'
    : !four && /^6R1[456]5$/.test(id) ? 'MW'
    : !four && /^6R(?:175|195|215)$/.test(id) ? 'MR' : undefined;
  if (!frame) return '这本手册的已核验车速表没有覆盖该型号。请把机身标牌和表题上的机型对一下。';
  const [config, sri, gear] = labels.map(key => key.slice(4));
  const match = holds.find(([group, code, columns, gears]) =>
    group === frame && code === config && columns.includes(Number(sri)) && gears.test(gear));
  if (!match) return;
  return 'OMAL' + book + ' 07AUG2026 的印刷页 50D-' + match[4] + ' 起，' + match[5] +
    '。请核对厂家勘误或新版手册，暂不报车速。';
}
