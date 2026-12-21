import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, manualNumbersIn, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { rimTreadSubjects } from '../knowledge/rim-tread';

const questions = {
  wheel: { text: '你想查前面两个轮子，还是后面两个轮子？', options: ['前轮', '后轮', '不清楚'] },
  tyre: { text: '已有照片或记录里，胎侧那串尺寸怎么写？保留斜杠、字母和后缀，看不清就说不清楚。' },
  entry: { text: '要查出厂交付时的轮距，还是图上某个位置的轮距？有位置号就告诉我几号。', options: ['出厂交付', '不清楚'] },
  front: { text: '资料里的前桥是哪种？只按已有记录选，看不出来就先跳过。', options: ['二段式前桥', '三段式前桥版本 1', '三段式前桥版本 2', '不清楚'] },
  rear: { text: '已有资料能确认是法兰式后桥吗？', options: ['法兰式后桥', '不清楚'] },
  frontRim: { text: '资料写的是哪种标准轮辋？数字是总位置数。', options: ['2 位标准轮辋', '8 位标准轮辋', '16 位标准轮辋', '不清楚'] },
  rearRim: { text: '后轮的轮辋有几个位置？如果是 2 位或 16 位，请保留普通或重载标记。', options: ['2 位普通轮辋', '2 位重载轮辋', '8 位轮辋', '16 位普通轮辋', '16 位重载轮辋', '不清楚'] },
  book: { text: '随车手册封面上的编号和版次怎么写？抄下 OM 开头的编号和后面的版次即可。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof questions;
type Details = Partial<Record<Step, string>>;
const compact = (v: string) => v.normalize('NFKC').trim().replace(/[。?!]+$/, '').replace(/\s+/g, '').toUpperCase();
const unsure = /^(?:不太清楚|不清楚|不知道|没看清|看不清|记不清|不确定|没有|没有照片|没带|没带手册|手边没有|先跳过|跳过|算了)$/;

function wheel(text: string) {
  if (/^(?:前|前头|前面|前边|前轮|前轮胎|前胎|前面两个|前面的|前边的|前面那俩)$/.test(text)) return '前';
  if (/^(?:后|后头|后面|后边|后轮|后轮胎|后胎|后面两个|后面的|后边的|后面那俩)$/.test(text)) return '后';
}

function next(d: Details): Step | undefined {
  const front = d.wheel === '前';
  const order: Step[] = ['wheel', 'tyre', 'entry', front ? 'front' : 'rear', front ? 'frontRim' : 'rearRim', 'book'];
  return order.find(k => !d[k]);
}

function answer(step: Step, value: string, d: Details) {
  if (step === 'wheel') return wheel(value);
  if (step === 'tyre') {
    const m = /^(?:胎侧|胎上|胎壁|轮胎|前胎|后胎)?(?:写着|写的(?:是)?|标的(?:是)?|是)?((?:VF|IF)?\d{2,3}(?:\.\d+)?(?:\/\d{2,3})?(?:R|-)\d{2}(?:\.\d+)?(?:-R[1-4])?)$/.exec(value);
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
  if (!model || !/^6(?:(?:110|120|130|135|145|155|175|195)[RM]|155RH|215R)$/.test(model) ||
      canonicalBrand(scope.brand) !== '约翰迪尔' || scope.faultCodes?.length || scope.engineModel) return;
  const label = model + ' 轮距';
  let start = history.length - 1;
  while (start >= 2 && history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user' && history.length - start < 15) start -= 2;
  if (start < 0) return;
  const original = history[start].content;
  const first = compact(original).replace(/[,、]/g, '');
  if (!/轮距|轮子|轮胎|车轮/.test(first)) return;
  const reply = (message: string, ask?: Step) => ({
    reply: {
      topic: label, understanding: label + '。' + message, supportLevel: 'none' as const,
      causes: [], suggestions: [], questions: ask ? [questions[ask]] : [], sourceNote: '依据你提供的车辆信息。',
    },
  });
  const stop = () => reply('先不猜数值。轮距是同一车桥左右车轮中心的距离。之后有胎侧和轮辋记录再核对，不用开车或拆轮。');
  // If everything else was given together, ask only for the missing book.
  // Never infer a book, regional edition or printing from a model number.
  if (rimTreadSubjects(original).size) {
    const stated = resolveScope(original, scope);
    if (stated.ambiguous || stated.identityConflict || stated.nonEnglishManual ||
        stated.otherMarketEdition && (!stated.northAmericanEdition || stated.incompatibleNorthAmericanMarket) ||
        stated.models.length !== 1 || stated.models[0] !== model.toLowerCase()) return;
    const manuals = manualNumbersIn(original);
    if (manuals.length === 1 && stated.manualIssues?.length === 1 && start === history.length - 1) return { question: original };
    if (manuals.length > 1 || stated.manualIssues?.length) return;
    if (start === history.length - 1) return reply('轮胎和轮辋条件已记下，再核对随车手册的版次。', 'book');
    if (start !== history.length - 3 || !history[start + 1].content.includes(questions.book.text)) return;
    const value = compact(history[start + 2].content);
    if (unsure.test(value)) return stop();
    const book = answer('book', value, {});
    if (!book || manuals.length && !book.startsWith(manuals[0] + ' ')) return;
    return { question: '随车手册 ' + book + '。' + original };
  }
  const opening = first.replace(/^(?:麻烦|我想|想|帮我|请问|请|查一下|查查|咨询一下)+/, '')
    .replace(/^(?:我这台|我这辆|我的|我这|这台|这辆)?(?:约翰迪尔|迪尔|JD)?/, '').replace(new RegExp('^' + model), '')
    .replace(/^(?:这台|这辆)?(?:拖拉机|车|机器)?的?/, '');
  const spoken = opening.replace(/^(?:我就想问下|我想问一下|我想问问|我想问下|我问一下|我就想问一下|我就是想问下|我就想知道|我想知道|想问一下|麻烦问一下)(?:啊|呀|呢)?/, '');
  const match = /^(前|后)?(?:轮距|(?:面|边|头)?(?:那|这)?(?:左右)?(?:两个|俩|两边的?)?(?:轮子|轮胎|车轮)(?:之间|中间)?的?(?:间距|距离|隔着?|相隔|离))(?:(?:有|是|大概|一般|要|为|查|都|个|得|米|多远|多少|多宽|多大|多长|厘米|毫米|啊|呀|呢|来着|下|一下))+$/.exec(spoken);
  if (!match && !/^(?:前|后)?轮距$/.test(opening)) return;
  const d: Details = { wheel: match?.[1] ?? (/^[前后]/.test(opening) ? opening[0] : undefined) };
  let unavailable = false;
  for (let i = start + 2; i < history.length; i += 2) {
    const step = next(d);
    if (!step || !history[i - 1].content.includes(questions[step].text)) return;
    if (/\d\s+\d/.test(history[i].content.normalize('NFKC'))) return;
    // Chat buttons send “补充：前轮”. Only unwrap an actual option for
    // the current prompt. Free text and warnings still take the ordinary path.
    const raw = compact(history[i].content);
    const prompt: DiagnosticReply['questions'][number] = questions[step];
    const supplied = raw.startsWith('补充:') && prompt.options?.some(option => compact(option) === raw.slice(3))
      ? raw.slice(3) : raw;
    if (unsure.test(supplied) && i === history.length - 1) { unavailable = true; break; }
    // A short spoken answer can cover successive prompts together.
    // Consume every clause, in order, or hand the entire turn back to
    // routing. Never strip an accident report, correction or restriction.
    const parts = supplied.split(/[,、;。]/);
    if (parts.length > 5 || parts.some(part => !part)) return;
    for (const part of parts) {
      const field = next(d);
      if (!field) return;
      const filled = answer(field, part, d);
      if (!filled) return;
      d[field] = filled;
    }
  }
  const step = next(d);
  if (unavailable) return stop();
  if (step) {
    const details = [d.wheel && d.wheel + '轮', d.tyre, d.entry, d.front ?? d.rear, d.frontRim ?? d.rearRim].filter(Boolean);
    return reply(details.length ? '已记下' + details.join('，') + '。'
      : '先区分左右轮子中心的距离和整车外宽。', step);
  }
  const question = '随车手册 ' + d.book + '。' + (d.front ?? d.rear) + '，' + (d.frontRim ?? d.rearRim) +
    '，' + d.wheel + '胎 ' + d.tyre + '，' + d.entry + '，' + d.wheel + '轮距是多少？';
  if (!rimTreadSubjects(question).size) return reply('所给位置号与轮辋总位置数不一致，请核对图中编号。');
  return { question };
}
