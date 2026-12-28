import type { DiagnosticReply } from '../../shared/diagnosis';
import { dimensionCitation, sixM } from '../../shared/deere-6m-dimensions';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, type RetrievalContext } from '../knowledge/scope';

const tidy = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。？！?!、]/g, '').replace(/[‑–—]/g, '-');
const series = /6M-?2104/;
const plate = /^(?:我这台|这台|我的是|是|写的是|铭牌上是|手册是)?(OMAL235255(?:H1)?|H1|OMAL249104(?:15SEP2026)?|G4)$/;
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

function clarification(understanding: string): DiagnosticReply {
  return {
    topic: '6M-2104 · 外形尺寸', understanding, supportLevel: 'none', causes: [], suggestions: [],
    questions: [{ text: '随车手册封面上的编号和版次是什么？' }], sourceNote: '',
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
  const confirmation = plate.exec(input)?.[1];
  if (confirmation && history.at(-2)?.role === 'assistant' && history.at(-3)?.role === 'user') {
    const previous = history.at(-3)!.content;
    if (previous.length > 160) return;
    input = tidy(previous);
  }
  if (!wheelbase.test(input) && !length.test(input)) return;
  if (!series.test(input) && !/^6M-?2104(?:G4)?$/.test(model)) return;
  if (model && !/^6M-?2104(?:G4)?$/.test(model)) return;
  const match = input.match(specifications);
  if (!match || match.length > 2) return;
  // Account for the entire message, including implied market, serial,
  // tires and the requested field. No open-ended repair or travel query.
  const remainder = input.replace(/^(?:请问|麻烦|帮我|我想问|我想知道|能帮我|查一下|查查|看看|这台|这车|我的|约翰迪尔|迪尔|JOHNDEERE|JD){0,8}/, '')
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
    questions: compare ? [{ text: '随车手册封面是哪一版？', options: books.map(b => b.book) }] : [],
    sourceNote: books.map(b => dimensionCitation(b) + ' · ' + b.source).join('\n'),
  };
}
