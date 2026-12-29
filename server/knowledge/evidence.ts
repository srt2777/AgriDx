import { wheelTableSubjects } from './wheel-table';
import { hasFailedVerification } from '../../shared/evidence-review';
import { axleBook, axleSubjects } from './axle-chart';
import { sriSpeedSubjects } from './sri-speed';
import { rimTreadSubjects } from './rim-tread';
import { loaderQuestion } from './fender-chart';
import { frontTreadSubjects, matchesTreadCell } from './front-tread';
import { groundSpeedSubjects } from './ground-speed';
import { rearTreadSubjects } from './rear-tread';
import type { KnowledgeChunk } from './retriever';
import type { DiagnosticCoverageKey, ReferenceVerification } from '../../shared/diagnosis';

/** Deere component illustrations carry a distinct family number in the handbook. */
export function deereFigureNumbers(text: string): string[] {
  return [...new Set([...text.matchAll(/(?<![a-z0-9-])(?:(?:LVAL|LVP|LV)\d{5}|RXA\d{7}|R\d{4}|TS(?:1670|1671|1741|1742))(?![a-z0-9-])/gi)]
    .map(match => match[0].toUpperCase()))];
}

export function masseyMountingFigures(text: string): string[] {
  return /安装(?:点|图)|(?:图|图号)\s*TL108[01]|尺寸|螺纹孔/i.test(text)
    ? [...new Set(text.match(/\bTL108[01]\b/gi)?.map(id => id.toUpperCase()) ?? [])] : [];
}

function normalizeMasseyCallouts(text: string): string {
  return text.normalize('NFKC').replace(/[’′]|(?<=\d)撇/g, "'");
}

/** A named MF figure and its printed callout must be documented together. */
export function masseyFigureReferenceMatches(question: string, citation: string): boolean {
  const figure = /\bTL\d{3,4}(?:\/\d+)?\b/gi;
  const subject = normalizeMasseyCallouts(question);
  const expected = subject.match(figure);
  if (!expected) return true;
  const documented = normalizeMasseyCallouts(citation);
  const printed = new Set(documented.toUpperCase().match(figure));
  if (!expected.every(id => printed.has(id.toUpperCase()))) return false;
  const callouts = (text: string) => [...text.matchAll(/(?:编号|标号|序号)\s*(\d{1,2}[a-z']?)(?![a-z0-9.'])|(?<![a-z0-9.'])(\d{1,2}[a-z']?)\s*号/gi)]
    .map(match => (match[1] ?? match[2]).replace(/^0+(?=\d)/, '').toUpperCase());
  const printedLabels = new Set(callouts(documented));
  return callouts(subject).every(label => printedLabels.has(label));
}

/** PTO operation numbers have a leading zero; they are distinct from the printed page. */
export function masseyPtoProcedureMatches(question: string, citation: string): boolean {
  const operation = /\b9[ABC]-0[1-9](?![0-9-])/gi;
  const expected = question.normalize('NFKC').match(operation);
  if (!expected) return true;
  const documented = new Set(citation.normalize('NFKC').toUpperCase().match(operation));
  return expected.every(id => documented.has(id.toUpperCase()));
}

/** Each tire chart cell needs one unambiguous row, column and axle. */
function matchesTireChartTerm(query: string, term: string): boolean {
  if (/并非|不是|不确定|未确认|不清楚|没有|不装|不含|未装|不带|无氯化钙|非单胎|非双胎|还是|[或至到]|(?:小于|大于|超过|不足|约)\s*\d/.test(query)) return false;
  if (term.startsWith('配重示例')) {
    const mass = [...query.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:kg(?![a-z])|千克|公斤)/gi)];
    return mass.length === 1 && term === '配重示例' + mass[0][1];
  }
  const front = /前(?:轮|胎|桥|轴)/.test(query.replace(/机械前轮驱动/g, ''));
  const rear = /后(?:轮|胎|桥|轴)/.test(query);
  if (term.startsWith('配重轮位') || term.startsWith('载荷轮位')) {
    if (front === rear || /前后(?:轮|胎|桥|轴)/.test(query)) return false;
    if (term.startsWith('配重轮位')) return term.endsWith(front ? '前' : '后');
    return term === '载荷轮位前后轮' || front && term === '载荷轮位前轮';
  }
  if (term.startsWith('轮胎布置')) {
    const single = /单(?:轮胎|胎|轮)/.test(query);
    const dual = /双(?:轮胎|胎|轮)/.test(query);
    return single !== dual && term === (single ? '轮胎布置单胎' : '轮胎布置双胎');
  }
  if (term.startsWith('载荷档')) {
    // A numeric inflation pressure does not establish the tire maker's rated maximum.
    if (/(?:\d\s*(?:k?pa|bar|psi|兆帕|千帕|公斤压)|低压|降压|低于|非额定|非最大|未达|不足|半压|胎压.{0,5}%|整桥|合计|总载荷|两胎共|轴荷|轴载|桥荷|基准胎压|充气压力|轮胎压力)/i.test(query)) return false;
    const indices = [...query.matchAll(/(?:载荷指数|载重指数|负荷指数|负载指数|(?<![a-z])li)\s*(?:为|是|[=:])?\s*(\d{3})(?![\da-z.]|\s*[-~、/]\s*\d)/gi)];
    return indices.length === 1 && term === '载荷档' + indices[0][1];
  }
  if (term.startsWith('配重胎号')) {
    const sizes = [...query.matchAll(/(?<![a-z0-9.])(?:[a-z]{1,3}\s*)?(?:\d{2,3}\/\d{2,3}|\d{1,2}\.\d)\s*\/?r\s*\d{2}(?![a-z0-9.])/gi)];
    const normalize = (value: string) => value.toUpperCase().replace(/\s/g, '').replace('/R', 'R');
    return sizes.length === 1 && normalize(term.slice('配重胎号'.length)) === normalize(sizes[0][0]);
  }
  if (term.startsWith('充液比例')) {
    const ratios = [...query.matchAll(/(?<![.\d])(\d+(?:\.\d+)?)\s*%/g)];
    return ratios.length === 1 && term === '充液比例' + ratios[0][1] && !/液位不明|轮胎自重|整桥|两胎合计/.test(query);
  }
  const concentrations = [...query.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:g|克)\s*(?:\/|每)\s*(?:l(?![a-z])|升)|每升水\s*(?:加|含)?\s*(?:氯化钙)?\s*(\d+(?:\.\d+)?)\s*克/gi)];
  return concentrations.length === 1 && term === '配重浓度' + (concentrations[0][1] ?? concentrations[0][2]) &&
    !/酒精|氯化钠|盐水|每升溶液/.test(query);
}

