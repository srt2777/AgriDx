import { compactPumpInquiry } from '../knowledge/compact-pump';
import { kubotaInquiry } from './kubota-inquiry';
import { compactPowerField, compactPowerInquiry } from './compact-power';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, type ResolvedScope, type RetrievalContext } from '../knowledge/scope';
import type { KnowledgeChunk } from '../knowledge/types';

// The same nominal model can appear in incompatible books. These are the
// compared editions in the 2026-12-23 card audit, not an exhaustive catalog.
// Keep only selectors here. Values must come from a retrieved, verified row.
const editions = {
  OMR28874: ['3010', 'A1', '01JAN1961', 'Row-Crop Utility'],
  OMR28875: ['3010', 'I0', '01SEP1960', 'Row-Crop Utility LP-Gas'],
  OMR34406: ['3020', 'E4', 'E4', 'Row-Crop / Standard / Hi-Crop'],
  OMR34407: ['3020', 'K3', 'K3', 'Row-Crop Utility / Grove / Orchard'],
  OMR34410: ['4020', 'L3', 'L3', ''],
  OMR41754: ['4020', 'E9', 'E9', ''],
  OMR46934: ['4020', 'L9', 'L9', ''],
  OMR48273: ['4020', 'H1', 'H1', ''],
  OMLVU17927: ['4120 4320 4520 4720', 'J7', 'J7', '北美版'],
  OMLVU19002: ['4320 4520 4720', 'J7', 'J7', '欧洲版'],
} as const;
type Book = keyof typeof editions;
const topics = {
  interval: ['发动机离合器踏板自由行程', /^(?:发动机)?离合器(?:踏板)?(?:自由行程|空行程)?(?:隔?多久(?:检查|查|保养)(?:一次)?|多少小时(?:查|检查|保养)(?:一次)?|检查周期|复查间隔)$/],
  travel: ['离合器踏板自由行程', /^(?:发动机)?离合器(?:踏板)?(?:自由行程|空行程)$/],
  spark: ['火花塞间隙', /^火花塞(?:电极)?间隙$/],
  power: ['动力输出轴转速', /^(?:额定)?(?:动力输出轴|PTO)(?:到|达到)?(?:额定)?转速(?:表)?(?:时)?(?:对应)?(?:的)?(?:发动机(?:应当|应该|要|需|转速)?)?$/],
  capacity: ['发动机排量', /^(?:发动机)?排(?:气)?量$/],
  contact: ['分电器触点间隙', /^分电器(?:断电器?)?触点间隙$/],
  cooling: ['冷却系统容量', /^(?:冷却系统|冷却液|防冻液)(?:容量|容积|用量)?$/],
} as const;
type Topic = keyof typeof topics;
type Details = { model: string; wrongUnit: boolean; topic: Topic; book?: Book; issue?: string; market?: string; fuel?: string; cab?: string };

