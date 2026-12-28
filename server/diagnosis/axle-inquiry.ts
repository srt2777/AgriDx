import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { archiveModelKey, canonicalBrand, manualNumbersIn, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { axleMarketConflict, axleBook, axleNeedsGrade, axleNeedsSerial, axleSubjects, listedAxleModels, readAxleFields } from '../knowledge/axle-chart';

const prompts = {
  side: { text: '要查前轮还是后轮？', options: ['前轮', '后轮', '不清楚'] },
  size: { text: '胎侧的完整规格怎么写？请保留 IF、VF 或 LSW 等前缀和斜杠。' },
  mount: { text: '同一侧装了几条轮胎？', options: ['单胎', '双胎', '三联胎', '不清楚'] },
  index: { text: '胎侧的载荷指数（LI）是多少？请抄下三位数和紧跟的速度符号。' },
  speed: { text: '载荷指数后面是哪个速度符号？请按胎侧标记填写。' },
  kg: { text: '这根车桥的实测轴荷是多少？请带上 kg 或公斤，不能用整车或单个车轮的重量代替。' },
  book: { text: '随车手册封面是哪一版？请抄下市场、OM 开头的编号和版本或 ISSUE 后的印次。' },
  serial: { text: '已有记录里的六位整机序列号是多少？请保留开头的零，不用发整张铭牌。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof prompts;
type Intake = { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined };
const unknown = /^(?:不(?:太)?清楚|不知道|不确定|没(?:有|看清|带手册)|看不清|记不清|没有记录|没有照片|跳过|算了)$/;

function detail(key: Step, value: string, load: boolean) {
  const s = value.normalize('NFKC').replace(/[\s。?!]+/g, '').toUpperCase();
  if (key === 'side') return /^(?:前|前轮|前胎|前面|前边)$/.test(s) ? '前轮' :
    /^(?:后|后轮|后胎|后面|后边)$/.test(s) ? '后轮' : undefined;
  if (key === 'size' && /^(?:(?:IF|VF)?\d{3}|LSW\d{4})\/\d{2,3}R\d{2}$/.test(s)) return s;
  if (key === 'mount') {
    if (/^(?:单胎|一条|1条)$/.test(s)) return '单胎';
    if (/^(?:双胎|两条|2条)$/.test(s)) return '双胎';
    if (/^(?:三联胎|三条|3条)$/.test(s)) return '三联胎';
  }
  if (key === 'index') {
    const hit = /^(?:(?:载荷指数|负荷指数|载重指数|LI)[:=]?)?(\d{3})(?:[,、]?(?:速度级别|速度等级)?(A8|B|D))?$/.exec(s);
    if (hit) return '载荷指数' + hit[1] + (!load && hit[2] ? '，速度级别' + hit[2] : '');
  }
  if (key === 'speed' && /^(?:A8|B|D)$/.test(s)) return '速度级别' + s;
  if (key === 'kg') {
    const hit = /^(?:(?:实测)?(?:整桥)?轴荷[:=]?)?(\d{4,5})(?:KG|千克|公斤)$/.exec(s);
    if (hit) return '实测轴荷' + hit[1] + 'kg';
  }
  if (key === 'serial') {
    const hit = /^(?:(?:整机)?序列号[:=]?)?(\d{6})$/.exec(s);
    if (hit) return '整机序列号' + hit[1];
  }
  if (key === 'book') {
    const hit = /^(?:随车)?(?:手册)?(北美版|欧洲版|英文出口版|简体中文出口版|中文出口版|中国版)?[,]?(OM[A-Z]+\d{5,6})[,/-]?(?:ISSUE|印次|版次)?[:=]?([A-Z]\d{1,2})$/.exec(s);
    if (hit && axleBook.test(hit[2])) return '随车手册 ' + hit[2] + ' ' + hit[3] + '，' + (hit[1] ?? '');
  }
}

/** Replay only our own explicit intake prompts. A conflicting response,
 * new vehicle, symptom or new operating condition leaves the normal route
 * intact. Never use the manual's serial threshold as the machine serial. */
export function axleInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext): Intake | undefined {
  const model = scope.model && archiveModelKey(scope.model);
  if (!model || !listedAxleModels.has(model.toUpperCase()) && !/^(?:7r(?:210|230|250|270|290|310|330|350)|8r(?:230|250|280|310|340|370|410)|7(?:210|230|250|270|290|310)r|8(?:245|270|295|320|335|345|370|400)r)$/.test(model) ||
      canonicalBrand(scope.brand) !== '约翰迪尔' || scope.faultCodes?.length || scope.engineModel) return;
  const label = model.toUpperCase() + ' 轮胎查表';
  let start = history.length - 1;
  while (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user' && history.length - start < 17) start -= 2;
  if (start < 0) return;
  const reply = (text: string, step?: Step): Intake => ({
    reply: { topic: label, understanding: label + '。' + text, supportLevel: 'none', causes: [], suggestions: [],
      questions: step ? [prompts[step]] : [], sourceNote: '按你提供的车辆信息核对。' },
  });
  const original = history[start].content.normalize('NFKC');
  if (!/胎压|充气压力|轮胎压力|打几个气|打多少气|每(?:一?条|个)?(?:轮胎|胎)|单条轮胎/.test(original)) return;
  // A blank field in a pasted checklist is a missing answer. Only drop a
  // complete empty field, never a partial number, a range or a second label.
  const blank = /(^|[,;、])\s*整机序列号\s*[:=]?\s*(?:暂时)?(?:不知道|不清楚|未知|没填)?\s*(?=[,;、]|$)/;
  const input = original.match(/序列号/g)?.length === 1 ? original.replace(blank, '$1') : original;
  let question = input.replace(/(?:该|一般|要)?打(?:几个|多少)气/, '基准胎压是多少')
    .replace(/^(?:我这(?:个|台)?|请问一下|我想问一下|麻烦问下|就是那个|那个)+/, '');
  // A stated unknown is a request for clarification. Only consume a
  // complete field in this intake. A second value, range or qualifier
  // must never turn a conflicted estimate into an exact table lookup.
  const unknownAxle = /(^|[,;、])\s*(?:实测)?(?:整桥)?轴荷\s*[:=]?\s*(?:暂时|还)?(?:不清楚?|不知道|未知|不确定|没称过?|没量过?|没测过?|没有记录)\s*(?=[,;、。?!]|$)/;
  if (unknownAxle.test(question)) {
    const pending = question.replace(unknownAxle, '$1');
    const fields = readAxleFields(pending);
    if (fields?.type !== 'pressure' || fields.kg) return;
    question = pending;
  }
  for (let i = start; i < history.length; i += 2) {
    const f = readAxleFields(question);
    if (!f?.type) return;
    const where = resolveScope(question, scope);
    const books = manualNumbersIn(question);
    if (where.ambiguous || where.identityConflict || where.models.length !== 1 ||
        where.models[0] !== model || books.length > 1 || books.some(book => !axleBook.test(book)) ||
        (where.manualIssues?.length ?? 0) > 1) return;
    if (axleMarketConflict(books[0], where)) {
      if (i !== history.length - 1 || books.length !== 1) return;
      return reply('手册 ' + books[0] + ' 与所填市场或语言不符。请核对封面上的市场、语种和印次，再按本车随车手册查胎压。');
    }
    if (f.side === '前' && f.mount === '三联胎') {
      if (i !== history.length - 1) return;
      return reply('当前收录的三联胎表值只适用于后轮。请核对前后轮和同一侧轮胎数量，前轮不能套用后轮的表值。');
    }
    const load = f.type === 'load';
    const step: Step | undefined = !load && !f.side ? 'side' : !load && !f.size ? 'size' : !f.mount ? 'mount' :
      !f.index ? 'index' : !load && !f.speed && axleNeedsGrade(books[0], f) ? 'speed' : !load && !f.kg ? 'kg' :
        !books.length || !where.manualIssues?.length ? 'book' : !where.machineSerial && axleNeedsSerial(books[0]) ? 'serial' : undefined;
    if (!step) {
      if (i !== history.length - 1 || !axleSubjects(question).size) return;
      return { question: /多少|多重|多大|几公斤|几千克|查表/.test(question) ? question : question + '，查表是多少？' };
    }
    if (i === history.length - 1) return reply(i === start ? (load ?
      '每胎最大载荷按厂家规定的最高额定胎压查，整桥限载另核。' :
      '先查原表基准胎压。作业修正和实车限载还要另外核对。') : '已记下，接着核对下一项。', step);
    if (history[i + 1].role !== 'assistant' || !history[i + 1].content.includes(prompts[step].text)) return;
    const raw = history[i + 2].content;
    if (unknown.test(raw.trim())) return reply('先保留已有记录。缺少这项条件时，不能套用邻近档位或其他版本的数值。');
    const part = detail(step, raw, load);
    if (!part) return;
    if (step === 'book' && books.length) {
      if (!part.includes(books[0]) || where.manualIssues?.length) return;
      question = question.replace(books[0], '');
    }
    question += '，' + part;
  }
}