/** The same page has separate fastening diagrams for front ballast, rear weights and wheels. */
function matchesBallastHardware(query: string, term: string): boolean {
  if (/并非|不是|不确定|未确认|不清楚|未安装|未配备|[或、]|还是|另一种|可能是|[非无]法兰|非[八两2]|并未|无配重/.test(query)) return false;
  const quick = /\bquik[-\s‑–]?tatch\b/i.test(query);
  const front = /前(?:车)?轮/.test(query);
  const rear = /后(?:车)?轮/.test(query);
  const flanged = /法兰(?:式)?(?:车桥|后桥|轴)/.test(query);
  if (quick && (rear || front || flanged) || rear && front) return false;
  if (term === '配重快装系统') return quick;
  if (term === '配重紧固件待核') return rear && !quick && !flanged && /配重/.test(query) &&
    /螺栓|螺钉|紧固件/.test(query) && /扭矩|力矩|拧多紧/.test(query) && !/m\s*\d/i.test(query);
  if (term.startsWith('快装块数')) {
    const count = [...query.matchAll(/(?<![.\d])(\d{1,2})\s*块/g)];
    if (!quick || count.length !== 1 || /超过|不到|少于|大于|[~\-—到至]\s*\d+\s*块/.test(query)) return false;
    const blocks = Number(count[0][1]);
    return term.endsWith('少') ? blocks >= 2 && blocks <= 6 : blocks >= 8 && blocks <= 24;
  }
  if (!/螺栓|螺钉|螺丝|紧固件/.test(query) || /螺母|螺帽|润滑|强度等级|干式|干燥|涂油|螺距|[0-9][.][0-9]/.test(query)) return false;
  const metrics = [...query.matchAll(/(?<![a-z])m\s*(\d+)(?![a-z])/gi)];
  const size = metrics.length === 1 && !/m\s*\d+\s*[x×*/.-]\s*\d/i.test(query) ? metrics[0][1] : '';
  const fasteners = [...query.matchAll(/(?:螺栓|螺钉|螺丝|紧固件)\s*([a-z])(?![a-z0-9])|(?<![a-z0-9])([a-z])\s*(?:固定|连接|紧固)?(?:螺栓|螺钉|螺丝)/gi)];
  const marked = (letter: string) => fasteners.every(m => (m[1] ?? m[2]).toUpperCase() === letter);
  if (term.endsWith('快装')) return quick && !metrics.length && /(?:固定|紧固|锁紧)(?:螺栓|螺钉|螺丝|件)/.test(query) && marked('B') && !/中央销/.test(query);
  if (quick) return false;
  const rim = /轮辋|轮圈/.test(query);
  const hub = /轮毂|轮芯/.test(query);
  if (front) {
    if (rim === hub || !/轮盘|轮辐/.test(query) || /配重|法兰/.test(query)) return false;
    const positions = [...query.matchAll(/(\d+|[一二两三四五六七八九十]+)\s*(?:个)?位置/g)];
    if (positions.length !== 1) return false;
    const eight = /^(?:8|八)$/.test(positions[0][1]);
    if (rim) return term.endsWith('前轮辋') && eight && size === '16' && marked('A');
    return term.endsWith('前轮毂') && (eight || /^(?:2|两|二)$/.test(positions[0][1])) && !metrics.length && marked('B');
  }
  if (!rear || !/配重/.test(query) || rim || hub || /轮盘|轮辐|套筒/.test(query)) return false;
  if (flanged) return term.endsWith('法兰') && !metrics.length && /螺钉|螺丝/.test(query) && marked('A');
  return !fasteners.length && !/法兰/.test(query) && size !== '' && term.toUpperCase() === '配重紧固件M' + size;
}

function matchesHitchTable(query: string, term: string): boolean {
  if (/不确定|未确认|不是|并非|或|[~～—]|\d\s*[-至到、/]\s*\d|小于|超过|大于|低于|不足/.test(query)) return false;
  if (term.startsWith('悬挂表质量')) {
    const weights = [...query.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:kg(?![a-z])|公斤|千克)/gi)];
    return weights.length === 1 && term === '悬挂表质量' + weights[0][1] && !/空载|未满载|不满载|空机|机具代码/.test(query);
  }
  // Query the printed intervals only after the coupler and liquid corrections.
  const codes = [...query.matchAll(/(?:修正后|已修正|校正后)(?:的)?机具代码\s*(?:为|是|[:=])?\s*(\d+)(?![.a-z\d])/gi)];
  if (codes.length !== 1 || /未修正|修正前|原始代码|未校正|未加|另加|代码\s*\d+\s*(?:和|及|与)\s*\d+/.test(query)) return false;
  const [lower, upper] = term.slice('机具代码段'.length).split('-').map(Number);
  return Number(codes[0][1]) >= lower && Number(codes[0][1]) <= upper;
}

/** Exact selectors for unballasted mass charts. A rear size, mounting and
 * transmission select one front tyre within each model/axle range. If the
 * question states the front tyre too, it must agree with that same column. */