function subject(text: string, model: string): Details | undefined {
  const options: Topic[] = model === '3010' ? ['interval', 'travel', 'spark'] :
    model === '3020' ? ['power'] : model === '4020' ? ['capacity', 'contact'] : /^(41|43|45|47)20$/.test(model) ? ['cooling'] : [];
  if (!options.length || text.length > 144) return;
  // Strip only complete selectors. Negation, symptoms, procedures, another
  // model or a proposed value leave unmatched text and cannot trigger a spec.
  let q = text.normalize('NFKC').toUpperCase().trim().replace(/[?。!]+$/, '');
  const id = q.match(/(OM(?:R|LVU)\d{5})(?:\s*(?:版次)?([A-Z]\d)(?!\d))?/);
  if (id && !Object.hasOwn(editions, id[1])) return;
  const book = id?.[1] as Book | undefined;
  if (id) q = q.replace(id[0], '');
  q = q.replace(/\s+/g, '');
  const market = q.match(/欧洲版|北美版/)?.[0];
  const cab = q.match(/(?:没有|不带|没|无|带有?|有)驾驶室/)?.[0];
  const fuel = q.match(/柴油|汽油|液化(?:石油)?气|LP-?GAS/)?.[0];
  if (options[0] === 'cooling' ? fuel : market || cab) return;
  q = q.replace(market ?? '', '').replace(cab ?? '', '').replace(fuel ?? '', '').replace(model, '')
    .replace(/请问|帮我查一下|帮我查查|约翰迪尔|迪尔|JD|我这辆车?|我这台车?|我这车|我的|这台车?|这辆车?|这?拖拉机|号?手册里?|随车|按|版|的|[,、]/g, '')
    .replace(/^(?:是|为)/, '').replace(/(?:应该|应当)?(?:是|为|有|要)?(?:多少(?:英寸|升|转|转\/分|立方英寸)?|多大|怎么查|是多少|啥|什么)?(?:啊|呢|呀)?$/, '');
  const topic = options.find(name => topics[name][1].test(q));
  if (!topic || topic === 'power' && fuel) return;
  const wrongUnit =
      /多少升/.test(text) && topic !== 'cooling' || /多少转/.test(text) && topic !== 'power' ||
      /多少立方英寸/.test(text) && topic !== 'capacity' ||
      /多少英寸/.test(text) && !['travel', 'spark', 'contact'].includes(topic);
  return { model, topic, wrongUnit, book, issue: id?.[2], market, fuel, cab: cab && (/^(?:没|不带|无)/.test(cab) ? '无' : '带') };
}

function compatible(d: Details) {
  if (!d.book || d.wrongUnit) return false;
  const [models, issue, , variant] = editions[d.book];
  if (!models.split(' ').includes(d.model) || d.issue && d.issue !== issue || d.market && d.market !== variant) return false;
  if (d.fuel === '柴油' && (d.model === '3010' || d.topic === 'contact')) return false;
  if (d.fuel && d.model === '3010' && (d.fuel === '汽油') !== (d.book === 'OMR28874')) return false;
  return true;
}

const bookPrompt = '随车手册封面上 OM 开头的编号和版次怎么写？';
const cabPrompt = '这台车带驾驶室吗？';
function prompt(d: Details) {
  if (!d.book) return bookPrompt;
  if (compatible(d) && d.topic === 'cooling' && !d.cab) return cabPrompt;
}

