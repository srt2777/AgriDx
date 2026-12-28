import { steeringFields, steeringKeys } from './steering-chart';
import { fenderHint, fenderIndexKeys, fenderSubjects } from './fender-chart';
import { clusterHint, clusterSubjects } from './rim-cluster';
import { hasSeries6TableScope, sriEngineDescription, sriModelEngines } from './sri-engines';

/** Spoken ownership and a pause before the version carry no chart values.
 * Restrict the prefix to one identified machine and keep all other tokens. */
function normalizeRimQuestion(text: string): string {
  return text.normalize('NFKC')
    .replace(/(^|[。?!\s])(?:我的|我这台|我这辆|这台|这辆)\s*(?=(?:约翰迪尔|迪尔|john\s*deere|jd|6\d{3}[mr]))/gi, '$1')
    .replace(/((?:三|3)(?:段|节|件|片)式?前(?:桥|轴))\s*[,、]\s*(?=(?:版本|型式|第|v)\s*[12一二](?![\d一二]))/gi, '$1');
}

/**
 * Column key for a printed rim/dish arrangement, not a recommendation.
 * Accept only a single unambiguous chart reading. Repeated identity-free
 * text is normal when the request and its topic both contain the question.
 */
export function rimTreadSubjects(text: string, model?: string): Set<string> {
  const empty = new Set<string>();
  if (fenderHint.test(text)) {
    const steering = steeringFields(text, model);
    if (steering) return steeringKeys(steering) ?? empty;
    if (/sri/i.test(text)) return fenderSubjects(text, model);
  }
  if (!/轮辋|轮圈|钢圈/.test(text) || !/轮距|前轮距|后轮距/.test(text)) return empty;
  let q = normalizeRimQuestion(text).toLowerCase();
  if (clusterHint.test(q)) return clusterSubjects(q, model);
  const take = (pattern: RegExp, key: (x: RegExpExecArray) => string) => {
    const values = new Set([...q.matchAll(pattern)].map(key));
    q = q.replace(pattern, ' ');
    return values.size === 1 ? [...values][0] : undefined;
  };
  // Preserve radial/bias notation, special service suffixes and VF/IF.
  const tyre = take(/(?<![a-z0-9./-])(?:480\/70r-\s*38|(?:(?:vf|if)\s*)?\d{2,3}(?:\.\d+)?(?:\/\d{2,3})?(?:r|-)\d{2}(?:\.\d+)?(?:\s*-(?:r[1-4]|i3))?)(?![a-z0-9./-])/g, m => m[0].replace(/\s/g, ''));
  if (!tyre) return empty;
  const axle = take(/(?:两|二|2)(?:段|节|件|片)式?前(?:桥|轴)|(?:三|3)(?:段|节|件|片)式?前(?:桥|轴)\s*[(]?\s*(?:版本|型式|第|v)?\s*([12一二])(?![\d一二])\s*(?:型|版)?\s*[)]?|三段式前桥未分版本表|前轮未分桥型表|法兰(?:式)?后(?:桥|轴)/g, m =>
    m[0].startsWith('法兰') ? 'rr' : m[0] === '前轮未分桥型表' ? 'fr' : m[0] === '三段式前桥未分版本表' ? '3f0' : m[1] ? '3f' + (/[1一]/.test(m[1]) ? '1' : '2') : '2f');
  if (!axle || (axle === 'rr' ? /前轮|前胎|前桥|前轴/ : /后轮|后胎|后桥|后轴/).test(q)) return empty;
  const count = take(/(?<!\d)(2|8|16)\s*(?:个)?(?:位置|位)\s*(?:的)?\s*(?:标准|重载(?:型|式)?|重型|普通(?:型|式)?)?\s*(?:轮辋|轮圈|钢圈)|(?:轮辋|轮圈|钢圈)\s*(2|8|16)\s*(?:个)?(?:位置|位)/g,
    m => m[1] ?? m[2]);
  const heavy = /重载|重型/.test(text);
  if (!count || heavy && (axle !== 'rr' || /普通|常规|标准/.test(text))) return empty;
  // A 2- or 16-position flanged rear rim may have two distinct charts.
  if (axle === 'rr' && count !== '8' && !heavy && !/普通|常规/.test(text)) return empty;
  if (axle === 'fr' ? /标准|普通|常规/.test(text) : axle !== 'rr' && !/标准/.test(text)) return empty;
  const position = take(/交付时?|出厂时?|(?:安装)?位置\s*(?:编号|号|第)?\s*(1[0-6]|[1-9])(?![\d.])|第\s*(1[0-6]|[1-9])\s*(?:个|号)?位置/g,
    m => m[1] ?? m[2] ?? '0');
  if (!position || Number(position) > Number(count)) return empty;
  // Unknown terms, extra sizes, competing selectors, uncertainty and
  // requests to fit/adjust a wheel are not plain chart readings.
  const rest = q.replace(/\b(?:john\s*deere|jd|6\d{3}[mr][hc]?|omal\d{6}(?:\s*(?:(?:issue|版次|版本)\s*)?[a-z]\d{1,2})?)\b/g, ' ')
    .replace(/约翰迪尔|迪尔|拖拉机|欧洲(?:\/出口)?版|欧版|北美版|英文版|英文|英语|随车|使用|操作|手册|说明书|原表|查表|请查|请问|前轮距表?|后轮距表?|轮距表?|标准|普通(?:型|式)?|常规(?:型|式)?|重载(?:型|式)?|重型|轮辐|轮盘|排列|组合|前轮|后轮|前胎|后胎|轮胎|轮辋|规格|标注|读数|数值|对应|多少|什么|是|为|的|在|时|[()\s.,。?、:]/g, '');
  if (rest) return empty;
  const table = '轮辋表型' + axle + (heavy ? 'h' : 'n') + count;
  return new Set([table, '轮辋胎号' + tyre, '轮辋栏' + position]);
}

