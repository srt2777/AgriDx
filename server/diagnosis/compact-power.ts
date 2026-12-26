import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { canonicalBrand, serialIsInEdition, type ResolvedScope, type RetrievalContext } from '../knowledge/scope';
import type { KnowledgeChunk } from '../knowledge/types';

// A model alone cannot choose a power table. These selectors identify the
// reviewed rows. The answer and both power units come only from that view.
const books = {
  OMTR122882: { issue: 'E2', minimum: 'NP000001', page: '131', market: '出口', source: 'SRC-JD-2025R-OMTR122882-E2-EXPORT' },
  OMTR139957: { issue: 'J4', minimum: 'RS000001', page: '132', market: '出口', source: 'SRC-JD-2025R-OMTR139957-J4-EXPORT' },
  OMTR135773: { issue: 'E3', minimum: 'NP000001', page: '138', market: '北美', source: 'SRC-JD-OMTR135773-E3-NA' },
  OMTR153282: { issue: 'K5', minimum: 'RS000001', page: '146', market: '北美', source: 'SRC-JD-2025R-OMTR153282-K5' },
} as const;
type Book = keyof typeof books;
const askBook = '随车手册封面上的 OMTR 编号和版次是什么？';
const askSerial = '整机序列号怎么写？请核对已有铭牌记录，不用启动车辆。';
const askPart = '你想查发动机总功率，还是动力输出轴（PTO）的功率？';
const labels = { gross: '发动机总功率', shaft: 'PTO 功率', unclear: '功率' };
type Subject = keyof typeof labels;
type Values = { part: Subject; market?: string; number?: string; issue?: string; serial?: string };
const normal = (s: string) => s.normalize('NFKC').trim().toUpperCase().replace(/[?。!]+$/, '');
const bookId = /(?<![A-Z0-9])OMTR\s*(\d{6})(?:\s*[-,]?\s*(?:版次|ISSUE)?\s*([A-Z]\d))?(?![A-Z0-9])/;
const serialId = /(?:整机序列号|整机号|整机编号|拖拉机序列号|车架号)\s*(?:为|是|:)?\s*([A-Z]{2}\d{6})(?![A-Z0-9])/;
function parse(input: string): Values | undefined {
  if (input.length > 160) return;
  const raw = normal(input);
  const num = raw.match(bookId);
  const serial = raw.match(serialId);
  // Reject any unconsumed descriptive text. A report, negation, a second
  // machine, a proposed value or a mixed request must go to normal routing.
  const region = /(?:英文)?(出口|北美)版?/;
  const q = raw.replace(bookId, '').replace(serialId, '').replace(region, '')
    .replace(/(?<![A-Z0-9])2025R(?![A-Z0-9])/, '')
    .replace(/约翰迪尔|迪尔|英文版|随车|操作手册|使用说明书|说明书|手册|我这台车?|我这辆车?|我这车|我的车?|这台车?|这辆车?|这车|拖拉机|请问|想查一下|帮我查一下|帮我查查|查一下|按|的|[。,\s]/g, '')
    .replace(/(?:啊|呀|呢|来着)$/, '');
  const power = q.match(/^(发动机|引擎|柴油机|动力输出轴|动力输出|PTO输出轴|PTO输出|PTO)?(?:厂家)?(?:估算)?(?:总)?(?:输出)?(?:(?:功率|马力)(?:是|有|为)?(?:多少|多大)?(?:马力|千瓦|匹)?|(?:是|有|为)?(?:多少|几)(?:马力|千瓦|匹|匹马力)|多大马力)$/);
  if (!power) return;
  return {
    part: !power[1] ? 'unclear' : /^(发动机|引擎|柴油机)$/.test(power[1]) ? 'gross' : 'shaft',
    market: raw.match(region)?.[1], number: num ? 'OMTR' + num[1] : undefined, issue: num?.[2], serial: serial?.[1],
  };
}

function step(v: Values) {
  if (v.part === 'unclear') return askPart;
  if (!v.number || !v.issue) return askBook;
  if (!Object.hasOwn(books, v.number)) return;
  const book = books[v.number as Book];
  if (book.issue === v.issue && (!v.market || v.market === book.market) && !v.serial) return askSerial;
}

