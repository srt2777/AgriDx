import { steeringFields, steeringKeys } from '../knowledge/steering-chart';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, type RetrievalContext } from '../knowledge/scope';
import { fenderBook, fenderFields, fenderHint, fenderModel, loaderQuestion } from '../knowledge/fender-chart';

const prompts = {
  book: { text: '随车手册封面上 OMAL 或 OMETN 开头的编号和紧跟的印次怎么写？' },
  issue: { text: '编号后面的印次怎么写？照抄字母和数字即可。' },
  axle: { text: '资料标的是两段式前桥，还是三段式前桥版本 2？',
    options: ['两段式前桥', '三段式前桥版本 2', '不清楚'] },
  category: { text: '铭牌或原表写的前桥类别是多少？请给三位类别号。' },
  style: { text: '前挡泥板是固定在车上的，还是跟着前轮转的？', options: ['固定式', '随动式', '不清楚'] },
  tyre: { text: '前轮胎侧的完整规格是什么？请保留 VF 和末尾的字母数字。' },
  sri: { text: '这个前胎规格所在行的 SRI 栏写了哪三位数字？' },
  width: { text: '表中前轮距是多少厘米？若有两行相同，请把同一行的英寸数也抄下来。' },
} satisfies Record<string, DiagnosticReply['questions'][number]>;
type Step = keyof typeof prompts;

export function fenderInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined } | undefined {
  const model = scope.model?.trim().toUpperCase();
  if (!model || !fenderModel.test(model) || canonicalBrand(scope.brand) !== '约翰迪尔') return;
  const label = model + ' 前挡泥板与转向限位';
  let start = history.length - 1;
  // Carry over user-provided values only while answering this exact sequence
  // of questions. A different model or an unrelated turn breaks the chain.
  while (start >= 2 && history[start - 1].role === 'assistant' &&
      history[start - 1].content.includes(label) && history[start - 2].role === 'user' &&
      history.length - start < 23) start -= 2;
  if (start < 0 || !fenderHint.test(history[start].content)) return;
  const reply = (message: string, step?: Step) => ({ reply: {
    topic: label, understanding: label + '。' + message, supportLevel: 'none' as const, causes: [], suggestions: [],
    questions: step ? [prompts[step]] : [], sourceNote: '按你提供的铭牌和手册信息核对。',
  } });
  const more = {
    shaft: { text: '表题注明两段式还是三段式前桥？', options: ['两段式前桥', '三段式前桥', '不清楚'] },
    chart: { text: '这张表的标题写版本 1 还是版本 2？', options: ['版本 1', '版本 2', '不清楚'] },
    mm: { text: '表中前轮距是多少毫米？请带上单位。' },
    dual: { text: '请照抄同一行的前轮距和英寸栏，两个数都带上单位。' },
    code: { text: '前桥铭牌的类别号是多少？有 HD 后缀也请一起写上。' },
  };
  const nextQuestion = { ...prompts, ...more };
  let lookup = history[start].content;
  for (let i = start; i < history.length; i += 2) {
    const steering = steeringFields(lookup, model);
    if (steering) {
      const f = steering;
      const step = !f.issue ? 'issue' : !f.simple && !f.axle ? 'shaft' :
        f.versioned && !f.version ? 'chart' : !f.simple && !f.category ? 'code' :
        !f.simple && !f.style ? 'style' : !f.tyre ? 'tyre' : f.needsSri && !f.sri ? 'sri' :
        f.reverse ? undefined : f.dual && (!f.width || !f.inch) ? 'dual' : !f.width ? 'mm' : undefined;
      if (!step) {
        if (i !== history.length - 1) return;
        if (!steeringKeys(f)) return reply('前桥、量纲或表格版本与车型不符。请先对照手册表头和铭牌。');
        return { question: i > start && !/多少|几号|多长/.test(lookup) ? lookup + '，表列多少？' : lookup };
      }
      const prompt = nextQuestion[step];
      if (i === history.length - 1) {
        const result = reply('先按本册表头确认查值条件。');
        return { reply: { ...result.reply, questions: [prompt] } };
      }
      if (!history[i + 1]?.content.includes(prompt.text) || history[i + 2]?.role !== 'user') return;
      let extra = history[i + 2].content.normalize('NFKC').trim().replace(/[。?!]+$/, '');
      if (/^(?:不知道|不清楚|没看清|没有|记不清|不确定|跳过)$/.test(extra)) {
        return reply('请先核对手册表头、铭牌和轮胎侧面。不能用相邻行估值。');
      }
      if (step === 'sri' && /^\d{3}$/.test(extra)) extra = 'SRI ' + extra;
      if (step === 'chart' && /^[12一二]$/.test(extra)) extra = '版本 ' + extra;
      lookup += '，' + extra;
      if (!steeringFields(lookup, model)) return;
      continue;
    }
    const f = fenderFields(lookup, model);
    if (!f) return;
    if (f.book && !fenderBook.test(f.book)) return reply('这本手册没有已核验的对应表，先按随车手册核对。');
    const step = (Object.keys(prompts) as Step[]).find(k =>
      !(k === 'width' && f.code) && (!f[k] || f[k] === 'unconfirmed'));
    if (!step) {
      // A reply containing only the last measurement still requests the
      // printed column. State the lookup explicitly for the evidence router.
      if (i !== history.length - 1) return;
      return { question: i > start && !/多少|几号|多长/.test(lookup) ? lookup + '，表列多少？' : lookup };
    }
    if (i === history.length - 1) return reply('先确认查表条件，避免把不同前桥或胎号的尺寸混用。', step);
    if (!history[i + 1]?.content.includes(prompts[step].text) || history[i + 2]?.role !== 'user') return;
    let extra = history[i + 2].content.normalize('NFKC').trim().replace(/[。?!]+$/, '');
    if (/^(?:不知道|不清楚|没看清|没有|记不清|不确定|跳过)$/.test(extra)) {
      return reply('可先留存手册封面、前桥铭牌和轮胎侧面的照片。条件不全时不能按相邻行估值。');
    }
    // The immediately preceding question explicitly asked for the
    // on-board manual. Preserve that scope when the reply is just its ID.
    if (step === 'book' && /^(?:OMAL\d{6}|OMETN\d{5})(?:\s*[,、]?\s*[A-Z]\d{1,2})?$/i.test(extra)) {
      extra = '随车手册 ' + extra;
    }
    if (step === 'sri' && /^\d{3}$/.test(extra)) extra = 'SRI ' + extra;
    if (step === 'axle' && f.axle === 'unconfirmed' && /^(?:版本\s*2|第[二2]版|v2|2)$/i.test(extra)) {
      lookup = lookup.replace(/(?:三|3)(?:段|节|件|片)式?前(?:桥|轴)/g, '$&版本 2');
    } else lookup += '，' + extra;
    if (step === 'book' && steeringFields(lookup, model)) continue;
    const next = fenderFields(lookup, model);
    if (!next || !next[step] || next[step] === 'unconfirmed') return;
  }
}