export function weightChartSubjects(text: string): Set<string> {
  const answer = new Set<string>();
  if (!/(?:未加装?|未装|无|不加|不装)配重|空载/.test(text)) return answer;
  const query = text.normalize('NFKC').toLowerCase();
  if (/不确定|不清楚|未确认|不知|可能是|并非|不是|没有|[或、]|还是|估计|最大|允许|限载|额定|实际|实测|满载|作业|液体|加重|前制动|前刹|前悬挂|前置|pto|半箱|空油箱|配重后|powrquad|autoquad|powershift|手动挡|爬行挡/.test(query) ||
      /配重/.test(query.replace(/(?:未加装?|未装|不加|不装|无)配重/g, ''))) return answer;
  const gears = [...query.matchAll(/\b(command\s*quad|e23|ivt|autopowr)\b/g)];
  if (gears.length !== 1) return answer;
  const gear = gears[0][1].replace(/\s/g, '').replace('autopowr', 'ivt');
  const modes = [...query.matchAll(/([单双])(?:轮)?胎/g)];
  if (modes.length !== 1 || /单双胎|单胎和双|双胎和单|两种轮胎|三联胎|三胎/.test(query)) return answer;
  const tyres = [...query.matchAll(/(?:(前|后)(?:车)?(?:轮胎|轮|胎)(?:规格|尺寸|胎号)?(?:为|是|:)?\s*)?(?<![a-z0-9.])((?:if\s*)?\d{3}\s*\/\s*\d{2}\s*r\s*\d{2}(?:\s*hd)?)(?![a-z0-9.])/g)];
  if (tyres.length < 1 || tyres.length > 2 || (query.match(/\d+\s*\/\s*\d+/g) ?? []).length !== tyres.length ||
      /\b(?:vf|if|hd)\b(?!\s*\d{3}\/)/.test(query.replace(/\d{2}\s+hd\b/g, ''))) return answer;
  const fronts = tyres.filter(t => t[1] === '前');
  const rears = tyres.filter(t => t[1] !== '前');
  if (rears.length !== 1 || fronts.length > 1 || (!fronts.length && /前(?:轮胎|胎)/.test(query))) return answer;
  const metricText = query.replace(/前后桥(?:的)?(?:质量|重量)?(?:分配|分布|占比)|(?:质量|重量)(?:分配|分布)|前后(?:轴|桥)比例/g, '分配')
    .replace(/每马力(?:的)?(?:质量|重量)|磅\s*\/\s*马力|lb\.?\s*\/\s*hp/g, '比重');
  const fields = [
    ['前桥', /前(?:桥|轴)(?:的)?(?:质量|重量|多重|有多重|重多少)/],
    ['后桥', /后(?:桥|轴)(?:的)?(?:质量|重量|多重|有多重|重多少)/],
    ['总重', /整机(?:的)?(?:总?质量|总?重量|多重|有多重|重多少)|总重|总质量|全车重量/],
    ['分配', /分配/],
    ['比重', /比重/],
  ] as const;
  const metric = fields.filter(([, pattern]) => pattern.test(metricText));
  if (metric.length !== 1) return answer;
  answer.add('查表项目' + metric[0][0]);
  answer.add('查表变速' + gear);
  answer.add('查表前胎' + (fronts[0]?.[2].replace(/\s/g, '') ?? '*'));
  const rear = '查表后胎' + rears[0][2].replace(/\s/g, '');
  answer.add(rear + modes[0][1] + '胎');
  answer.add(rear + '单双');
  return answer;
}

/** Pressure tables use a *whole axle* reading and an exact specification.
 * A speed rating shared by several columns never determines the load index.
 * Keep these base values out of working-pressure and correction questions. */
export function pressureChartSubjects(text: string): Set<string> {
  if (axleBook.test(text)) return axleSubjects(text);
  const selectors = new Set<string>();
  if (!/胎压|轮胎(?:的)?(?:充气)?压力|充气压力/.test(text)) return selectors;
  const q = text.normalize('NFKC').toLowerCase();
  if (/不确定|不清楚|未确认|不知|可能|不是|并非|不装|非单|非双|没有|无论|大约|左右|估计|大概|以上|以下|多于|少于|低于|高于|超过|不足|[或至~]|还是|约\s*\d|[<>≤≥]|每(?:个|条)?(?:轮|胎)|单(?:个|条)(?:轮|胎)|整车|整机质量|总重|空载|未加配重|最大|额定|装载|铲斗|坡|犁|沟|牵引|牵挂|拖挂|悬挂|加压|减压|调压|充到|打到|能打|该打|实际胎压|修正|热胎|故障|漏气|爆胎|前后(?:轮|胎|桥|轴)|单双胎|三联胎|三胎|单轮载荷|每个轮胎|轮载|载重上限|不含|未装|不带|选装|\d\s*(?:k?pa|bar|psi|千帕|兆帕|磅|lb|吨|%)/.test(q)) return selectors;
  const front = /前(?:车)?(?:轮|胎|桥|轴)/.test(q);
  const rear = /后(?:车)?(?:轮|胎|桥|轴)/.test(q);
  if (front === rear) return selectors;
  const tyres = [...q.matchAll(/(?<![a-z0-9.])((?:if\s*)?\d{3}\s*\/\s*\d{2,3}\s*r\s*\d{2})(?![a-z0-9.])/g)];
  const modes = [...q.matchAll(/([单双])(?:轮)?胎/g)];
  const grades = [...q.matchAll(/(?:载荷指数|载重指数|负载指数|负荷指数|(?<![a-z])li)\s*(?:为|是|[=:])?\s*(\d{3})(?![\da-z.]|\s*[-、/]\s*\d)/g)];
  const ratings = [...q.matchAll(/(?:速度(?:级别|等级|符号|代号|级)|speed\s*rating)\s*(?:为|是|[=:])?\s*(a8|b|d)(?![a-z0-9/]|\s*[-、/]\s*[a-z])/g)];
  const weights = [...q.matchAll(/(?:轴荷|轴载荷?|桥荷|(?:前|后|车)(?:车)?桥(?:的)?(?:载荷|负荷|重量|质量))\s*(?:是|为|[=:])?\s*(\d{4,5})\s*(?:kg(?![a-z])|千克|公斤)/g)];
  if ([tyres, modes, grades, ratings, weights].some(matches => matches.length !== 1) ||
      (q.match(/\d+\s*\/\s*\d+/g) ?? []).length !== 1 || (q.match(/\d\s*(?:kg|千克|公斤)/g) ?? []).length !== 1 ||
      /(?:\d|kg|千克|公斤)\s*(?:[-、]|到|与|和|及)\s*\d|\b(?:vf|hd)\b|\bif\b(?!\s*\d{3}\/)/.test(q)) return selectors;
  const groups = [...q.matchAll(/(?:第\s*)?(\d+)\s*组|(?:组别|group)\s*(\d+)/g)];
  if (groups.length > 1) return selectors;
  const group = groups[0]?.[1] ?? groups[0]?.[2];
  selectors.add('胎压规格' + (front ? '前' : '后') + tyres[0][1].replace(/\s/g, '') + modes[0][1] + '胎');
  selectors.add('胎压等级' + grades[0][1] + ratings[0][1]);
  selectors.add('胎压组别' + (group ?? '*'));
  selectors.add('胎压轴荷' + weights[0][1]);
  return selectors;
}

