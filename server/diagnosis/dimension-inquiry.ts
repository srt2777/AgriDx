import type { DiagnosticReply } from '../../shared/diagnosis';
import { dimensionCitation, sixM } from '../../shared/deere-6m-dimensions';
import { domesticRequest, measurementField } from '../knowledge/domestic-table';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, type RetrievalContext } from '../knowledge/scope';

const tidy = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。？！?!、]/g, '').replace(/[‑–—]/g, '-');
const series = /6M-?2104/;
const plate = /^(?:我这台是?|这台是?|我的是|是|写的是|铭牌上是|手册是|(?:我)?(?:这本|手册|封面)(?:上)?(?:写着|写的是|标的是))?(OMAL235255(?:H1)?|H1|OMAL249104(?:15SEP2026)?|G4)(?:的|版)?$/;
const wheelbase = /轴距/;
const length = /整车长度|总长度|总长|车长|机身长度/;
const specifications = /轴距|整车长度|总长度|总长|车长|机身长度/g;
const suffix = /^(?:各|分别)?(?:是|为|有|大概|约|到底|多少|多长|多大|几|毫米|厘米|米|MM|CM|M|来着|呢|吗|呀|啊|帮我|能|查一下|查查|看看|怎么写的|是多少|还是|\d{4}){0,12}$/;

function formatMillimetres(mm: number, requested: string) {
  // Always retain the published value and unit. Converting a whole number
  // of millimetres to centimetres or metres needs no rounding.
  const original = mm + ' 毫米';
  if (/厘米|CM/.test(requested)) return mm / 10 + ' 厘米（' + original + '）';
  if (/几米|多少米|多长米|多少M(?!M)/.test(requested)) return mm / 1000 + ' 米（' + original + '）';
  return original;
}

const chooseBook = '随车手册封面是哪一版？';
const confirmBook = '随车手册封面上的编号和版次是什么？';

function clarification(understanding: string): DiagnosticReply {
  return {
    topic: '6M-2104 · 外形尺寸', understanding, supportLevel: 'none', causes: [], suggestions: [],
    questions: [{ text: confirmBook }], sourceNote: '',
  };
}

/** Keep conflicting G4 and unqualified machine selections on the
 * clarification path. A book number alone does not change a saved machine. */
export function dimensionConflict(model?: string): DiagnosticReply {
  return {
    ...clarification('已选机型' + (model ? ' ' + model : '') + ' 与提问中的版本不一致。6M-2104 和 6M-2104(G4) 的尺寸表不同。'),
    questions: [{ text: '请按铭牌核对设备栏里的完整型号。若是 G4，随车手册是否为 OMAL249104，且整机序列号从 100001 起？' }],
  };
}