export function compactPowerInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext) {
  if (scope.model?.trim().toUpperCase() !== '2025R' || canonicalBrand(scope.brand) !== '约翰迪尔') return;
  let start = history.length - 1;
  while (start >= 2 && history.length - start < 7 && history[start - 1].role === 'assistant' &&
      [askPart, askBook, askSerial].some(prompt => history[start - 1].content.includes(prompt))) start -= 2;
  if (start < 0 || history[start].role !== 'user') return;
  const details = parse(history[start].content);
  if (!details || details.number && !Object.hasOwn(books, details.number)) return;
  const label = () => '2025R ' + labels[details.part];
  const ask = (message: string, prompt?: string) => {
    const reply: DiagnosticReply = {
      topic: label(), understanding: label() + '。' + message, supportLevel: 'none', causes: [], suggestions: [],
      questions: prompt ? [{ text: prompt }] : [], sourceNote: '需按随车手册和整机序列号确认。',
    };
    return { reply };
  };
  for (let i = start + 2; i < history.length; i += 2) {
    const previous = history[i - 1].content;
    const prompt = step(details);
    if (!prompt || !previous.includes(label()) || !previous.includes(prompt) || history[i].role !== 'user') return;
    const value = normal(history[i].content).replace(/^补充[:：]?\s*/, '');
    if (/^(?:我(?:也|还)?)?(?:不清楚|不知道|没带|没带手册|手边没有|没看清|看不清|不确定)$/.test(value)) {
      return ask('可稍后提供手册封面和整机编号记录。无需试车或拆检。');
    }
    if (prompt === askPart) {
      if (/^(?:发动机|发动机总功率|引擎|柴油机)$/.test(value)) details.part = 'gross';
      else if (/^(?:PTO|动力输出轴?|输出轴)(?:的?功率)?$/.test(value)) details.part = 'shaft';
      else return;
    } else if (prompt === askBook) {
      const match = value.match(bookId);
      const issue = value.match(/^(?:版次)?([A-Z]\d)$/)?.[1];
      if (details.number && issue) details.issue = issue;
      else {
        if (!match || match[0] !== value) return;
        const next = 'OMTR' + match[1];
        if (details.number && details.number !== next) return;
        details.number = next;
        details.issue = match[2];
      }
    } else {
      const serial = value.match(/^(?:(?:整机序列号|整机号|整机编号|车架号)(?:是|为|:)?\s*)?([A-Z]{2}\d{6})$/);
      if (!serial) return;
      details.serial = serial[1];
    }
  }
  const prompt = step(details);
  if (prompt === askPart) return ask('发动机和动力输出轴的数值分开列。', prompt);
  if (prompt === askBook) return ask('同一机型有多版规格表，需先确认随车手册。', prompt);
  if (prompt === askSerial) return ask('该版有整机序列号起点，需核对是否覆盖你的车。', prompt);
  if (!details.number || !Object.hasOwn(books, details.number)) return ask('请核对随车手册编号，目前没有找到这一版对应的功率规格表。');
  const book = books[details.number as Book];
  if (details.market && details.market !== book.market || details.issue !== book.issue || !details.serial || !serialIsInEdition(details.serial, book.minimum)) {
    return ask('手册编号、版次或整机序列号未匹配，请核对封面和整机铭牌记录。');
  }
  const question = (book.market === '出口' ? '2025R 英文出口版操作手册 ' : '2025R 北美版随车手册 ') + details.number + ' ' + details.issue +
    '，整机序列号 ' + details.serial + '。' + (details.part === 'shaft' ? '动力输出功率' : labels[details.part]) + '是多少？';
  // On E3, 整机序列号 + 发动机 can also match a no-travel fault row.
  // Use the reviewed synonym for retrieval while preserving the full question.
  const query = book.issue === 'E3' ? question.replace('发动机总功率', '总马力') : question;
  return { question, query };
}

export function compactPowerField(question: string, scope: ResolvedScope) {
  const v = parse(question);
  if (!v || v.part === 'unclear' || !v.number || !Object.hasOwn(books, v.number) ||
      v.number !== scope.manualNumbers?.[0] || !v.serial || v.serial !== scope.machineSerial ||
      scope.models[0]?.toUpperCase() !== '2025R') return;
  const { minimum, issue, page, source, market } = books[v.number as Book];
  if (v.market !== market || v.issue !== issue || !serialIsInEdition(v.serial, minimum)) return;
  const locator = 'PDF物理第' + page + '页，印刷第400-1页';
  return (chunk: KnowledgeChunk) => {
    if (chunk.entryType !== '机型资料' || chunk.sourceId !== source || chunk.requiredManualNumber !== v.number ||
        !chunk.locator?.startsWith(locator) || chunk.pages?.pdf !== page || !chunk.models?.includes('2025R') ||
        !chunk.version?.startsWith(v.number + ' ' + issue + ' ') || !chunk.version.includes(market + '版')) return;
    // The K5 source predates structured issuance and serial fields. It has
    // both identifiers in its own reviewed scope; never borrow a sibling's.
    if (issue === 'K5') {
      if (!chunk.scopeBoundary?.includes('从 ' + minimum + ' 起、英文 ' + v.number + ' ' + issue + '。') ||
          chunk.requiredManualIssue && chunk.requiredManualIssue !== issue ||
          chunk.minimumMachineSerial && chunk.minimumMachineSerial !== minimum) return;
    } else if (chunk.requiredManualIssue !== issue || chunk.minimumMachineSerial !== minimum) return;
    const rows = [...chunk.text.matchAll(/^- 图表查值：([^｜\n]+)｜([^\r\n]+)$/gm)];
    if (rows.length !== 1 || !rows[0][1].split('、').includes(labels[v.part].replace(/\s/g, ''))) return;
    const fact = rows[0][2];
    if (!chunk.text.includes('- 手册要点：' + fact + '\n') || !fact.startsWith(issue + ' ')) return;
    const caption = market + '版（' + minimum + ' 起）';
    if (market === '出口' && !fact.startsWith(issue + ' ' + caption)) return;
    return { fact, citation: '2025R · ' + v.number + ' ' + issue + ' ' + caption + ' · ' + locator };
  };
}