/** Distinguish a table's printed lookup value from longer sizes and grades. */
export function matchesManualLookupTerm(query: string, compactQuery: string, term: string, weights?: ReadonlySet<string>, pressures?: ReadonlySet<string>,
  tread?: ReadonlySet<string>, speeds?: ReadonlySet<string>): boolean {
  if (/^整机(?:表型|胎号|栏位)/.test(term)) return (pressures ?? wheelTableSubjects(query)).has(term.toLowerCase());
  if (/^表速(?:配置|胎径|挡位)/.test(term)) return (speeds ?? sriSpeedSubjects(query)).has(term.toLowerCase());
  if (/^档速(?:表型|胎组|胎号|挡位)/.test(term)) {
    return (speeds ?? groundSpeedSubjects(query)).has(term.toLowerCase());
  }
  if (/^后距(?:表型|胎号|轮位|栏|气轮|配重|行胎|行距|行栏|间距)/.test(term)) {
    return (tread ?? rearTreadSubjects(query)).has(term.toLowerCase());
  }
  if (/^(?:轮辋(?:表型|胎号|栏)|挡泥(?:表型|胎号|轮距|[一二三四五六]位))/.test(term)) return (tread ?? rimTreadSubjects(query)).has(term.toLowerCase());
  if (/^轮距(?:表型|胎号|胎行|档)/.test(term)) return matchesTreadCell(term, tread ?? frontTreadSubjects(query));
  if (/^胎载(?:指数|布置)/.test(term)) return (pressures ?? axleSubjects(query)).has(term);
  if (/^胎压(?:规格|等级|组别|轴荷)/.test(term)) {
    const selectors = pressures ?? pressureChartSubjects(query);
    if (term.startsWith('胎压轴荷')) return term.slice(4).split(',').some(kg => selectors.has('胎压轴荷' + kg));
    return selectors.has(term.toLowerCase()) || term.startsWith('胎压组别') && selectors.has('胎压组别*');
  }
  if (term.startsWith('查表后胎') || term.startsWith('查表前胎') || term.startsWith('查表变速') || term.startsWith('查表项目')) {
    const selectors = weights ?? weightChartSubjects(query);
    return selectors.has(term.toLowerCase()) || term.startsWith('查表前胎') && selectors.has('查表前胎*');
  }
  if (term === '后轮配重总览') return /后(?:车)?轮配重/.test(query) && !/内侧|外侧|内外|法兰|螺栓|螺钉/.test(query);
  if (/^(?:配重紧固件|配重快装系统|快装块数)/.test(term)) return matchesBallastHardware(query, term);
  if (/^(?:悬挂表质量|机具代码段)/.test(term)) return matchesHitchTable(query, term);
  if (/^(?:载荷档|载荷轮位|轮胎布置|配重轮位|配重胎号|充液比例|配重浓度|配重示例)/.test(term)) {
    return matchesTireChartTerm(query, term);
  }
  // A trailing E selects the economy PTO ratio. Do not infer the ratio
  // when both are mentioned or accept 540 as part of a different number.
  if (/^动力挡位540e?$/i.test(term)) {
    const speeds = [...query.matchAll(/(?<![0-9.])540(\s*e)?(?![0-9.a-z])/gi)];
    return speeds.length > 0 && speeds.every(([, economy]) => Boolean(economy) === /e$/i.test(term));
  }
  // Do not match A1 inside A1R, Hi A1, Lo A1 or a longer code. Reject
  // contradictory directions and ranges instead of guessing a column.
  const gear = /^换向挡位((?:hi|lo)?(?:[abc]|cr)[1-4]r?)$/i.exec(term);
  if (gear) {
    const labels = [...query.matchAll(/(?<![a-z0-9])(?:(hi|lo)\s*)?((?:[abc]|cr)[1-4]r?)(?![a-z0-9])/gi)];
    const reverse = /倒退|倒车|后退|\breverse\b/i.test(query);
    const forward = /前进|\bforward\b/i.test(query);
    const high = /前进高速|高速[挡档]|高区/.test(query);
    const low = /前进低速|(?<!超)低速[挡档]|低区/.test(query);
    if ((reverse && forward) || (high && low)) return false;
    return labels.length > 0 && labels.every(([, range, label]) => {
      if (reverse && !/r$/i.test(label) || forward && /r$/i.test(label)) return false;
      if (range && (high && /^lo$/i.test(range) || low && /^hi$/i.test(range))) return false;
      const selector = range || (high ? 'hi' : low ? 'lo' : '');
      return (selector + label).toLowerCase() === gear[1].toLowerCase();
    });
  }
  const kitPartNumber = /^零件号(\d{3,4})(\d{3})([mgx])(\d{1,2})$/i.exec(term);
  if (kitPartNumber) {
    const part = kitPartNumber.slice(1).join('\\s*');
    return new RegExp(`(?<![a-z0-9])${part}(?![a-z0-9])`, 'i').test(query);
  }
  if (/^牵引制动形式(?:无制动|独立制动|惯性制动|液压助力制动)$/.test(term)) {
    if (/并非|不是|不确定|未确认|不清楚|无独立|无惯性|无液压|(?:没有|未装|不带)(?:独立|惯性|液压)/.test(query)) return false;
    const kinds = [
      ['无制动', /无(?:制动|刹车)|(?:没有|不带)制动/],
      ['独立制动', /独立(?:制动|刹车)/],
      ['惯性制动', /惯性(?:制动|刹车)/],
      ['液压助力制动', /液压(?:助力|辅助)(?:制动|刹车)/],
    ] as const;
    const matches = kinds.filter(([, pattern]) => pattern.test(query));
    return matches.length === 1 && term === '牵引制动形式' + matches[0][0];
  }
  if (/^牵引杆位置(?:完全伸出|完全缩回)$/.test(term)) {
    if (/并非|不是|不确定|未确认|不清楚|没有|并未|未完全|部分伸出|部分缩回|中间位置/.test(query)) return false;
    const out = /完全伸出|全部伸出|伸到最长|全伸出/.test(query);
    const back = /完全缩回|全部缩回|缩到最短|全缩回/.test(query);
    return out !== back && term === '牵引杆位置' + (out ? '完全伸出' : '完全缩回');
  }
  // Match a single documented tire size. A list does not prove that a front
  // and rear tire form an approved combination, or that a pressure is safe.
  if (term.startsWith('轮胎规格码')) {
    const sizes = [...query.matchAll(/(?<![\d.])(?:\d{1,2}\.\d(?:\/\d{2})?[-R]\d{2}|\d{3}\/\d{2}\/?R\d{2})(?![\d.])/gi)];
    const key = (value: string) => value.toLowerCase().replace('/r', 'r');
    return sizes.length === 1 && key(sizes[0][0]) === key(term.slice('轮胎规格码'.length)) &&
      !/胎压|气压|配对|适配|换装|替代|载荷/.test(query);
  }
  const tyreSize = /^(\d{2}\.\d)×(\d{2}(?:\.\d)?)$/.exec(term);
  if (tyreSize) {
    const size = tyreSize.slice(1).map(value => value.replace('.', '\\.')).join('\\s*[×x-]\\s*');
    return new RegExp(`(?<![0-9.])${size}(?![0-9.])`, 'i').test(query);
  }
  const rollingRadius = /^轮胎滚动半径(可省略)?(\d+)mm$/i.exec(term);
  if (rollingRadius || term === '缺少滚动半径') {
    const named = [...query.matchAll(/(?:ISO\s*RR|滚动半径|滚行半径)\s*(?:为|是|[=:：])?\s*(\d{3})(?!\d)/gi)];
    const printed = [...query.matchAll(/\d{2}\.\d\s*[×x-]\s*\d{2}(?:\.\d)?\s*\(\s*(\d{3})(?:\s*mm|\s*毫米)?\s*\)/gi)];
    const values = new Set([...named, ...printed].map(match => match[1]));
    if (!rollingRadius) return values.size === 0;
    return values.size === 0 && Boolean(rollingRadius[1]) || values.size === 1 && values.has(rollingRadius[2]);
  }
  const axleHardware = /^(882\s*60[1-9]|894\s*75[7-9]|168\s*054|521\s*401|187\s*689|892\s*17[0-3]|191\s*124)\s*M1$/i.exec(term);
  if (axleHardware) {
    const part = axleHardware[1].replace(/\s/g, '');
    return new RegExp(`(?<![a-z0-9])${part.slice(0, 3)}[ \\t-]*${part.slice(3)}[ \\t-]*M1(?![a-z0-9])`, 'i').test(query);
  }
  const preloadRange = /^实测间隙(\d+\.\d+)–(\d+\.\d+)(毫米|英寸)$/.exec(term);
  if (preloadRange) {
    const units = preloadRange[3] === '毫米' ? 'mm|毫米' : 'in|英寸|吋';
    const measurements = new Set([...query.matchAll(new RegExp(
      `(?:实测(?:间隙)?|间隙|测得|尺寸\\s*B(?:实测|测得)?)(?:为|是|[:：=])?\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:${units})(?![a-z0-9])`, 'gi'))]
      .map(match => Number(match[1].replace(',', '.'))));
    if (measurements.size !== 1) return false;
    const [value] = measurements;
    return value >= Number(preloadRange[1]) && value <= Number(preloadRange[2]);
  }
  const batteryVoltageRange = /^蓄电池电压范围(\d+\.\d+)–(\d+\.\d+)v$/i.exec(term);
  if (batteryVoltageRange) {
    const readings = new Set([...query.matchAll(/(?<![\d.])(\d+(?:[.,]\d+)?)\s*(?:v(?:olts?)?(?![a-z0-9])|伏)/gi)]
      .map(match => Number(match[1].replace(',', '.'))));
    if (readings.size !== 1) return false;
    const [reading] = readings;
    return reading >= Number(batteryVoltageRange[1]) && reading <= Number(batteryVoltageRange[2]);
  }
  const temperature = /^(\d+)(°[CF]|摄氏度|华氏度)$/i.exec(term);
  if (temperature) {
    const celsius = /°C|摄氏度/i.test(temperature[2]);
    const units = celsius ? '°C|摄氏度' : '°F|华氏度';
    return new RegExp(`(?<![\\d.])${temperature[1]}\\s*(?:${units})`, 'i').test(query);
  }
  const workshopPiece = /^(mf414|mf255b|km-f1004)\/([1-3])$/i.exec(term);
  if (workshopPiece) {
    const name = workshopPiece[1].toUpperCase().replace(/^MF/, 'M-?F\\s*');
    return new RegExp(`\\b${name}\\s*/\\s*${workshopPiece[2]}(?![a-z0-9/-])`, 'i').test(query);
  }
  const masseyCallout = /^(?:编号|图)(\d{1,2}[a-z']?)$/i.exec(normalizeMasseyCallouts(term));
  if (masseyCallout && /\bTL\d{3,4}\b/i.test(query)) {
    const label = masseyCallout[1];
    return new RegExp(`(?:编号|标号|序号|图(?:中|上)?)\\s*0?${label}(?![a-z0-9.'])|(?<![a-z0-9.'])0?${label}\\s*号`, 'i')
      .test(normalizeMasseyCallouts(query));
  }
  const wiringColour = /^线色码([A-Z]{1,4})$/i.exec(term);
  if (wiringColour && /线色|线码|线束|线缆|电线|图例|导线|线路图|电路图|配线图/.test(query)) {
    return new RegExp(`(?<![a-z0-9-])${wiringColour[1]}(?![a-z0-9-])`, 'i').test(query);
  }
  const fuseOrRelay = /^([FK])(\d{1,2})$/i.exec(term);
  if (fuseOrRelay && /保险丝|熔断器|继电器|负载中心|AutoPowr\s*驻车制动图|\bRXA\d{7}\b/i.test(query)) {
    return new RegExp(`(?<![a-z0-9.-])${fuseOrRelay[1]}\\s*${fuseOrRelay[2]}(?![a-z0-9.-])`, 'i').test(query);
  }
  const numberedSlot = /^(\d{1,2})号$/.exec(term);
  if (numberedSlot && /保险丝|熔断器|继电器|负载中心|\bRXA\d{7}\b/i.test(query)) {
    return new RegExp(`(?<![\\d.])${numberedSlot[1]}\\s*号`).test(query);
  }
  const trailerTerminal = /^拖车端子([A-Z]|\d{2}[A-Z]?)$/i.exec(term);
  if (trailerTerminal && /拖车|挂车/.test(query)) {
    const terminal = trailerTerminal[1].replace(/^(\d+)([A-Z])$/i, '$1\\s*$2');
    return new RegExp(`(?<![a-z0-9-])${terminal}(?![a-z0-9-])`, 'i').test(query);
  }
  const wiringLabel = /^图例标号(\d{1,2}[a-z]?)$/i.exec(term);
  if (wiringLabel) {
    const n = wiringLabel[1];
    return new RegExp(`(?:图例(?:编号|标号)?|编号|标号|序号)\\s*${n}(?![a-z0-9.])|(?<![a-z0-9.])${n}\\s*号`, 'i').test(query);
  }
  const connectorPin = /^插头针(\d{1,2})$/.exec(term);
  if (connectorPin) {
    const pin = connectorPin[1];
    return new RegExp(`(?:针脚|引脚|端子)\\s*0?${pin}(?!\\d)|第\\s*0?${pin}\\s*(?:号\\s*)?(?:针|脚)|(?<!\\d)0?${pin}\\s*号\\s*(?:针|脚|端子)`).test(query);
  }
  const warningLamp = /^灯位([A-M])$/i.exec(term);
  if (warningLamp) {
    const letter = warningLamp[1];
    return new RegExp(`(?:灯位|标号|编号|标记)\\s*${letter}(?![a-z0-9])|(?<![a-z0-9])${letter}\\s*(?:位|灯)`, 'i').test(query);
  }
  const figureLetter = /^图([a-h])$/i.exec(term);
  if (figureLetter) {
    const label = figureLetter[1];
    return new RegExp(`(?:图\\s*(?:(?:LVAL|LVP|LV)\\d{5}\\s*)?(?:中|的)?\\s*|的\\s*|(?<![a-z0-9])标(?:注|记|为)\\s*)${label}(?![a-z0-9])|(?<![a-z0-9])${label}\\s*(?:位|点|标记)`, 'i').test(query);
  }
  const fusePosition = /^([A-E](?:1[0-2]|[1-9]))(?:位|格)$/i.exec(term);
  if (fusePosition) return new RegExp(`(?<![a-z0-9])${fusePosition[1]}(?![a-z0-9])`, 'i').test(query);
  const mountingPosition = /^安装图位([1-9]|1\d|2[0-6])$/.exec(term);
  if (mountingPosition) {
    const number = mountingPosition[1];
    return new RegExp(`(?:尺寸|标注|图中|编号|第)\\s*${number}(?![\\d.])|(?<![\\d.])${number}\\s*(?:号|位)`).test(query);
  }
  const packageSize = /^(\d+(?:\.\d+)?)(ml|l|g)$/i.exec(term);
  if (packageSize) {
    const units = { ml: 'ml|毫升', l: 'l|升', g: 'g|克' };
    const unit = packageSize[2].toLowerCase() as keyof typeof units;
    return new RegExp(`(?<![a-z0-9.])${packageSize[1].replace('.', '\\.')}\\s*(?:${units[unit]})(?![a-z0-9])`, 'i').test(query);
  }
  if (/^(?:40|50)K(?:POWR|AUTO)QUADPLUS(?:ECOSHIFT)?$/i.test(term)) {
    const variants = compactQuery.toUpperCase().match(/(?<!\d)\d+K(?:POWR|AUTO)QUADPLUS(?:ECOSHIFT)?/g);
    return !!variants?.length && variants.every(v => v === term.toUpperCase());
  }
  if (/^(?:第?4[78]组|RC(?:6008|6330))$/i.test(term) && /(?:Powr|Auto)Quad/i.test(query)) {
    const group = /47组|6008/.test(term) ? '47' : '48';
    const rc = group === '47' ? '6008' : '6330';
    const groups = [...compactQuery.matchAll(/(\d+)组/g)];
    const circumferences = [...compactQuery.matchAll(/RC[=＝]?(\d+(?:\.\d+)?)/gi)];
    return (groups.length > 0 || circumferences.length > 0)
      && groups.every(m => m[1] === group) && circumferences.every(m => m[1] === rc);
  }
  if (!compactQuery.includes(term)) return false;
  if (term === '油箱') return /(?<!液压|传动|转向|变速|齿轮|机|尿素)(?<!液压的|变速箱|液压储|液压用)油箱/.test(compactQuery);
  if (/^2[ab](?:-0[1-5])?$/i.test(term)) {
    return new RegExp(`(?<![a-z0-9-])${term}(?![a-z0-9-])`, 'i').test(query);
  }
  if (/^刚性(?:接合)?$/.test(term)) return /(?<![非不])刚性/.test(query);
  const saeGrade = /^sae([58])$/i.exec(term);
  if (saeGrade) return new RegExp(`\\bsae\\s*(?:grade\\s*)?${saeGrade[1]}(?![\\d.])`, 'i').test(query);
  const affirmativeAttachment = /^(?:(?:使用|采用|加装|安装|装有|已装|带|用)(?:iMatch|快挂)|(?:有|带|装|安装)(?:间隔件|隔套|垫块))$/i.test(term);
  const affirmativeBrakes = /^(?:有|带|装有|配有)(?:制动|刹车)$/.test(term);
  if (affirmativeAttachment || affirmativeBrakes) {
    for (let i = compactQuery.indexOf(term); i >= 0; i = compactQuery.indexOf(term, i + 1)) {
      const before = compactQuery.slice(Math.max(0, i - 5), i);
      if (!/(?:不|未|无|没有|没|无需|不需要|不用|不能|不得)$/.test(before)) return true;
    }
    return false;
  }
  const size = /^(m|li)(\d{1,3})$/i.exec(term);
  if (size) return new RegExp(`(?<![a-z0-9])${size[1]}\\s*${size[2]}(?![\\d.])`, 'i').test(query);
  const code = /^(代码|编号|农具)(\d{2})$/.exec(term);
  if (code) return new RegExp(`${code[1]}\\s*${code[2]}(?!\\d)`).test(query);
  const grade = /^(class)?(4\.8|8\.8|9\.8|10\.9|12\.9)$/i.exec(term);
  if (grade) {
    const prefix = grade[1] ? 'class\\s*' : '';
    return new RegExp(`(?<![\\d.])${prefix}${grade[2].replace('.', '\\.')}(?![\\d.])`, 'i').test(query);
  }
  const dimension = /^((?:\d+-)?\d+\/\d+|\d+)(英寸|in|吋|级)$/i.exec(term);
  return !dimension || new RegExp(`(?<![\\d./-])${dimension[1]}\\s*${dimension[2]}`, 'i').test(query);
}

/** Shared by retrieval supplementation and routing; labels never invent source coverage. */
export function requiredDiagnosticCoverage(question: string): DiagnosticCoverageKey[] {
  if (/原因|为什么|为何/.test(question) && !/怎么办|怎么修|维修|处理|排查|检查/.test(question)) return ['symptom', 'causes'];
  if (/怎么判断|如何判断|检查|排查|诊断|检测/.test(question) && !/维修|修理|怎么修|处理|怎么办/.test(question)) return ['symptom', 'checks'];
  if (/维修|修理|怎么修|处理|怎么办|修复/.test(question)) return ['symptom', 'checks', 'repair'];
  if (/故障现象|症状|有什么表现/.test(question)) return ['symptom'];
  return ['symptom', 'causes', 'checks', 'repair'];
}

/** Recognize documentary questions about a named lift mechanism. */
export function isMasseyLiftMechanismLookup(question: string): boolean {
  return /手册|说明书|\bTL57[016]\b/i.test(question) && (
    /Intermix|混合调节/i.test(question) && /最大|最小/.test(question) &&
      /(?:怎么|如何|怎样).{0,12}(?:限制|保持)|原理|什么作用/.test(question) ||
    /连续泵送/.test(question) && /选择阀|连杆/.test(question) &&
      /(?:怎么|如何|怎样)(?:动作|工作)|原理/.test(question)
  );
}

export function isMasseyLightingLookup(question: string): boolean {
  const normalized = question.normalize('NFKC');
  return /(?:手册|说明书|\b14A-08\b)/i.test(normalized) &&
      /卤素灯泡/.test(question) && /(?:怎么|怎样|如何)(?:拿|拿持)/.test(question) ||
    /\bTL220\b/i.test(normalized) && /编号|标号|标记/.test(question) && /(?:怎么|怎样|如何)定/.test(question) ||
    /\bTL1054\b/i.test(normalized) && /空灯座|备用灯座/.test(question) && /(?:怎么|怎样|如何)封/.test(question);
}

/** Documentary values may answer a read-only question without establishing a diagnosis. */
export function isManualValueLookup(question: string): boolean {
  const tableValue = /手册|说明书|规格表|参数表|原表/.test(question) &&
    (loaderQuestion.test(question) || /多少|几(?:缸|级|气门|只|个|种|支|根|颗|枚|片|面|段|针|(?:整)?圈|升|毫升|毫米|厘米|度|分钟|安|瓦|伏)|多大|多高|多长|多厚|拧多紧|调速器(?:是)?(?:怎么|如何)控制|什么|哪|范围|数值|上限|下限|多久|多长时间|有何[^。！？?]{0,12}要求|是否|能否|(?:负极还是正极|正极还是负极)(?:搭铁|接地)|(?:能在|可以用|允许安装)[^。！？?]{1,28}吗/.test(question));
  const beltMeasurement = /风扇皮带(?:的)?(?:挠度|挠量|下压量)/.test(question) &&
    /测量点|哪里量|在哪|哪两个|皮带轮之间/.test(question);
  const coolingCapPrinciple = /(?:冷却液压力盖|压力盖|散热器盖|水箱盖)/.test(question) &&
    /沸点/.test(question) && /为什么|为何|有什么作用|如何影响/.test(question);
  const fittingGender = /手册|说明书|原书/.test(question) &&
    /压力试验|测压|压力测试/.test(question) &&
    /(?:阳接头(?:还是|或)阴接头|阴接头(?:还是|或)阳接头|公头(?:还是|或)母头|母头(?:还是|或)公头)/.test(question);
  const normalized = question.normalize('NFKC');
  const manualFigure = /\bTL\d{3,4}\b/i.test(normalized) &&
    /图|编号|标号|序号|部件|零件|(?<![a-z0-9.])\d{1,2}[a-z]?\s*号|(?:两个|两处|重复)\s*\d{1,2}[a-z]?(?![a-z0-9.])/i.test(normalized);
  const instrumentTestReference = /手册|说明书/.test(question) && /仪表台/.test(question) && (
    /\b14A-01\b/i.test(normalized) && /怎么查|要整块取下吗/.test(question) ||
    /\b14A-02\b/i.test(normalized) && /带磁工具|磁化工具/.test(question) && /可以吗|能用吗/.test(question));
  const clutchSpecification = /离合器?|分离指/.test(question) &&
    /(?:螺旋弹簧|弹簧).*(?:几根|多少根|数量)|分离指.*高度/.test(question);
  const workshopTool = /(?:专用工具|工具编号|工装代号)\s*(?:M-?F\s*\d{3}[A-Z]?|KM-F\d{4})\b/i.test(question) &&
    /什么|用途|用于|哪项|哪种/.test(question);
  const synchronizedTransmissionValue = /(?:八|8)\s*[挡档速].{0,6}(?<!非|无)同步|\bZF\s+MK\s*I\b/i.test(normalized) &&
    /(?:同步环|联接套|接合套).*(?:间隙|最小)|(?:倒挡|前进挡).*(?:多少|几个)|(?:多少|几个).{0,5}(?:倒挡|前进挡)|(?:低挡|低范围|行星).*(?:减速比|速比)|变速箱.*发动机.*(?:扭矩|力矩)|滚针.*(?:多少|几根|几支)|(?:多少|几根|几支).{0,5}滚针|\b(?:M-?F\s*414\/[1-3]|(?:M-?F\s*255B|KM-F1004)\/[12])(?![a-z0-9/-])/i.test(normalized);
  return (tableValue || fittingGender || beltMeasurement || coolingCapPrinciple || isAirFilterManualLookup(question) ||
    manualFigure || instrumentTestReference || clutchSpecification || workshopTool || synchronizedTransmissionValue || isMasseyTransmissionLookup(question) ||
    isMasseyLiftMechanismLookup(question) || isMasseyLightingLookup(question)) &&
    !/故障|报码|报警|异常|失灵|漏油|异响|还伴随|另外还|继续(?:开|作业|行驶)|(?:怎么|如何|怎样)(?:修|拆|换|调|接)|调整到|带压|短接|试车/.test(question);
}

export function isMasseyTransmissionLookup(question: string): boolean {
  return /(?:八|8)\s*[挡档速]\s*(?:非同步|无同步器)/.test(question) &&
    (/滚针/.test(question) && /几(?:根|支)|多少|数量/.test(question) ||
      /止推垫圈/.test(question) && /朝哪|朝向|哪一面|哪边|装哪|位置/.test(question) ||
      /(?:倒挡惰轮|倒挡中间齿轮).*假轴/.test(question) && /尺寸|多长|直径|长度/.test(question));
}

export function isAirFilterManualLookup(question: string): boolean {
  return /(?:干式|油浴式?)(?:的)?(?:空滤|空气滤清器|滤芯)/.test(question) &&
    /多少(?:次|度)?|几次|什么油|(?:加|补)到哪|(?:汽油|煤油|溶剂).*洗|(?:压力|温度|次数).*(?:上限|最大|最高)/.test(question);
}

export function isAirFilterManualEntry(chunk: KnowledgeChunk): boolean {
  return (chunk.requiredServiceOption === 'mf300_dry_air_filter' || chunk.requiredServiceOption === 'mf300_oil_bath_air_filter') &&
    (chunk.entryType === '操作/维护知识' || chunk.entryType === '安全操作');
}

export function isManualDirectoryLookup(question: string): boolean {
  return /手册|说明书|目录|索引/.test(question) && /(?:哪(?:一)?|第几)(?:页|章|节)|页码|(?:目录|索引).{0,16}(?:在哪|哪里)|(?:对应|查找|查阅)(?:的)?哪(?:一道|道|项)工序|(?:看|查(?:阅)?|参照)哪(?:一)?本(?:使用|操作|保养|维修)?(?:手册|说明书)/.test(question);
}

/** IDs are exact index keys, not fuzzy search terms. */
export function isArchiveId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value);
}

