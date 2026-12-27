import { archiveModelKey, queryWithoutIdentity } from './scope';
import type { KnowledgeChunk } from './types';

// A tyre's load index is not a whole-axle reading. Keep these two tables
// separate, including in the compact, secondary-edition view.
export const axleBook = /(?:^|[^a-z0-9])OM(?:TA(?:30(?:581|775)|288(?:84|66)|172(?:89|92|95)|226(?:19|2[12])|28(?:689|70[14]))|RE(?:59(?:3213|2061|72(?:43|69))|57(?:3841|9745)))(?![a-z0-9])/i;
export const axleEntry = /^KB-JD-OM(?:TA(?:30(?:581|775)|288(?:84|66)|172(?:89|92|95)|226(?:19|2[12])|28(?:689|70[14]))|RE(?:59(?:3213|2061|72(?:43|69))|57(?:3841|9745)))-[A-Z]\d-(?:TP|LOAD)-P\d+-\d+$/;

// The EU evidence is attached to the original 7R entry, whose export
// reference uses a different lookup format. Classify each edition separately.
export function isAxleEntry(row?: KnowledgeChunk): boolean {
  return !!row?.entryId && (axleEntry.test(row.entryId) ||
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
  q = q.replace(/北美版|欧洲版|欧版|英文出口版|出口版|英文版?|美版|随车|随机|原车|操作手册|使用说明书|说明书|手册|拖拉机|这台车?|我的|我想|我这|帮我|麻烦|请问|请查|看一下|查一下|看看|核对|查表|原表|表里|表上|表中|表列|胎侧|实测|称重|称了|装的|安装|装了|配置|轮胎|标的|写的|标注|规格|型号|胎号|标记|读数|对应|数值|应该|是|为|的|查|多少|几公斤|几千克|公斤|千克|多重|多大|呢|啊|呀|嘛|[\s,。?!、:()]/g, '');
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
  } else if (f.side && f.size && f.speed && f.kg) {
    result.add('胎压规格' + f.side + f.size + f.mount);
    result.add('胎压组别' + (f.group ?? '*'));
    result.add('胎压等级' + f.index + f.speed);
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
      !groups[2].length || !groups[2].every(t => /^胎压等级\d{3}(?:a8|b|d)$/.test(t)) ||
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
  const { entryId, requiredManualNumber: manual, requiredManualIssue: issue, locator, minimumMachineSerial: lo, maximumMachineSerial: hi } = row;
  if (!entryId || !isAxleEntry(row) || !model || !manual || !issue || !lo || !locator) return;
  const name = row.models?.find(item => archiveModelKey(item) === archiveModelKey(model));
  const market = row.requiredMarket === 'EXPORT' ? '英文出口版' : row.requiredMarket === 'EU' ? '欧洲版' :
    row.requiredMarket === 'NA' ? '北美版' : undefined;
  const range = hi ? lo + ' 至 ' + hi : lo + ' 起';
  const identity = '随车' + market + ' ' + manual + ' ' + issue + '，整机序列号 ' + range + '。';
  const boundary = row.scopeBoundary?.split('\n').find(line => line.startsWith('限约翰迪尔 ') && line.includes(identity));
  if (!name || !market || !boundary || row.sourceId !== 'SRC-JD-' + manual + '-' + issue + '-' + row.requiredMarket) return;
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
  const selected = end < 0 ? pages : pages.slice(0, end);
  if (!selected.length || selected.some(([, no]) => !no)) return;
  const citation = manual + ' ' + issue + '，PDF物理第' + selected.map(([p]) => p).join('、') +
    '页，印刷第' + selected.map(([, no]) => no).join('、') + '页。' + entryId;
  return { conditions, citation };
}