export function rimTreadIndexKey(groups?: readonly (readonly string[])[]) {
  if (groups?.[0]?.[0]?.startsWith('挡泥表型')) return fenderIndexKeys(groups)?.[0];
  if (groups?.length !== 3 || !groups[0]?.[0]?.startsWith('轮辋表型') ||
      !groups[1]?.[0]?.startsWith('轮辋胎号') || !groups[2]?.[0]?.startsWith('轮辋栏') ||
      groups.some(group => group.length !== 1)) return;
  return groups.map(group => group[0]).join('＋');
}

// A cab chart can share every cited page across all models in an edition.
// Expand the paired page lists before running the usual per-model checks.
// Mismatched lengths and empty elements must fail closed.
export function rimPageParts(locator: string): string[] {
  const group = /^PDF物理第([1-9]\d*(?:、[1-9]\d*)+)页，印刷第([A-Z0-9、-]+)页（([^（）；]+)）$/.exec(locator);
  if (!group) return locator.split('；');
  const pages = group[1].split('、'), printed = group[2].split('、');
  if (pages.length !== printed.length || printed.some(p => !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(p))) return [];
  return pages.map((p, i) => 'PDF物理第' + p + '页，印刷第' + printed[i] + '页（' + group[3] + '）');
}

const rimModel = (name: string) => name.toUpperCase().replace(/\s+/g, '');

/** Each locator contains the complete list of models supported on that page. */
export function rimTreadLocator(locator: string | undefined, model: string) {
  if (locator === undefined) return;
  return rimPageParts(locator).flatMap(part => {
    const tagged = /^(PDF物理第[0-9]+页，印刷第[A-Z0-9-]+页)（([^（）]+)）$/.exec(part);
    return tagged?.[2].split('、').some(name => rimModel(name) === rimModel(model)) ? [tagged[1]] : [];
  }).join('；');
}