// This is a direct reading of the same two pages as the exhibit. Never
// supply a guessed archive ID, diagnose from a drawing, or apply it to
// another version. Accept a single follow-up confirming the book only.
export function dimensionInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext): DiagnosticReply | undefined {
  const last = history.at(-1);
  if (last?.role !== 'user' || last.content.length > 160 || scope.engineModel || scope.faultCodes?.length ||
      scope.machineType && scope.machineType !== '拖拉机' || scope.brand && canonicalBrand(scope.brand) !== '约翰迪尔') return;
  const model = tidy(scope.model ?? '').replace(/[()]/g, '');
  let input = tidy(last.content);
  const confirmation = plate.exec(input)?.[1] ?? /^不是(?:G4是(H1)|H1是(G4))$/.exec(input)?.slice(1).find(Boolean);
  if (confirmation && history.at(-2)?.role === 'assistant' && history.at(-3)?.role === 'user') {
    const previous = history.at(-3)!.content;
    if (previous.length > 160) return;
    input = tidy(previous);
    // Question → machine → book. Read the requested field only from the
    // earlier user question, never a proposed value in an assistant reply.
    if (/^6M-?2104(?:G4)?$/.test(model) &&
        oneMachine.exec(selectMachine(previous))?.[1].replace(/[-()]/g, '') === model.replace('-', '') &&
        history.at(-4)?.role === 'assistant' && history.at(-5)?.role === 'user') {
      const earlier = measurement(history.at(-5)!.content);
      if (earlier && (!earlier.machines.length || earlier.machines.length === 2 &&
          earlier.machines.some(v => oneMachine.exec(v)![1].replace(/[-()]/g, '') === model.replace('-', '')))) input = earlier.field;
    }
  }
  if (!wheelbase.test(input) && !length.test(input)) return;
  // A quoted cover may follow the requested dimension. Retain it so a
  // contradictory cover or serial still reaches the edition check below.
  input = input.replace(/((?:轴距|总长|整车长度|总长度|车长|机身长度)(?:是?多少|多长)?)(OMAL235255(?:H1)?|OMAL249104(?:15SEP2026)?)$/, '$2的$1');
  if (!series.test(input) && !/^6M-?2104(?:G4)?$/.test(model)) return;
  if (model && !/^6M-?2104(?:G4)?$/.test(model)) return;
  const match = input.match(specifications);
  if (!match || match.length > 2) return;
  // Account for the entire message, including implied market, serial,
  // tires and the requested field. No open-ended repair or travel query.
  const remainder = input.replace(/^(?:请问|麻烦|帮我|我想问|我想知道|能帮我|查一下|查查|看看|我这台|这台|这车|我的|约翰迪尔|迪尔|JOHNDEERE|JD){0,8}/, '')
    .replace(/^6M-?2104/, '').replace(/[()]/g, '')
    .replace(/^(?:的|中国版|国四|G4|MR47|手册|操作手册|型号|版|是|OMAL235255|H1|OMAL249104|15SEP2026|(?:整机)?序列号(?:为|从)?\d{6}起?|第(?:500A-1|145-1)页|PDF第(?:310|123)页){0,15}/, '')
    .replace(/^(?:轴距|整车长度|总长度|总长|车长|机身长度)(?:(?:和|及|与)?(?:轴距|整车长度|总长度|总长|车长|机身长度))?/, '');
  if (!suffix.test(remainder)) return;
  const text = input + (confirmation ?? '');
  const h1 = /OMAL235255|H1/.test(text);
  const g4 = /G4|国四|OMAL249104|15SEP2026|MR47/.test(text) || model.endsWith('G4');
  const serial = /序列号(?:为|从)?(\d{6})/.exec(text)?.[1];
  if (h1 && g4 || serial && (!g4 || Number(serial) < sixM.g4.minimumSerial) ||
      /(?:500A-1|310)页/.test(input) && !g4 || /(?:145-1|123)页/.test(input) && !h1) {
    return clarification('给出的版次、页码或序列号不能对应到同一张尺寸表，先别用这组数值选配机具。');
  }
  const books = g4 ? [sixM.g4] : h1 ? [sixM.h1] : [sixM.h1, sixM.g4];
  const compare = books.length > 1;
  const rows = books.map(book => {
    const values = [wheelbase.test(input) && '轴距 ' + formatMillimetres(book.wheelbase, remainder),
      length.test(input) && '总长 ' + formatMillimetres(book.length, remainder)].filter(Boolean);
    const label = book === sixM.h1 ? '6M-2104（H1 版）' : '6M-2104(G4)（序列号 100001 起）';
    return label + '的' + values.join('，') + '。';
  });
  return {
    topic: '6M-2104 · 外形尺寸', supportLevel: 'reference_only',
    understanding: (compare ? '两版手册的尺寸不同。\n' : '') + rows.join('\n'),
    causes: [], suggestions: [],
    questions: compare ? [{ text: chooseBook, options: books.map(b => b.book) }] : [],
    sourceNote: books.map(b => dimensionCitation(b) + ' · ' + b.source).join('\n'),
  };
}