export function fenderMiss(query: string, model?: string) {
  if (loaderQuestion.test(query.normalize('NFKC'))) {
    return '这组条件没有可单独引用的前装载机轮距结论。请核对原表星号和作业范围。两者冲突时不要按单星选轮距，应向厂家核实。';
  }
  const earlier = steeringFields(query, model);
  if (earlier?.reverse) return '此代码或尺寸未对应到条件唯一的整组轮距。请核对原表，在同一行用完整前轮距查指定位置。';
  if (earlier) return '未找到完全吻合的已核验行。请对照随车手册核对表题、胎号、轮距及位置代号，不要按相邻行调整。';
  const fields = fenderFields(query, model);
  if (/^6175[mr]$/i.test(model ?? '')) return '这批手册的 M60LD 前桥类别在机型规格与表题中不一致。请按实车铭牌和原厂说明核实。';
  if (fields?.book === 'OMAL226045' && fields.axle === '2') return '这册的两段式前桥表中毫米和英寸栏不一致，先不要按表调整。';
  if (fields?.category === '755' && fields.style === 'p' && /^OMAL22596[069]$/.test(fields.book ?? '')) {
    return '这册 755 表的标题写随动式，列头却写固定式。需先核对原厂勘误。';
  }
  if (fields?.code) return '当前条件下没有唯一的反查结果。请改用同一行的厘米和英寸轮距查指定位置，不要按相邻行调整。';
  return fields?.inch ? '没有完全匹配的已核验行。请核对前桥型号、挡泥板型式和胎侧完整标记。'
    : '仅凭这组条件还不能确定表中哪一行。请核对册号、印次和胎侧后缀，再补上同一行的英寸数。';
}