export function isRimTreadEntry(id: string | undefined) {
  return !!id && /^KB-JD-6(?:(?:[MR]|MC-RC)-(?:(?:OMAL\d{6}|OMETN\d{5})-)?[A-Z]\d+|R-OMAL234(?:641|699|828)-07AUG2026|M-OMAL243(?:(?:692|722|731|767|791|816)-10JUL2026|842-30JUN2026|877-03JUL2026))-RIM-(?:FND-P\d+-\d+(?:-(?:POS|LDR|COL[1-6]|DIM|STOP[01]))?|P\d+-\d+(?:-(?:WIDE|KIT|BAN))?)$/.test(id);
}

interface TreadReference {
  text?: string;
  entryId?: string;
  requiredManualNumber?: string;
  requiredManualIssue?: string;
  requiredMarket?: string;
  engineModel?: string;
  locator?: string;
  scopeBoundary?: string;
  models?: string[];
}

/** The readout already contains the wheel, tyre, position and row notes.
 * Keep limits that depend on this edition, including the masked range. */
export function rimTreadReference(row: TreadReference, model?: string) {
  const { entryId, requiredManualNumber: manual, requiredManualIssue: issue, locator, engineModel } = row;
  if (!model || !isRimTreadEntry(entryId) || !manual || !issue || !locator) return;
  const match = row.models?.find(name => rimModel(name) === rimModel(model));
  if (!match) return;
  const scope = row.scopeBoundary?.split('\n').find(line =>
    line.startsWith('仅限约翰迪尔 ') && line.includes(' 的 ' + manual + ' ' + issue + ' 英文'));
  if (entryId?.includes('-RIM-FND-')) {
    const detail = scope?.split(' 英文')[1]?.split('随车手册，');
    const market = row.requiredMarket === 'EU' ? '欧洲' : row.requiredMarket === 'NA' ? '北美' : undefined;
    if (!market || !detail?.[0]?.startsWith(market) || !detail[1]?.endsWith('仅供查表。')) return;
    const conditions = '仅限约翰迪尔 ' + match + ' ' + detail[0] + '，' + detail[1];
    // First is the actual value page. Keep the complete table notes,
    // diagram and applicability pages on the cited evidence object.
    const page = locator.split('；', 1)[0];
    if (!/^PDF物理第[1-9][0-9]*页，印刷第[0-9A-Z-]+页$/.test(page)) return;
    const pair = row.text?.includes('\n- 同行位置编号：' + entryId + '-POS') ? '、' + entryId + '-POS' : '';
    return { conditions, citation: conditions + '英文手册 ' + manual + ' ' + issue + '，' + page + ' ' + entryId + pair };
  }
  const region = row.requiredMarket === 'EU'
    ? (scope?.includes('英文欧洲／出口版随车手册') ? '欧洲／出口版' : '欧洲版')
    : row.requiredMarket === 'NA' ? '北美版' : undefined;
  const fixed = scope?.match(/英文(?:欧洲(?:／出口)?|北美)版随车手册，(\d+ 缸 [A-Z0-9]+)，/)?.[1];
  const engine = engineModel ? fixed?.endsWith(' ' + engineModel) && fixed
    : sriEngineDescription(sriModelEngines(row)?.[rimModel(match).toLowerCase()]);
  if (!region || !scope?.includes(manual + ' ' + issue + ' 英文' + region + '随车手册') || !engine) return;
  const axle = scope.match(/本节所引前桥 ([0-9A-Z/]+)。/)?.[1];
  const years = scope.match(/适用年款及范围为 ([^。]+)。/)?.[1];
  if (entryId?.includes('-OMAL') && !years && !hasSeries6TableScope(row)) return;
  const position = scope.includes('只查原表交付栏') ? '交付栏不代表当前装法' : '位置号按原表图示';
  const rim = scope.includes('非标准轮辋不适用') ? '，限标准轮辋偏置'
    : scope.includes('前轮未分桥型表') ? '，须按随车表核实前桥' : '';
  const conditions = '仅限约翰迪尔 ' + match + ' ' + region + '（' + engine +
    (years ? '，' + years : '') + (axle ? '，前桥 ' + axle : '') + '）' + rim + '。' + position + '。';
  return { conditions, citation: conditions + '英文手册 ' + manual + ' ' + issue + '，' + locator + ' ' + entryId };
}