// Table rows often repeat the same review statement thousands of times.
// Cache by the complete string, never by entry, source or a prefix. The
// result is independent of the query and model. Limit both axes so long
// historical notes and per-row audit text cannot grow the cache forever.
const reviewByStatement = new Map<string, ReferenceVerification>();

/** This describes reference review only, never manufacturer or vehicle validation. */
export function referenceVerification(status?: string): ReferenceVerification {
  if (!status) return 'unspecified';
  if (status.length > 512) return classifyReview(status);
  const known = reviewByStatement.get(status);
  if (known !== undefined) return known;
  const verification = classifyReview(status);
  if (reviewByStatement.size >= 2048) reviewByStatement.clear();
  reviewByStatement.set(status, verification);
  return verification;
}

function classifyReview(status: string): ReferenceVerification {
  if (!status.trim()) return 'unspecified';
  if (hasFailedVerification(status)) return 'failed';
  if (/未核验|未核对|未经核验|未经验证|未验证|未完成.*核验|未逐条完成|核验未完成|核对未完成|未全部核验/.test(status)) return 'unverified';
  if (/待核验|待核对|待核实|待确认|部分核验|部分核对|尚未完成/.test(status)) return 'pending';
  // These two complete review records attest only to the printed code
  // and its meaning. The generic automatic-review prefix alone never does.
  if (status === '自动复核通过。已核对原厂电子手册控制器、完整报码、指示灯栏和表内含义。仅用于核对显示，不是实车诊断。' ||
      status === '自动复核通过。按原厂电子手册核对控制器、完整报码和原表说明。用于理解显示，不代替现场诊断。') return 'verified';
  // An affirmative, complete clause is required. "计划已核验" and "已核验？"
  // must not be accepted just because they contain the same substring.
  const completeVerification = /(?:^|[；;。])\s*(?:原文(?:文本及页面图像|文本|图像)?|证据页(?:文本(?:及图像)?)?)?已核验\s*(?:$|[；;。])/;
  // These are explicit reviews of the cited pages, not claims about the whole
  // manual, the manufacturer, or an actual vehicle. Do not infer review from
  // "沿用既有", a cover-only review, a plan, or a question.
  const citedPageReview = /(?:^|[；;。])\s*(?:已(?:核对|目视核对|目视对照)(?:引用页原文|原文|文本|证据页|所列|扫描证据页)|已对照网页正文|已同时阅读可提取文字和对应PDF图像|原件图像目视核验|新增证据页已核对条目|指定正文已完成文本及图像核对|(?:所列证据页|指定正文页文本及图像|证据选页文本\/原图及实际印刷页|证据页渲染\+OCR|证据页\d+dpi完整渲染目视核对|引用选页)[^；;。？?]*已(?:核验|核对|复核)|\d{4}-\d{2}-\d{2}按对应PDF页文本及图像逐条核对)(?:[^；;。？?]*)(?:$|[；;。])/;
  return completeVerification.test(status) || citedPageReview.test(status)
    ? 'verified' : 'unspecified';
}

export function hasIndexedReference(chunk: KnowledgeChunk): boolean {
  return isArchiveId(chunk.entryId) && isArchiveId(chunk.sourceId) &&
    chunk.indexedReference?.entryId === chunk.entryId &&
    chunk.indexedReference?.sourceId === chunk.sourceId &&
    (chunk.heading.startsWith(chunk.entryId) && chunk.heading[chunk.entryId.length] === '｜' ||
      chunk.heading.split('｜', 1)[0].trim() === chunk.entryId);
}

export function mentionsEntryId(query: string, entryId: string): boolean {
  if (!isArchiveId(entryId)) return false;
  // Do not match TEST-001 inside TEST-0010 or SOME-TEST-001.
  return new RegExp(`(?<![A-Za-z0-9_-])${entryId}(?![A-Za-z0-9_-])`, 'i').test(query);
}