// A follow-up may fill exactly the field just requested. Never extract an
// edition, configuration or model from an assistant's list of examples.
export function editionInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { question: string; query: string; reply?: undefined } | { reply: DiagnosticReply; question?: undefined; query?: undefined } | undefined {
  const model = scope.model?.trim();
  if (model && /^ME30[04]$/i.test(model) && canonicalBrand(scope.brand) === '东方红' && !scope.engineModel) {
    return compactPumpInquiry(history, model.toUpperCase());
  }
  if (model?.toUpperCase() === '2025R') return compactPowerInquiry(history, scope);
  if (model && /^M7040(?:SUD?)?$/i.test(model)) return kubotaInquiry(history, scope);
  if (!model || !/^(?:3010|3020|4020|4120|4320|4520|4720)$/.test(model) || canonicalBrand(scope.brand) !== '约翰迪尔') return;
  let start = history.length - 1;
  while (start >= 2 && history.length - start < 5 && history[start - 1].role === 'assistant' &&
      (history[start - 1].content.includes(bookPrompt) || history[start - 1].content.includes(cabPrompt))) start -= 2;
  if (start < 0 || history[start].role !== 'user') return;
  let question = history[start].content;
  const initial = subject(question, model);
  if (!initial) return;
  let d = initial;
  const label = model + ' ' + topics[d.topic][0];
  const reply = (message: string, field?: string) => {
    const answer: DiagnosticReply = {
      topic: label, understanding: label + '。' + message, supportLevel: 'none',
      causes: [], questions: field ? [{ text: field, ...(field === cabPrompt ? { options: ['带驾驶室', '无驾驶室'] } : {}) }] : [],
      suggestions: [], sourceNote: '待核对随车手册和配置。',
    };
    return { reply: answer };
  };
  for (let i = start + 2; i < history.length; i += 2) {
    const field = prompt(d);
    const previous = history[i - 1].content;
    if (!field || !previous.includes(label) || !previous.includes(field) || history[i].role !== 'user') return;
    const v = history[i].content.normalize('NFKC').trim().toUpperCase().replace(/^补充[:：]?\s*/, '').replace(/[?。!]+$/, '');
    if (/^(?:不清楚|不知道|不确定|没带手册|手边没有|没看清|看不清)$/.test(v)) {
      return reply('先保留这个问题。之后提供随车手册封面或相应参数页的照片即可，不用启动或拆车。');
    }
    const match = field === bookPrompt ? v.match(/^(?:手册(?:编号)?)?(?:写着|是)?\s*(OM(?:R|LVU)\d{5})(?:\s*[,，-]?\s*(?:版次)?([A-Z]\d))?$/) :
      v.match(/^((?:带|有|带有|不带|无|没|没有)(?:驾驶室)?)$/);
    if (!match) return;
    const val = field === bookPrompt ? [match[1], match[2]].filter(Boolean).join(' ') :
      /^(?:不带|没|无)/.test(match[1]) ? '无驾驶室' : '带驾驶室';
    question = val + ' ' + question;
    const next = subject(question, model);
    if (!next || next.topic !== initial.topic) return;
    d = next;
  }
  if (d.wrongUnit) return reply('所问单位和这个参数不相符，请确认要查的项目和单位。');
  const ask = prompt(d);
  if (ask === bookPrompt) {
    const reason = d.topic === 'power' ? '相同的输出轴转速，在不同版手册里对应的发动机转速不同。' :
      d.topic === 'cooling' ? '北美版和欧洲版的带驾驶室数据有差别。' :
      d.model === '4020' ? '不同印次的参数有差别，还要核对燃料类型和整机序列号。' :
      '普通版和 LP-Gas 版的参数有差别，不能只看型号。';
    return reply(reason, ask);
  }
  if (ask === cabPrompt) return reply('手册按有无驾驶室分列容量。', ask);
  if (!compatible(d)) return reply('你给出的手册、版次或配置与这项参数的适用范围不一致，请核对封面和车型。');
  // A coolant synonym alone ranks overheating warnings ahead of the
  // capacity row. Expand only a parsed spec and keep the user's question.
  question = question.replace(/(OM(?:R|LVU)\d{5})([A-Z]\d)(?!\d)/i, '$1 $2');
  const query = d.topic === 'cooling' ? question.replace(/(?:冷却液|防冻液|冷却系统)(?:容量|容积|用量)?/, '冷却系统容量') : question;
  return { question, query };
}


