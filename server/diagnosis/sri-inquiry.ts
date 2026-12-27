import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { sixCylinderSpeedBook } from '../knowledge/sri-engines';
import { validManualIssue } from '../knowledge/manual-issue';
import { archiveModelKey, canonicalBrand, manualNumbersIn, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { sriSpeedSubjects, sriTransmission } from '../knowledge/sri-speed';

const fields = {
  gear: { text: '你想查前进还是倒车，挡位前面还有哪个字母？按已有标记说就行，比如 A1、BR2。' },
  mode: { text: '查平时用的常规挡，还是另配的爬行挡？', options: ['常规挡', '爬行挡', '不清楚'] },
  transmission: { text: '资料上变速箱全名怎么写？如果有 PLUS 或 EcoShift，也一起告诉我。' },
  rating: { text: '这台车资料写的是哪个速度版本？用设计速度就行，不用开车试。', options: ['30 km/h 版', '40 km/h 版', '50 km/h 版', '不清楚'] },
  count: { text: '配置表的前进和倒车挡数写的是哪一组？', options: ['16/16', '20/20', '24/24', '不清楚'] },
  book: { text: '随车说明书封面上，OM 开头的编号和版次怎么写？有 ISSUE 就看后面的代号，印日期就照封面写。' },
  coverIssue: { text: '请看这本随车手册封面，ISSUE 后面的代号是什么？目录标记不能确定印次。' },
  coverDate: { text: '请看随车手册封面，把带四位年份的完整日期发给我。只看目录里的两位年份还不能确定版次。' },
  installation: { text: '这台车的爬行变速箱是出厂就有，还是后来装的？两种配置的车速表不同。', options: ['出厂配爬行变速箱', '后装爬行变速箱', '不清楚'] },
  factory: { text: '出厂时有没有配爬行变速箱？即使查常规挡，出厂配置不同也分两张表。', options: ['出厂配爬行变速箱', '出厂未配爬行变速箱', '不清楚'] },
  sri: { text: '轮胎组合表里，SRI 那一栏写了多少毫米？只看已有记录，不用量轮胎。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof fields;
type Details = Partial<Record<Step, string>>;
type Intake = { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined };
const splitByFactory = /^OMAL(?:226005|226045|225932|225902|226029|229676|225926|229717|226282) /;
// These MX charts distinguish factory fitment even for regular gears.
// The handover question about a later installation is a different axis.
const mxFactoryBook = /^OMAL234(?:790|820|828) /;
const datedCovers = new Map([
  ['OMAL243791', '10JUL2026'], ['OMAL243722', '10JUL2026'], ['OMAL243816', '10JUL2026'],
  ['OMAL243767', '10JUL2026'], ['OMAL243731', '10JUL2026'], ['OMAL243692', '10JUL2026'],
  ['OMAL243877', '03JUL2026'], ['OMAL243842', '30JUN2026'],
  ['OMAL234790', '07AUG2026'], ['OMAL234820', '07AUG2026'], ['OMAL234828', '07AUG2026'],
  ['OMAL234641', '07AUG2026'], ['OMAL234699', '07AUG2026'],
]);
// The catalogue identifies the download. It is not the ISSUE on the
// cover. Ask for the latter and keep the question intact.
const catalogOnly = new Map([
  ['OMETN78900', 'F4'], ['OMAL213186', 'L5'], ['OMAL213190', 'F4'],
  ['OMAL219616', 'D0'], ['OMAL219652', 'D0'], ['OMAL232873', '01OCT25'],
  ['OMAL213150', 'L5'], ['OMAL212524', 'K3'], ['OMAL212532', 'K3'], ['OMAL216276', 'J3'],
]);
function catalogHint(text: string) {
  const hit = /\b(OMAL\d{6}|OMETN\d{5})\s*(?:ISSUE\s*)?([A-Z]\d{1,2}|\d{2}[A-Z]{3}\d{2})\b/i.exec(text);
  return hit && catalogOnly.get(hit[1].toUpperCase()) === hit[2].toUpperCase() ? hit : undefined;
}
const needsIssue = /^OMAL(?:219616|219652|232873|2131(?:26|50|58)|2125(?:00|24|32)|2228(?:27|51)|2162(?:52|76))$/;
const shortIssue = /\b(OMAL\d{6}|OMETN\d{5})\s+(?:ISSUE\s+)?(\d{2}[A-Z]{3}\d{2})\b/i;
function catalogDate(book: string, issue: string) {
  return datedCovers.get(book.toUpperCase())?.replace(/20(\d{2})$/, '$1') === issue.toUpperCase();
}
const alBooks = /^OMAL(?:226005|22604[59]|226089|2259(?:02|32|60|66)|219396|217682|226029|229676|225926|229725|225969|229717|229766|218252|219392|226282|229749|219616|219652|232873|2131(?:26|50|58)|2125(?:00|24|32)|2228(?:27|51)|2162(?:52|76))$/;
const supported = (book: string) => alBooks.test(book) || sixCylinderSpeedBook.test(book);
const compact = (text: string) => text.normalize('NFKC').toUpperCase().replace(/\s/g, '').replace(/[。?！!]+$/g, '');
const digit = (n: string) => n.replace(/[一二三四五六七八](?=[档挡]|$)/g, c => String('一二三四五六七八'.indexOf(c) + 1));
const gearRow = /^([A-F])(?:区段|区|组|段|范围)?(?:那个|的)?(R?[1-8]|R)(?:档|挡)?$/;

function countPrompt(d: Details) {
  return d.transmission === 'SYNCROPLUS' ? { text: fields.count.text, options: ['12/4', '不清楚'] } : fields.count;
}

function next(d: Details): Step | undefined {
  const order: Step[] = ['gear', 'mode', 'transmission', 'rating', 'count', 'book'];
  if (d.book && d.rating === '40 km/h 版' && d.count === '24/24' &&
    /^(?:POWRQUAD|AUTOQUAD)PLUS$/.test(d.transmission ?? '')) {
    if (splitByFactory.test(d.book) || mxFactoryBook.test(d.book) && d.transmission === 'AUTOQUADPLUS') order.push('factory');
    else if (d.book.startsWith('OMAL243') && datedCovers.has(d.book.split(' ')[0]) &&
        !d.book.startsWith('OMAL243842 ')) order.push('installation');
  }
  if (d.book?.startsWith('OMAL232873 ') && d.transmission === 'POWRQUAD' &&
      d.rating === '40 km/h 版' && d.count === '24/24') order.push('factory');
  order.push('sri');
  return order.find(step => !d[step]);
}

function parseBook(value: string) {
  const m = /^(OMAL\d{6}|OMETN\d{5})(?:ISSUE|版次)?([A-Z]\d{1,2}|\d{2}[A-Z]{3}20\d{2})$/.exec(value);
  if (!m || !validManualIssue(m[2])) return;
  if (datedCovers.get(m[1]) === m[2] || supported(m[1]) && m[2].length < 4) return m[1] + ' ' + m[2];
}

function readCoverIssue(book: string, text: string) {
  if (brokenNumbers(text) || /(?<![A-Z])[A-Z]\s+\d/i.test(text.normalize('NFKC'))) return;
  const issue = compact(text).replace(/^(?:封面是|写的是|是)/, '');
  const value = parseBook(/^OM(?:AL|ETN)/.test(issue) ? issue : book + issue);
  if (value?.startsWith(book + ' ') && !catalogHint(value)) return value;
}

function brokenNumbers(raw: string) {
  const written = raw.normalize('NFKC').toUpperCase();
  return /\d\s+\d/.test(written.replace(/\b(OMAL\d{6}|OMETN\d{5})\s+(?=\d{2}[A-Z]{3}(?:20)?\d{2}\b)/g, '$1'));
}

function readCoverDate(book: string, text: string) {
  const date = compact(text).replace(/^(?:日期是|封面是|写的是|是)/, '');
  if (brokenNumbers(text)) return;
  const value = parseBook(date.startsWith('OMAL') ? date : book + date);
  return value?.startsWith(book + ' ') ? value : undefined;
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
    case 'count': if (/^(?:(16|20|24)\/\1|12\/4)$/.test(value)) return value; break;
    case 'book': return parseBook(value);
    case 'installation':
      if (/^(?:出厂配|后装)爬行变速箱$/.test(value)) return value;
      if (/^(?:后装的?|后来装的?|后加装的?)$/.test(value)) return '后装爬行变速箱';
      if (/^(?:原厂|出厂)(?:装的?|就有)$/.test(value)) return '出厂配爬行变速箱';
      break;
    case 'factory':
      if (/^(?:出厂(?:时)?(?:就有|有|带的)|原厂带的)$/.test(value)) return '出厂配爬行变速箱';
      if (/^(?:出厂(?:时)?(?:没有|没带|不带|没装)|原厂没配)$/.test(value)) return '出厂未配爬行变速箱';
      if (/^出厂(?:配|未配)爬行变速箱$/.test(value)) return value;
      break;
    case 'sri': {
      const m = /^(?:SRI)?(\d{3,4})(?:MM|毫米)?$/.exec(value);
      if (m) return 'SRI ' + m[1] + ' mm';
    }
  }
}

// A complete one-turn lookup can use a publication that has no guided
// questionnaire. Run the normal exact lookup and local miss handling. An
// unrecognized number is never a reason to generate a value externally.
export function unlistedSriLookup(text: string, scope: RetrievalContext): Intake | undefined {
  if (!scope.model || canonicalBrand(scope.brand) !== '约翰迪尔' || !/\bSRI\b/i.test(text) ||
      scope.faultCodes?.length || scope.engineModel || sriSpeedSubjects(text).size !== 3) return;
  const books = manualNumbersIn(text);
  if (books.length !== 1 || supported(books[0]) || datedCovers.has(books[0])) return;
  return { question: text };
}

/** This is a printed value lookup. Facts come from the current user's
 * replies. The previous prompt identifies only which field the reply fills. */
export function sriInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext): Intake | undefined {
  const model = scope.model && archiveModelKey(scope.model).toUpperCase();
  if (!model || canonicalBrand(scope.brand) !== '约翰迪尔' || scope.faultCodes?.length || scope.engineModel) return;
  const hasTables = /^(?:6140R|61(?:50|70)[MR]|6190R|6210R)$/.test(model) ||
    /^6R(?:110|120|130|140|150|145|155|165|175|195|215)$/.test(model) ||
    /^6M(?:95|105|110|115|125|130|140|145|150|155|165|175|180|185|195|200|220|240|H155)$/.test(model) ||
    /^6(?:(?:110|120|130|135|145|155|175|195)[MR]|215R|(?:090|095|100|105|110|115)[MR]C|(?:105|115|125)[MR]|(?:140|210)M|155MH)$/.test(model);
  if (!hasTables && model !== '6M210' && model !== '6R185' && !/^6\d{3}[MR](?:C|H)?$/.test(model)) return;
  const d: Details = {};
  const label = model + ' 挡位车速';
  let start = history.length - 1;
  while (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user' && history.length - start < 19) start -= 2;
  if (start < 0) return;
  const firstMessage = history[start].content.normalize('NFKC');
  const marker = catalogHint(firstMessage);
  const withoutMarker = marker ? firstMessage.replace(marker[0], marker[1]) : firstMessage;
  const shortened = withoutMarker.match(shortIssue);
  if (shortened && !catalogDate(shortened[1], shortened[2])) return;
  // A catalog year is only a cue to ask for the cover. Do not promote
  // an abbreviated date, even when there is just one indexed edition.
  let original = shortened ? withoutMarker.replace(shortIssue, '$1') : withoutMarker;
  if (!/跑|走|车速|速度|时速|表速|挡速|几码/.test(original)) return;
  const reply = (text: string, step?: Step): Intake => ({
    reply: { topic: label, understanding: label + '。' + text, supportLevel: 'none', causes: [], suggestions: [],
      questions: step ? [step === 'count' ? countPrompt(d) : fields[step]] : [], sourceNote: '按你提供的信息核对。' },
  });
  const stop = () => reply('先不猜具体速度。留着已有的挡位和配置记录，之后补上缺的字段就能继续核对，不用试车。');
  const coverMismatch = (book: string, answer: string) => {
    const date = compact(answer).replace(/^(?:日期是|封面是|写的是|是)/, '');
    if (!brokenNumbers(answer) && date.length === 9 && validManualIssue(date) && datedCovers.get(book) !== date) {
      return reply('封面日期 ' + date + ' 和已核验的 ' + book + ' 版次不符。请按随车手册核对完整编号与日期，先不套用其他版本的车速。');
    }
  };
  const checkSyncro = () => reply('SyncroPlus 的 12/4 表按区段和 R 标倒挡，例如 AR。请核对挡位和传动配置，不用试车。');
  // A direction which contradicts the printed gear is not a new model
  // question. Only recover a single row in an otherwise complete request.
  // Never remove the direction to answer without a corrected user field.
  if (hasTables && /前进|倒车|倒退|后退/.test(original) && !sriSpeedSubjects(original).size) {
    const base = original.replace(/前进|倒车|倒退|后退/g, ' ');
    const row = /(?<![a-z0-9.-])[a-f]\s*(?:范围|区段|段|区|组)?\s*(?:r?[1-8]|r)\s*[档挡]/gi;
    if (sriSpeedSubjects(base).size === 3 && [...base.matchAll(row)].length === 1) {
      const message = '行驶方向和挡号对不上。请照表确认挡号里的 R。';
      if (start === history.length - 1) return reply(message, 'gear');
      const prompt = history[start + 1].content;
      if (!prompt.includes(message) || !prompt.includes(fields.gear.text)) return;
      const value = compact(history[start + 2].content);
      if (/^(?:不清楚|不知道|没看清)$/.test(value)) return stop();
      const fixed = parse('gear', value);
      if (!fixed) return;
      original = base.replace(row, fixed);
      if (sriSpeedSubjects(original).size !== 3) return reply('挡号和变速箱配置不匹配，请重新核对手册表头。');
      start += 2;
    }
  }
  const selectors = sriSpeedSubjects(original);
  // An invalid one-turn SyncroPlus request needs the same clarification
  // as the last turn of a guided lookup. Do not infer AR from AR1.
  if (hasTables && start === history.length - 1 && /\bsyncro\s*plus\b/i.test(original) &&
      /\bSRI\s*[:=]?\s*\d/i.test(original) && /[挡档]/.test(original)) {
    const books = manualNumbersIn(original);
    if (books.length === 1 && !supported(books[0]) && !datedCovers.has(books[0])) {
      return reply('没有查到这册的 SyncroPlus 车速表。请核对随车手册编号和封面印次。');
    }
    if (books.length === 1 && /^OMAL2131(?:26|50|58)$/.test(books[0]) && !selectors.size) return checkSyncro();
  }
  if (selectors.size === 3) {
    const books = manualNumbersIn(original);
    if (shortened && (books.length !== 1 || /\b\d{2}[A-Z]{3}(?:20)?\d{2}\b/i.test(original))) return;
    if (books.length > 1 || books.length && !supported(books[0]) && !datedCovers.has(books[0])) return;
    // A complete request for an indexed table on a different machine
    // must not fall through to a guessed numeric answer.
    if (!hasTables) {
      if (books.length === 1 && start === history.length - 1) {
        return reply('这本手册的已核验车速表没有覆盖当前机型。请核对机身型号和随车手册封面编号。');
      }
      return;
    }
    // A free-text 6R model can be absent from the local model registry.
    // Do not carry the selector of the previous tractor into its lookup.
    if ([...original.matchAll(/\b6R\s*\d{3}\b/gi)].some(hit => archiveModelKey(hit[0]) !== model.toLowerCase())) {
      return reply('问题里的 6R 型号和已选机型不一致。请先对一下机身标牌，确认要查哪台车。');
    }
    const given = resolveScope(original, scope);
    if (given.identityConflict || given.ambiguous || given.nonEnglishManual ||
        given.models.length !== 1 || given.models[0] !== model.toLowerCase()) return;
    if ((shortened || marker) && given.manualIssues?.length) return;
    const finish = (question: string, index: number): Intake | undefined => {
      const powrQuad = /\bOMAL232873\s+(?:(?:ISSUE|版次|版本)\s*)?J5\b/i.test(question) &&
        [...selectors].some(key => /^表速配置pw4024x[sc]$/.test(key));
      const autoQuad = /\bOMAL234(?:790|820|828)\s+(?:(?:ISSUE|版次|版本)\s*)?07AUG2026\b/i.test(question) &&
        [...selectors].some(key => /^表速配置aq4024x[sc]$/.test(key));
      if (!powrQuad && !autoQuad) {
        return index === history.length - 1 ? { question } : undefined;
      }
      if (index === history.length - 1) return reply('挡位和手册已记下。', 'factory');
      if (index !== history.length - 3 || !history[index + 1].content.includes(fields.factory.text)) return;
      const value = compact(history[index + 2].content).replace(/^补充:/, '');
      if (/^(?:不知道|不清楚|没看清|没有记录)$/.test(value)) return stop();
      const option = parse('factory', value);
      if (!option) return;
      const result = question + '，' + option;
      return sriSpeedSubjects(result).size ? { question: result } : reply('爬行挡与出厂配置对不上，请核对原有配置记录。');
    };
    if (books.length === 1 && given.manualIssues?.length === 1) return finish(original, start);
    if (given.manualIssues?.length) return;
    const needsDate = books.length === 1 && datedCovers.has(books[0]);
    const issueOnly = books.length === 1 && (needsIssue.test(books[0]) || sixCylinderSpeedBook.test(books[0]));
    const field = needsDate ? 'coverDate' : issueOnly ? 'coverIssue' : 'book';
    if (start === history.length - 1) return reply('挡位和配置已记下，还需确认随车版本。', field);
    if (!history[start + 1].content.includes(fields[field].text)) return;
    const last = history[start + 2].content;
    if (/^(?:不清楚|不知道|没带|没有手册)$/.test(compact(last))) return stop();
    const book = needsDate ? readCoverDate(books[0], last) : issueOnly ? readCoverIssue(books[0], last) :
      brokenNumbers(last) ? undefined : parse('book', compact(last));
    if (book && !catalogHint(book) && (!books.length || book.startsWith(books[0] + ' '))) return finish(books.length ?
      original.replace(/\b(?:OMAL\d{6}|OMETN\d{5})\b/i, book) : '随车手册 ' + book + '。' + original, start + 2);
    if (start !== history.length - 3) return;
    return needsDate ? coverMismatch(books[0], last) : undefined;
  }
  const first = digit(compact(original).replace(/[,、]/g, '')
    .replace(/^(?:麻烦|我想问一下|我想问问|我想|请问|我就是想问一下|想问下|帮我|看下|查查|查一下|就那个|那个|就是|我这|我的|我家|这台|辆|台|车子?|拖拉机|迪尔|约翰迪尔|JD)+/, '')
    .replace(new RegExp('^' + (model === '6M95' ? '6M0?95' : model)), '').replace(/^(?:我这|我的|我家|这台|这个|那个|的|车|拖拉机)+/, ''));
  const match = /^(常规|普通|爬行)?((?:[A-F](?:区|段|组|范围)?)?R?[1-8]|[A-D](?:区|段|组|范围)?R)?[挡档](?:一般|大概|正常|理论上|到底|能|可以|是|的|下|车速|速度|时速)*(?:跑多快|走多快|能跑多少|跑多少|走多少|跑几码|车速多少|多少)(?:公里|码|啊|呀|呢|来着)?$/.exec(first);
  if (!match) return;
  if (!hasTables) {
    if (model === '6R185' && start === history.length - 1) {
      return reply('已核验的分挡表题没有列出 6R 185。请核对手册编号和车速表列明的机型，不能按 6R 175 或 6R 195 的读数估算。');
    }
    if (model === '6M210' && start === history.length - 1) {
      return reply('当前已核验的车速表没有覆盖 6M 210。请核对机身型号及随车手册封面编号，不能按相邻机型估算。');
    }
    return;
  }
  const ordinal = match[2] && /^R?[1-8]$/.test(match[2]) ? match[2] : undefined;
  if (match[2] && !ordinal) d.gear = parse('gear', match[2]);
  if (match[1]) d.mode = parse('mode', match[1] + '挡');
  let pendingBook: string | undefined;
  for (let i = start + 2; i < history.length; i += 2) {
    const step = pendingBook ? (needsIssue.test(pendingBook) ? 'coverIssue' : 'coverDate') : next(d);
    const written = history[i].content;
    if (!step || !history[i - 1].content.includes(fields[step].text) || brokenNumbers(written)) return;
    let value = compact(history[i].content);
    const field: DiagnosticReply['questions'][number] = step === 'count' ? countPrompt(d) : fields[step];
    if (value.startsWith('补充:') && field.options?.some(o => compact(o) === value.slice(3))) value = value.slice(3);
    if (/^(?:不知道|没看清|不太清楚|不清楚|没记住|看不清|没有记录|没带手册|算了|先跳过)$/.test(value)) return stop();
    if (pendingBook) {
      d.book = needsIssue.test(pendingBook) ? readCoverIssue(pendingBook, written) : readCoverDate(pendingBook, written);
      if (!d.book) return i === history.length - 1 ? coverMismatch(pendingBook, written) : undefined;
      pendingBook = undefined;
      continue;
    }
    const abbreviated = step === 'book' && /^(OMAL\d{6}|OMETN\d{5})(?:(?:ISSUE)?(\d{2}[A-Z]{3}\d{2}))?$/.exec(value);
    const hint = step === 'book' && catalogHint(value);
    if (hint && hint[0] === value) {
      pendingBook = hint[1];
      continue;
    }
    if (abbreviated && needsIssue.test(abbreviated[1]) && !abbreviated[2]) {
      pendingBook = abbreviated[1];
      continue;
    }
    if (abbreviated && datedCovers.has(abbreviated[1]) && (!abbreviated[2] || catalogDate(abbreviated[1], abbreviated[2]))) {
      pendingBook = abbreviated[1];
      continue;
    }
    for (const part of value.split(/[,、;。]/)) {
      const key = next(d);
      if (!key) return;
      const field = parse(key, part, ordinal);
      if (!field) return;
      d[key] = field;
    }
  }
  if (pendingBook) return reply('手册编号已记下，' + pendingBook + '。', needsIssue.test(pendingBook) ? 'coverIssue' : 'coverDate');
  const step = next(d);
  if (step) {
    const remembered = [d.mode, d.gear ?? (ordinal && ordinal + ' 挡'), d.transmission, d.rating, d.count, d.book, d.factory ?? d.installation].filter(Boolean);
    return reply((remembered.length ? '已记下' + remembered.join('、') + '。' : '') +
      (step === 'gear' ? '同一挡号在不同区段的车速不同。' : ''), step);
  }
  const creeper = d.factory ?? d.installation;
  const question = '随车手册 ' + d.book + '。' + d.transmission + ' ' + d.rating + ' ' + d.count +
    '，' + (creeper ? creeper + '，' : '') + d.sri + '，' + d.mode + ' ' + d.gear + '，理论车速是多少？';
  if (!sriSpeedSubjects(question).size) {
    if (d.transmission === 'SYNCROPLUS') {
      return checkSyncro();
    }
    return reply('挡位、传动或出厂配置对不上，请核对原有配置记录。');
  }
  return { question };
}