const oneMachine = /^(?:东方红|YTO|约翰迪尔|迪尔|JD)?((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{2,17}(?:\(G4\))?)(?:拖拉机)?$/;
const revision = /^(?:更正|不对|我刚才说错了|我说错了)?(?:我这台|我的车|我的|我这车|先看|先查|这台)?(?:是|型号是)?/;
const intro = /^(?:请问|能不能帮我查一下|给我查一下|帮我查一下|查一下|查查|想问一下|那)?(?:我这个|我这台|这台车|这台|这车|我的车是|我的|我这车)?(?:拖拉机)?的?/;
const physical = /(?:轴距|车长|总长|整机长度|整车长度|车宽|整车宽度|整机宽度|离地间隙|前轮距|后轮距)/;

function measurement(text: string) {
  if (text.length > 128) return;
  const words = tidy(text).replace(intro, '').replace(/[呀啊]$/, '');
  const start = words.search(physical);
  const lead = start > 0 ? words.slice(0, start).replace(/的$/, '') : '';
  const field = words.slice(Math.max(0, start)).replace(/^总长度/, '总长').replace('分别', '')
    .replace(/^(轴距|车长|整车长度|总长)(?:是|为)?\d{4}(?:还是\d{4})?(?:毫米|MM)?吗?$/, '$1是多少');
  const label = measurementField(field);
  if (!label || start < 0 && !/车|拖拉机/.test(text)) return;
  const machines = lead ? lead.split(/和|与/) : [];
  if (machines.length > 2 || machines.some(name => !oneMachine.test(name))) return;
  return { field, label, machines };
}

function selectMachine(value: string) {
  return tidy(value).replace(revision, '').replace(/这个型号$/, '');
}

/** Resolve only a closed scalar/table question. User text and device
 * selection stay unchanged. Never use an answer suggested by the assistant. */
export function measurementTurn(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext):
    { question?: string; reply?: DiagnosticReply; missing?: DiagnosticReply } | undefined {
  const last = history.at(-1);
  if (last?.role !== 'user' || last.content.length > 128 || scope.engineModel || scope.faultCodes?.length ||
      scope.machineType && scope.machineType !== '拖拉机') return;
  const model = tidy(scope.model ?? '');
  const user = (back: number) => history.at(-back)?.role === 'user' ? history.at(-back)!.content : '';
  const previous = history.at(-2)?.role === 'assistant' ? user(3) : '';
  const current = measurement(last.content);
  const before = measurement(previous);
  const lastMeasure = before ?? (oneMachine.test(selectMachine(previous)) ? measurement(user(5)) : undefined);
  const updated = /^(?:我|这车|我这台|其实|实际|是|已经|还|也){0,4}(?:国四|国三|改装过|改过|改款|有改装|后期改的)(?:车|的|了)?$/.test(tidy(last.content));
  if (lastMeasure && updated || /^(?:东方红|YTO)?LF(?:804|904|954)S(?:国三|国四|改装后|改款)的?(?:轴距|车长|车宽|总长)(?:是多少|多少|多长|多宽)?$/.test(tidy(last.content))) {
    return { reply: { ...clarification('版本或改装情况会影响尺寸。请先核对随车资料，不要沿用其他配置的数值。'),
      topic: '核对尺寸表适用条件' } };
  }
  // Declining to identify the book is different from being unsure of the
  // machine. Don't ask for a second plate or select a print on the user's behalf.
  const promptText = history.at(-2)?.role === 'assistant' ? history.at(-2)!.content : '';
  if (lastMeasure && (promptText.includes(chooseBook) || promptText.includes(confirmBook)) &&
      /^(?:补充:)?(?:不清楚|不知道|不记得|没看清|看不清|不确定|手边没有|没带|没有|找不到)(?:是哪一版|手册|说明书|版次|版本)?$/.test(tidy(last.content))) {
    return { reply: { topic: '核对尺寸表适用条件', supportLevel: 'none', sourceNote: '',
      understanding: '先不选用具体尺寸。找到随车手册后，核对封面的编号、版次和适用机型。若标有序列号范围，也要与本机核对。',
      questions: [], suggestions: [], causes: [] } };
  }
  if (before && /^(?:不知道|不清楚|不记得|看不清)(?:啥|什么|是啥)?(?:牌子|机型|型号)?$/.test(tidy(last.content))) {
    return { reply: { topic: '核对' + before.label, understanding: '先找随车说明书封面，或在安全停机后查看整机铭牌。',
      questions: [{ text: '能看清哪些字母或数字？请按原样发来，不必提供完整出厂编号。' }],
      supportLevel: 'none', suggestions: [], causes: [], sourceNote: '' } };
  }
  const answer = selectMachine(last.content);
  const selected = !current && oneMachine.exec(answer);
  if (selected && /^(?:约翰迪尔|迪尔|JD)/.test(answer) && /^LF(?:804|904|954)S$/.test(model)) return;
  const asked = current ?? (selected ? before : undefined);
  if (!asked) return;
  const { field, label, machines } = asked;
  const prompt = (text: string, question: string): { reply: DiagnosticReply } => ({
    reply: { topic: '核对' + label, understanding: text, questions: [{ text: question }],
      supportLevel: 'none', suggestions: [], causes: [], sourceNote: '' },
  });
  if (current && machines.length === 2) return prompt('你问到了两台车，' + label + '要按各自的手册核对。',
    '先查哪台车？请说一下完整型号。');
  if (!model) return prompt(label + '随车型和配置变化。', '铭牌上的品牌和完整型号是什么？');
  const missing = { missing: prompt('还没有核对到这台车在当前配置下的' + label + '。', confirmBook).reply };
  const compact = (s: string) => s.replace(/[-()]/g, '');
  if (!current && (!selected || compact(selected[1]) !== compact(model))) return missing;
  if (current && machines.length && compact(oneMachine.exec(machines[0])![1]) !== compact(model)) return missing;
  if (!current && /^6M-?2104(?:\(G4\)|G4)?$/.test(model) &&
      (!machines.length || machines.some(name => /^6M-?2104(?:\(G4\)|G4)?$/.test(oneMachine.exec(name)![1])))) {
    const read = dimensionInquiry([{ role: 'user', content: field }], scope);
    if (read) return { reply: read };
  }
  if (!/^LF(?:804|904|954)S$/.test(model) || scope.brand && canonicalBrand(scope.brand) !== '东方红') return missing;
  // The LF table describes January 2017 factory equipment only. Don't
  // forget a previous retrofit, variant, hazard or configuration clause.
  const terms = history.filter(t => t.role === 'user');
  if (terms.length > 3 || terms.slice(0, -1).some((t, index) => {
    const known = measurement(t.content);
    if (!known) return oneMachine.exec(selectMachine(t.content))?.[1] !== model;
    // Resolving a model-only correction reuses just the dimension. A bare
    // follow-up must not silently prefer the saved device over another one.
    if (!current && index === terms.length - 2 || !known.machines.length) return false;
    return known.machines.length !== 1 || oneMachine.exec(known.machines[0])?.[1] !== model;
  })) return missing;
  if (current && machines.length && !/^(?:东方红|YTO)?LF(?:804|904|954)S(?:拖拉机)?$/.test(machines[0])) return;
  const question = '东方红 ' + model + ' 的' + field;
  const cell = domesticRequest(question);
  if (cell && cell.model === model && cell.key.endsWith(label)) return { question };
  return missing;
}
