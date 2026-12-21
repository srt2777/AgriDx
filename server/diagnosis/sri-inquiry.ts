import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, manualNumbersIn, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { sriSpeedSubjects, sriTransmission } from '../knowledge/sri-speed';

const fields = {
  gear: { text: '你想查前进还是倒车，挡位前面还有哪个字母？按已有标记说就行，比如 A1、BR2。' },
  mode: { text: '查平时用的常规挡，还是另配的爬行挡？', options: ['常规挡', '爬行挡', '不清楚'] },
  transmission: { text: '资料上变速箱全名怎么写？如果有 PLUS 或 EcoShift，也一起告诉我。' },
  rating: { text: '这台车资料写的是哪个速度版本？用设计速度就行，不用开车试。', options: ['30 km/h 版', '40 km/h 版', '50 km/h 版', '不清楚'] },
  count: { text: '配置表的前进和倒车挡数写的是哪一组？', options: ['16/16', '20/20', '24/24', '不清楚'] },
  book: { text: '随车说明书封面上，OM 开头的编号和 ISSUE 后的版次怎么写？' },
  factory: { text: '出厂时有没有配爬行变速箱？即使查常规挡，出厂配置不同也分两张表。', options: ['出厂配爬行变速箱', '出厂未配爬行变速箱', '不清楚'] },
  sri: { text: '轮胎组合表里，SRI 那一栏写了多少毫米？只看已有记录，不用量轮胎。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof fields;
type Details = Partial<Record<Step, string>>;
type Intake = { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined };
const splitByFactory = /^OMAL(?:226005|226045|225932|225902|226029|229676|225926|229717|226282) /;
const supported = /^OMAL(?:226005|22604[59]|226089|2259(?:02|32|60|66)|219396|217682|226029|229676|225926|229725|225969|229717|229766|218252|219392|226282|229749)$/;
const compact = (text: string) => text.normalize('NFKC').toUpperCase().replace(/\s/g, '').replace(/[。?！!]+$/g, '');
const digit = (n: string) => n.replace(/[一二三四五六七八](?=[档挡]|$)/g, c => String('一二三四五六七八'.indexOf(c) + 1));
const gearRow = /^([A-F])(?:区段|区|组|段|范围)?(?:那个|的)?(R?[1-8])(?:档|挡)?$/;

function next(d: Details): Step | undefined {
  const order: Step[] = ['gear', 'mode', 'transmission', 'rating', 'count', 'book'];
  if (d.book && splitByFactory.test(d.book) && d.rating === '40 km/h 版' && d.count === '24/24' &&
    /^(?:POWRQUAD|AUTOQUAD)PLUS$/.test(d.transmission ?? '')) order.push('factory');
  order.push('sri');
  return order.find(step => !d[step]);
}

function parse(step: Step, raw: string, ordinal?: string) {
  const value = raw.replace(/^(?:就是|是|写的是|写着|标的是|那个|就那个)+/, '');
  switch (step) {
    case 'gear': {
      const row = gearRow.exec(digit(value));
      if (row && (!ordinal || row[2] === ordinal)) return row[1] + row[2] + ' 挡';
      break;
    }
    case 'mode':
      if (/^(?:常规|普通|标准)[挡档]$/.test(value)) return '常规挡';
      if (/^爬行[档挡]$/.test(value)) return '爬行挡';
      break;
    case 'transmission': if (sriTransmission(value)) return value; break;
    case 'rating': {
      const m = /^(30|40|50)(?:KM\/H|公里(?:每小时)?|千米每小时)?版?$/.exec(value);
      if (m) return m[1] + ' km/h 版';
      break;
    }
    case 'count': if (/^(16|20|24)\/\1$/.test(value)) return value; break;
    case 'book': {
      const m = /^(OMAL\d{6})(?:ISSUE|版次)?([A-Z]\d{1,2})$/.exec(value);
      if (m && supported.test(m[1])) return m[1] + ' ' + m[2];
      break;
    }
    case 'factory':
      if (/^出厂(?:配|未配)爬行变速箱$/.test(value)) return value;
      break;
    case 'sri': {
      const m = /^(?:SRI)?(\d{3,4})(?:MM|毫米)?$/.exec(value);
      if (m) return 'SRI ' + m[1] + ' mm';
    }
  }
}

/** This is a printed value lookup. Facts come from the current user's
 * replies. The previous prompt identifies only which field the reply fills. */
export function sriInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext): Intake | undefined {
  const model = scope.model?.trim().toUpperCase();
  if (!model || canonicalBrand(scope.brand) !== '约翰迪尔' || scope.faultCodes?.length || scope.engineModel) return;
  const hasTables = /^6(?:(?:110|120|130|135|145|155|175|195)[MR]|215R|(?:095|105|115)[MR]C|(?:125|140|210)M|155MH)$/.test(model);
  if (!hasTables && !/^6\d{3}[MR](?:C|H)?$/.test(model)) return;
  const label = model + ' 挡位车速';
  let start = history.length - 1;
  while (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user' && history.length - start < 17) start -= 2;
  if (start < 0) return;
  const original = history[start].content;
  if (!/跑|走|车速|速度|时速|表速|挡速|几码/.test(original)) return;
  const reply = (text: string, step?: Step): Intake => ({
    reply: { topic: label, understanding: label + '。' + text, supportLevel: 'none', causes: [], suggestions: [],
      questions: step ? [fields[step]] : [], sourceNote: '按你提供的信息核对。' },
  });
  const stop = () => reply('先不猜具体速度。留着已有的挡位和配置记录，之后补上缺的字段就能继续核对，不用试车。');
  if (sriSpeedSubjects(original).size === 3) {
    const books = manualNumbersIn(original);
    if (books.length > 1 || books.length && !supported.test(books[0])) return;
    // A complete request for an indexed table on a different machine
    // must not fall through to a guessed numeric answer.
    if (!hasTables) {
      if (books.length === 1 && start === history.length - 1) {
        return reply('这本手册的已核验车速表没有覆盖当前机型。请核对机身型号和随车手册封面编号。');
      }
      return;
    }
    const given = resolveScope(original, scope);
    if (given.identityConflict || given.ambiguous || given.nonEnglishManual ||
        given.models.length !== 1 || given.models[0] !== model.toLowerCase()) return;
    if (books.length === 1 && given.manualIssues?.length === 1 && start === history.length - 1) return { question: original };
    if (given.manualIssues?.length) return;
    if (start === history.length - 1) return reply('挡位和配置已记下，还需确认随车版本。', 'book');
    if (start !== history.length - 3 || !history[start + 1].content.includes(fields.book.text)) return;
    const last = compact(history.at(-1)!.content);
    if (/^(?:不清楚|不知道|没带|没有手册)$/.test(last)) return stop();
    const book = parse('book', last);
    if (book && (!books.length || book.startsWith(books[0] + ' '))) return { question: '随车手册 ' + book + '。' + original };
    return;
  }
  if (!hasTables) return;
  const first = digit(compact(original).replace(/[,、]/g, '')
    .replace(/^(?:麻烦|我想问一下|我想问问|我想|请问|我就是想问一下|想问下|帮我|看下|查查|查一下|就那个|那个|就是|我这|我的|我家|这台|辆|台|车子?|拖拉机|迪尔|约翰迪尔|JD)+/, '')
    .replace(new RegExp('^' + model), '').replace(/^(?:这个|那个|的|车|拖拉机)+/, ''));
  const match = /^(常规|普通|爬行)?((?:[A-F](?:区|段|组|范围)?)?R?[1-8])?[挡档](?:一般|大概|正常|理论上|到底|能|可以|是|的|下|车速|速度|时速)*(?:跑多快|走多快|能跑多少|跑多少|走多少|跑几码|车速多少|多少)(?:公里|码|啊|呀|呢|来着)?$/.exec(first);
  if (!match) return;
  const d: Details = {};
  const ordinal = match[2] && /^R?[1-8]$/.test(match[2]) ? match[2] : undefined;
  if (match[2] && !ordinal) d.gear = parse('gear', match[2]);
  if (match[1]) d.mode = parse('mode', match[1] + '挡');
  for (let i = start + 2; i < history.length; i += 2) {
    const step = next(d);
    if (!step || !history[i - 1].content.includes(fields[step].text) || /\d\s+\d/.test(history[i].content.normalize('NFKC'))) return;
    let value = compact(history[i].content);
    const field: DiagnosticReply['questions'][number] = fields[step];
    if (value.startsWith('补充:') && field.options?.some(o => compact(o) === value.slice(3))) value = value.slice(3);
    if (/^(?:不知道|没看清|不太清楚|不清楚|没记住|看不清|没有记录|没带手册|算了|先跳过)$/.test(value)) return stop();
    for (const part of value.split(/[,、;。]/)) {
      const key = next(d);
      if (!key) return;
      const field = parse(key, part, ordinal);
      if (!field) return;
      d[key] = field;
    }
  }
  const step = next(d);
  if (step) {
    const remembered = [d.mode, d.gear ?? (ordinal && ordinal + ' 挡'), d.transmission, d.rating, d.count, d.book, d.factory].filter(Boolean);
    return reply((remembered.length ? '已记下' + remembered.join('、') + '。' : '') +
      (step === 'gear' ? '同一挡号在不同区段的车速不同。' : ''), step);
  }
  const question = '随车手册 ' + d.book + '。' + d.transmission + ' ' + d.rating + ' ' + d.count +
    '，' + (d.factory ? d.factory + '，' : '') + d.sri + '，' + d.mode + ' ' + d.gear + '，理论车速是多少？';
  if (!sriSpeedSubjects(question).size) return reply('爬行挡与出厂配置对不上，请核对原有配置记录。');
  return { question };
}
