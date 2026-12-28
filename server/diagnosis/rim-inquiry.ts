import { clusterInquiry } from './cluster-inquiry';
import { clusterHint } from '../knowledge/rim-cluster';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, manualNumbersIn, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { rimTreadSubjects } from '../knowledge/rim-tread';

const questions = {
  wheel: { text: '你想查前面两个轮子，还是后面两个轮子？', options: ['前轮', '后轮', '不清楚'] },
  tyre: { text: '已有照片或记录里，胎侧那串尺寸怎么写？保留斜杠、字母和后缀，看不清就说不清楚。' },
  entry: { text: '要查出厂交付时的轮距，还是图上某个位置的轮距？有位置号就告诉我几号。', options: ['出厂交付', '不清楚'] },
  front: { text: '前轮表标题是哪种前桥？标了三段式但没分版本，选“三段式前桥未分版本表”。看不清选“不清楚”。', options: ['二段式前桥', '三段式前桥版本 1', '三段式前桥版本 2', '三段式前桥未分版本表', '前轮未分桥型表', '不清楚'] },
  axleVersion: { text: '三段式前桥的表头写的是版本 1、版本 2，还是没有区分版本？转向限位器和轮距可能不同。', options: ['版本 1', '版本 2', '未分版本表', '不清楚'] },
  issue: { text: '请看随车手册封面，ISSUE 后面的代号是什么？目录上的代号不能代替封面印次。' },
  rear: { text: '已有资料能确认是法兰式后桥吗？', options: ['法兰式后桥', '不清楚'] },
  frontRim: { text: '资料写的是哪种标准轮辋？数字是总位置数。', options: ['2 位标准轮辋', '8 位标准轮辋', '16 位标准轮辋', '不清楚'] },
  frontTable: { text: '这张前轮表一共有几个位置？', options: ['2 位轮辋', '8 位轮辋', '16 位轮辋', '不清楚'] },
  rimType: { text: '手册把这副后轮轮辋列在普通表还是重载表？同一个胎号的轮距可能不同。', options: ['普通', '重载', '不清楚'] },
  rearRim: { text: '后轮的轮辋有几个位置？如果是 2 位或 16 位，请保留普通或重载标记。', options: ['2 位普通轮辋', '2 位重载轮辋', '8 位轮辋', '16 位普通轮辋', '16 位重载轮辋', '不清楚'] },
  book: { text: '随车手册封面上的编号和版次怎么写？抄下 OM 开头的编号和后面的版次即可。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof questions;
type Details = Partial<Record<Step, string>>;
const compact = (v: string) => v.normalize('NFKC').trim().replace(/[。?!]+$/, '').replace(/\s+/g, '').toUpperCase();
const unsure = /^(?:不太清楚|不清楚|不知道|没看清|看不清|记不清|不确定|没有|没有照片|没带|没带手册|手边没有|先跳过|跳过|算了)$/;

// Some download directories use D0 for scanned L4 volumes. The
// catalogue alone cannot establish which printing is on the machine.
const coverHint = /\b(OMAL219(?:616|620|652))\s*(?:(?:ISSUE|版本|版次)\s*)?D0\b/i;

function limitedBook(value: string) {
  const hint = coverHint.exec(value);
  if (hint && hint[0] === value) return hint[1];
  return /^(OMAL\d{6})$/.exec(value)?.[1];
}

function coverAnswer(book: string, text: string) {
  const raw = compact(text);
  const found = /^(?:补充:)?(?:(OMAL\d{6}))?(?:(?:ISSUE|版次|印次|版本):?)?([A-Z]\d{1,2})$/.exec(raw);
  if (!found || found[1] && found[1] !== book || found[2] === 'D0' && coverHint.test(book + 'D0')) return;
  return book + ' ' + found[2];
}

function wheel(text: string) {
  if (/^(?:前|前头|前面|前边|前轮|前轮胎|前胎|前面两个|前面的|前边的|前面那俩)$/.test(text)) return '前';
  if (/^(?:后|后头|后面|后边|后轮|后轮胎|后胎|后面两个|后面的|后边的|后面那俩)$/.test(text)) return '后';
}

function next(d: Details): Step | undefined {
  const front = d.wheel === '前';
  const order: Step[] = ['wheel', 'tyre', 'entry', front ? 'front' : 'rear', front ? d.front === '前轮未分桥型表' ? 'frontTable' : 'frontRim' : 'rearRim', 'book'];
  return order.find(k => !d[k]);
}

function answer(step: Step, value: string, d: Details) {
  if (step === 'issue') return;
  if (step === 'wheel') return wheel(value);
  if (step === 'tyre') {
    const m = /^(?:胎侧|胎上|胎壁|轮胎|前胎|后胎)?(?:写着|写的(?:是)?|标的(?:是)?|是)?(480\/70R-38|(?:VF|IF)?\d{2,3}(?:\.\d+)?(?:\/\d{2,3})?(?:R|-)\d{2}(?:\.\d+)?(?:-(?:R[1-4]|I3))?)$/.exec(value);
    if (value.startsWith(d.wheel === '前' ? '后' : '前')) return;
    return m?.[1];
  }
  if (step === 'entry') {
    if (/^(?:出厂|交付|出厂交付|交车)(?:时|的时候|那会儿)?的?$/.test(value)) return '交付时';
    const m = /^(?:图上|图中)?(?:位置|第)?(1[0-6]|[1-9])(?:号|号位置|个位置|个)?$/.exec(value);
    return m && '位置 ' + m[1];
  }
  if (step === 'book') {
    const m = /^(?:(?:随车)?手册(?:编号)?(?:是)?)?(OMAL\d{6})(?:版本|版次)?([A-Z]\d{1,2})$/.exec(value);
    return m && m[1] + ' ' + m[2];
  }
  return questions[step].options.find(option => compact(option) === value);
}

// Read only an uninterrupted exchange on this particular model. The prompts
// identify the field being answered. Every selector must come from the user.
export function rimInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined } | undefined {
  const model = scope.model?.trim().toUpperCase();
  if (model && /^6(?:(?:MH?|R)\s*\d{2,3}|155MH)$/.test(model)) {
    if (scope.faultCodes?.length || scope.engineModel || canonicalBrand(scope.brand) !== '约翰迪尔') return;
    return clusterInquiry(history, scope, model);
  }
  if (!model || !/^6(?:(?:105|110|115|120|125|130|135|145|155|175|195)[RM]|140M|155RH|215R|(?:090|095|100|105|110|115)[MR]C)$/.test(model) ||
      canonicalBrand(scope.brand) !== '约翰迪尔' || scope.faultCodes?.length || scope.engineModel) return;
  const clustered = clusterInquiry(history, scope, model);
  // Never reinterpret a rejected part/diagram question as an older chart.
  if (clustered || clusterHint.test(history.at(-1)?.content ?? '') ||
      history.at(-2)?.content.includes(model + ' 轮距图组')) return clustered;
  const label = model + ' 轮距';
  let start = history.length - 1;
  while (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user' && history.length - start < 15) start -= 2;
  if (start < 0) return;
  let original = history[start].content;
  const first = compact(original).replace(/[,、]/g, '');
  if (!/轮距|轮子|轮胎|车轮/.test(first)) return;
  const reply = (message: string, ask?: Step) => ({
    reply: {
      topic: label, understanding: label + '。' + message, supportLevel: 'none' as const,
      causes: [], suggestions: [], questions: ask ? [questions[ask]] : [], sourceNote: '依据你提供的车辆信息。',
    },
  });
  const stop = () => reply('先不猜数值。轮距是同一车桥左右车轮中心的距离。之后有胎侧和轮辋记录再核对，不用开车或拆轮。');
  // Missing axle version: only restore a complete chart question.
  // An explicit unversioned heading must never default to version 1.
  const axle = /(?:三|3)(?:段|节|件|片)式?前(?:桥|轴)(?=\s*(?:[，,、]|(?:2|8|16)\s*位))/;
  // Respect a spoken pause before an explicit version. Keep the user’s
  // punctuation intact when appending an edition or asking for details.
  if (axle.test(original) && !rimTreadSubjects(original).size) {
    const specify = (variant: string) => original.replace(axle, '三段式前桥' + variant);
    if (!rimTreadSubjects(specify('版本 1')).size || !rimTreadSubjects(specify('版本 2')).size) return;
    const stated = resolveScope(original, scope);
    if (stated.ambiguous || stated.identityConflict || stated.nonEnglishManual ||
        stated.models.length !== 1 || stated.models[0] !== model.toLowerCase()) return;
    if (start === history.length - 1) return reply('还需核对前桥版本。', 'axleVersion');
    if (!history[start + 1].content.includes(questions.axleVersion.text)) return;
    const value = compact(history[start + 2].content).replace(/^补充:/, '');
    if (unsure.test(value)) return start === history.length - 3 ? stop() : undefined;
    const variant = /^(?:三段式前桥)?(?:(?:版本|第|V)?([12一二])(?:版)?|(未分版本表|表头未分版本))$/.exec(value);
    if (!variant) return;
    original = specify(variant[2] ? '未分版本表' : /[1一]/.test(variant[1]) ? '版本 1' : '版本 2');
    start += 2;
  }
  // A tyre code and position count do not distinguish the two flanged
  // rear charts. Only fill this field in a complete, otherwise valid query.
  const missingGrade = /(?<!\d)(2|16)\s*(?:个)?(?:位置|位)\s*(?:的)?\s*(轮辋|轮圈|钢圈)/;
  if (/法兰(?:式)?后(?:桥|轴)/.test(original) && !/普通|常规|重载|重型|标准/.test(original) &&
      missingGrade.test(original)) {
    const specify = (kind: string) => original.replace(missingGrade, '$1 位' + kind + '$2');
    if (!rimTreadSubjects(specify('普通')).size || !rimTreadSubjects(specify('重载')).size) return;
    const stated = resolveScope(original, scope);
    if (stated.ambiguous || stated.identityConflict || stated.nonEnglishManual ||
        stated.models.length !== 1 || stated.models[0] !== model.toLowerCase()) return;
    if (start === history.length - 1) return reply('先核对轮辋类型。', 'rimType');
    if (!history[start + 1].content.includes(questions.rimType.text)) return;
    const grade = compact(history[start + 2].content).replace(/^补充:/, '');
    if (unsure.test(grade)) return start === history.length - 3 ? stop() : undefined;
    if (!/^(?:普通|常规|重载|重型)(?:型|式)?(?:轮辋|表)?$/.test(grade)) return;
    original = specify(/^重/.test(grade) ? '重载' : '普通');
    start += 2;
  }
  // A rejected specification is not a generic fault. Keep the correction
  // local, without converting a chart value into permission to fit or drive.
  // Match only an isolated chart request, never a follow-up incident.
  if (start === history.length - 1 && /轮距/.test(first) && /轮辋|轮圈|钢圈/.test(first) &&
      /^(?:[\dA-Z./(),、\- ]|欧洲|出口|北美|版|随车|手册|。|二段式|三段式|未分版本表|版本|法兰式?|前轮未分桥型表|桥|轴|前|后|胎|轮|距|位|置|普通|标准|重型|重载|非|或|辋|圈|钢|交付|出厂|时|的|是多少|多少|是|\?|能上路吗|能装吗)+$/.test(first)) {
    if (/(?:能上路|能装)吗$/.test(first)) return reply('轮距表只列尺寸，不能据此确认能否安装或上路。请先按随车手册核对准用轮胎与轮辋组合、整车外宽和当地通行限制。');
    if (/非标准/.test(first)) return reply('非标准偏置不能套用标准轮辋的轮距表。请按轮辋件号核对厂家提供的对应资料。');
    if (/前(?:轮|胎|桥|轴)/.test(first) && /后(?:轮|胎|桥|轴)/.test(first)) return reply('这次同时写了前后轮的条件。请一次只查同一车桥，并核对胎侧标记。');
    if (/普通或重|重(?:载|型)或普通/.test(first)) return reply('普通轮辋和重载轮辋要分开查。请确认随车表上的类型后，只保留其中一种。');
    const count = /(?<!\d)(2|8|16)位(?:普通|重载|重型|标准)?(?:轮辋|轮圈|钢圈)/.exec(first);
    const pos = /位置(\d+)/.exec(first);
    if (count && pos && (Number(pos[1]) < 1 || Number(pos[1]) > Number(count[1])))
      return reply('位置号超出了这张轮辋表的范围。请核对随车表上方的排列图和位置号。');
  }
  // If everything else was given together, ask only for the missing book.
  // Never infer a book, regional edition or printing from a model number.
  if (rimTreadSubjects(original).size) {
    const stated = resolveScope(original, scope);
    if (stated.ambiguous || stated.identityConflict || stated.nonEnglishManual ||
        stated.otherMarketEdition && (!stated.northAmericanEdition || stated.incompatibleNorthAmericanMarket) ||
        stated.models.length !== 1 || stated.models[0] !== model.toLowerCase()) return;
    const manuals = manualNumbersIn(original);
    const hint = coverHint.exec(original);
    if (manuals.length === 1 && (hint || !stated.manualIssues?.length && /^OMAL(?:219(?:392|616|620|652)|226(?:029|282))$/.test(manuals[0]))) {
      if (start === history.length - 1) return reply('已记下手册编号 ' + manuals[0] + '，还需核对印次。', 'issue');
      if (start !== history.length - 3 || !history[start + 1].content.includes(questions.issue.text)) return;
      const last = history[start + 2].content;
      if (unsure.test(compact(last))) return stop();
      const full = coverAnswer(manuals[0], last);
      if (!full) return;
      return { question: original.replace(hint?.[0] ?? /OMAL\d{6}/i, full) };
    }
    if (manuals.length === 1 && stated.manualIssues?.length === 1 && start === history.length - 1) return { question: original };
    if (manuals.length > 1 || stated.manualIssues?.length) return;
    if (start === history.length - 1) return reply('轮胎和轮辋条件已记下，再核对随车手册的版次。', 'book');
    if (!history[start + 1].content.includes(questions.book.text)) return;
    const value = compact(history[start + 2].content);
    const partial = limitedBook(value);
    if (partial) {
      if (start === history.length - 3) return reply('已记下手册编号 ' + partial + '，还需核对印次。', 'issue');
      if (start !== history.length - 5 || !history[start + 3].content.includes(questions.issue.text)) return;
      const last = history[start + 4].content;
      if (unsure.test(compact(last))) return stop();
      const book = coverAnswer(partial, last);
      return book ? { question: '随车手册 ' + book + '。' + original } : undefined;
    }
    if (start !== history.length - 3) return;
    if (unsure.test(value)) return stop();
    const book = answer('book', value, {});
    if (!book || manuals.length && !book.startsWith(manuals[0] + ' ')) return;
    return { question: '随车手册 ' + book + '。' + original };
  }
  // Match complete spoken prefixes before their shorter forms. For
  // example, removing 我想 first would strand 知道 in 我想知道前轮距.
  const stripIntro = (s: string) => s.replace(/^(?:我(?:就|就是)?想(?:问一下|问问|问下|知道)|我问一下|想问一下|麻烦问一下|麻烦|我想|想|帮我|请问|请|查一下|查查|咨询一下)(?:啊|呀|呢)?/, '');
  const opening = stripIntro(first)
    .replace(/^(?:我这台|我这辆|我的|我这|这台|这辆)?(?:约翰迪尔|迪尔|JD)?/, '').replace(new RegExp('^' + model), '')
    .replace(/^(?:这台|这辆)?(?:拖拉机|车|机器)?的?/, '');
  const spoken = stripIntro(opening);
  const match = /^(前|后)?(?:轮距|(?:面|边|头)?(?:那|这)?(?:左右)?(?:两个|俩|两边的?)?(?:轮子|轮胎|车轮)(?:之间|中间)?的?(?:间距|距离|隔着?|相隔|离|相距))(?:(?:有|是|大概|一般|要|为|查|都|个|得|米|多远|多少|多宽|多大|多长|厘米|毫米|啊|呀|呢|来着|下|一下))+$/.exec(spoken);
  if (!match && !/^(?:前|后)?轮距$/.test(spoken)) return;
  const d: Details = { wheel: match?.[1] ?? (/^[前后]/.test(spoken) ? spoken[0] : undefined) };
  let unavailable = false;
  let pending: string | undefined;
  for (let i = start + 2; i < history.length; i += 2) {
    const step = pending ? 'issue' : next(d);
    if (!step || !history[i - 1].content.includes(questions[step].text)) return;
    if (/\d\s+\d/.test(history[i].content.normalize('NFKC'))) return;
    // Chat buttons send “补充：前轮”. Only unwrap an actual option for
    // the current prompt. Free text and warnings still take the ordinary path.
    const raw = compact(history[i].content);
    const prompt: DiagnosticReply['questions'][number] = questions[step];
    const supplied = raw.startsWith('补充:') && prompt.options?.some(option => compact(option) === raw.slice(3))
      ? raw.slice(3) : raw;
    if (unsure.test(supplied) && i === history.length - 1) { unavailable = true; break; }
    if (pending) {
      const cover = coverAnswer(pending, supplied);
      if (!cover) return;
      pending = undefined;
      d.book = cover;
      continue;
    }
    // A short spoken answer can cover successive prompts together.
    // Consume every clause, in order, or hand the entire turn back to
    // routing. Never strip an accident report, correction or restriction.
    const parts = supplied.split(/[,、;。]/);
    if (parts.length > 5 || parts.some(part => !part)) return;
    for (const [index, part] of parts.entries()) {
      const field = next(d);
      if (!field) return;
      if (field === 'book' && index === parts.length - 1) {
        pending = limitedBook(part);
        if (pending) break;
      }
      const filled = answer(field, part, d);
      if (!filled) return;
      d[field] = filled;
    }
  }
  const step = next(d);
  if (unavailable) return stop();
  if (pending) return reply('已记下手册编号 ' + pending + '，还需核对印次。', 'issue');
  if (step) {
    const details = [d.wheel && d.wheel + '轮', d.tyre, d.entry, d.front ?? d.rear, d.frontRim ?? d.frontTable ?? d.rearRim].filter(Boolean);
    return reply(details.length ? '已记下' + details.join('，') + '。'
      : '先区分左右轮子中心的距离和整车外宽。', step);
  }
  const question = '随车手册 ' + d.book + '。' + (d.front ?? d.rear) + '，' + (d.frontRim ?? d.frontTable ?? d.rearRim) +
    '，' + d.wheel + '胎 ' + d.tyre + '，' + d.entry + '，' + d.wheel + '轮距是多少？';
  if (!rimTreadSubjects(question).size) return reply('所给位置号与轮辋总位置数不一致，请核对图中编号。');
  return { question };
}