// Never select an entire maintenance paragraph for an isolated dimension.
// Require one complete clause including its units and keep its conditions.
function field(d: Details, body: string) {
  const one = (pattern: RegExp) => {
    const matches = [...body.matchAll(pattern)];
    return matches.length === 1 ? matches[0] : undefined;
  };
  switch (d.topic) {
    case 'interval': {
      const clause = one(/每 (\d+) 小时或自由行程似过大时检查调整（如必要）。$/g);
      if (clause) return '发动机离合器每 ' + clause[1] + ' 小时检查一次。若踏板自由行程疑似过大，也要提前检查，必要时调整。';
      break;
    }
    case 'travel': {
      const clause = one(/手油门置 (\d+) 转\/分位（第 \d+ 页）；量踏板开始脱开离合器前行程；离合器踏板自由行程应为 (\d+(?:\/\d+)?) 英寸。$/g);
      if (clause) return '发动机离合器踏板自由行程应为 ' + clause[2] + ' 英寸，量到离合器开始脱开为止。手册的测量条件是手油门在 ' + clause[1] + ' 转/分位置。';
      break;
    }
    case 'spark': {
      const clause = one(/用线规调火花塞间隙至 (0\.\d+) 英寸，只弯接地电极(?=[；。])/g);
      if (clause) return '火花塞间隙为 ' + clause[1] + ' 英寸，手册指定用线规检查。';
      break;
    }
    case 'power':
      return one(/^动力输出轴转速（发动机 \d+ 转\/分时）：前 PTO \d+ 转\/分；双速后 PTO \d+ 或 \d+ 转\/分；单速后 PTO \d+ 转\/分。$/g)?.[0];
    case 'capacity': {
      const v = one(/排量柴油为 (\d+) 立方英寸，汽油与 LP-Gas 为 (\d+) 立方英寸。$/g);
      if (v) return d.fuel === '柴油' ? '柴油发动机排量为 ' + v[1] + ' 立方英寸。' :
        d.fuel ? '汽油与 LP-Gas 发动机排量为 ' + v[2] + ' 立方英寸。' : '发动机' + v[0];
      break;
    }
    case 'contact': {
      const clause = one(/分电器触点间隙汽油与 LP-Gas 均为 (0\.\d+) 英寸(?=[；。])/g);
      if (clause) return '汽油与 LP-Gas 版的分电器触点间隙均为 ' + clause[1] + ' 英寸。';
      break;
    }
    case 'cooling': {
      const capacity = one(/冷却系统（无驾驶室拖拉机）(\d+(?:\.\d+)? 升（[\d.]+ 加仑）)[；，]冷却系统（带驾驶室拖拉机）(\d+(?:\.\d+)? 升（[\d.]+ 加仑）)(?=[；。])/g);
      if (capacity && d.cab) return d.cab + '驾驶室的冷却系统容量为 ' + capacity[d.cab === '无' ? 1 : 2] + '。';
    }
  }
}

export function editionField(question: string, scope: ResolvedScope) {
  if (scope.brand !== '约翰迪尔' || scope.models.length !== 1 || scope.manualNumbers?.length !== 1 ||
      scope.ambiguous || scope.identityConflict || scope.nonEnglishManual) return;
  if (scope.models[0].toUpperCase() === '2025R') return compactPowerField(question, scope);
  const d = subject(question, scope.models[0]);
  if (!d?.book || !compatible(d) || d.book !== scope.manualNumbers[0]) return;
  const book = d.book;
  const [, issue, version, variant] = editions[book];
  if (scope.manualIssues?.some(tag => tag !== issue)) return;
  return (row: KnowledgeChunk) => {
    if (!row.entryId?.startsWith('KB-JD-') || !row.entryId.includes('-' + book + '-') ||
        !row.sourceId?.startsWith('SRC-JD-') || !row.sourceId.endsWith('-' + book) ||
        !row.models?.includes(d.model) || !row.version?.startsWith(book + '，' + version + '，') ||
        !row.scopeBoundary?.includes('手册 ' + book + '，') || !row.pages?.pdf ||
        !['操作/维护知识', '机型资料'].includes(row.entryType ?? '')) return;
    const data = [...row.text.matchAll(/^- 资料内容：([^\r\n]+)$/gm)];
    if (data.length !== 1 || /待核实|待核验|未确认|待确认|冲突|有误|存疑/.test(row.text)) return;
    const fact = field(d, data[0][1]);
    if (!fact) return;
    const page = row.locator?.match(/PDF物理第(\d+)页/)?.[1];
    if (!page || row.pages.pdf !== page) return;
    const printed = row.locator?.match(/印刷页([^；。\n]+)/)?.[1];
    const citation = [d.model, book + ' ' + issue, variant, 'PDF 第 ' + page + ' 页' +
      (printed ? '（印刷页 ' + printed + '）' : '')].filter(Boolean).join(' · ');
    return { fact, citation };
  };
}
