import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { archiveModelKey, canonicalBrand, resolveScope, type RetrievalContext } from '../knowledge/scope';
import { wheelTableSubjects } from '../knowledge/wheel-table';

type Intake = { question?: string; reply?: DiagnosticReply };
const details = {
  spacer: {
    text: '这组车轮有隔套吗？没有就说无隔套，有的话请报隔套厚度，带上毫米。',
    format: /^(?:无|没有|不带)(?:隔套)?$|^(30|44|60|111)(?:mm|毫米)(?:隔套)?$/i,
    before: /[a-h]\s*(?:位|栏|列)/i,
    field: (value: string) => value ? value + ' mm 隔套' : '无隔套',
  },
  column: {
    text: '轮距图上对应哪个位置？请报 A 到 H 的字母。',
    format: /^([a-h])(?:位|栏|列|位置)?$/i,
    before: /(?:的)?(?:轮距|中心线间距)/,
    field: (value: string) => value.toUpperCase() + ' 位',
  },
  index: {
    text: '轮胎的载荷指数 LI 和速度符号怎么写？请把数字后的字母和斜杠一起抄下。如果标的是层级，请写全，例如 10PR。',
    format: /^(?:li)?(\d{3}(?:a8(?:\/[bd])?|a2|[bd])|\d{1,2}pr)$/i,
    before: /(?:的)?(?:允许的?轴荷|轴荷上限|两胎合计承载能力)/,
    field: (value: string) => (/pr$/i.test(value) ? '层级 ' : 'LI ') + value.toUpperCase(),
  },
};

// Ask only for a single missing field, and only for a row whose remaining
// selectors form a complete request. No placeholder ever goes to retrieval.
function missing(text: string) {
  const noSpacer = !/隔套/.test(text);
  const noIndex = !/LI\s*\d/i.test(text);
  for (const name of ['spacer', 'column', 'index'] as const) {
    const field = details[name];
    if (name === 'spacer' && !noSpacer || name === 'column' && noSpacer || name === 'index' && !noIndex) continue;
    const offset = text.search(field.before);
    if (offset < 0) continue;
    const insert = (value: string) => text.slice(0, offset) + '，' + field.field(value) + '，' + text.slice(offset);
    const probe = name === 'index' ? '100D' : name === 'column' ? 'A' : '';
    if (wheelTableSubjects(insert(probe)).size === 3) return { field, insert };
  }
}

function weightInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext, model: string): Intake | undefined {
  const topic = model + ' 未加配重表';
  const prev = history.at(-2);
  const resume = prev?.role === 'assistant' && prev.content.includes(topic) && history.at(-3)?.role === 'user';
  const question = history.at(resume ? -3 : -1)!.content.normalize('NFKC').trim();
  if (!question.includes('配重')) return;
  if (!resume && wheelTableSubjects(question).size === 3) return { question };
  // Ask for a missing selector only when replacing just this one field
  // makes the rest of the lookup unambiguous.
  const seven = model.startsWith('7R');
  const pounds = model.startsWith('9');
  const prompt = seven ? '后轮是单胎还是双胎？请核对同一张表中的后胎栏。' : pounds ? '表中写的是单胎、双胎还是三联胎？' : '手册的轮胎组号是多少？请核对 47 组或 48 组。';
  const offset = question.search(pounds ? /(?:\d{3}\/\d{2}|\d{2}\.\d)r\d{2}/i : /\d{3}\/\d{2}\/?r\d{2}/i);
  if (offset < 0) return;
  const insert = (detail: string) => seven
    ? question.replace(/后胎\s*(?:if|vf)?\d{3}\/\d{2,3}r\d{2}(?:hd)?/i, value => value + ' ' + detail)
    : pounds
    ? question.replace(/(?:\d{3}\/\d{2}|\d{2}\.\d)r\d{2}/i, value => value + ' ' + detail)
    : question.slice(0, offset) + detail + ' 组 ' + question.slice(offset);
  if (wheelTableSubjects(insert(pounds || seven ? '单胎' : '47')).size !== 3) return;
  const identity = resolveScope(question, scope);
  if (identity.ambiguous || identity.identityConflict || identity.customBuild || identity.nonEnglishManual ||
      identity.models.length !== 1 || identity.models[0] !== model.toLowerCase() ||
      identity.manualNumbers?.length !== 1 || identity.manualIssues?.length !== 1) return;
  if (!resume) return { reply: { topic, understanding: topic + '。还差一项才能定位表格。',
    supportLevel: 'none', questions: [{ text: prompt }], suggestions: [], causes: [], sourceNote: '' } };
  if (!prev.content.includes(prompt)) return;
  const answer = history.at(-1)!.content.normalize('NFKC').trim().replace(/\s/g, '');
  const match = (seven ? /^(单胎|双胎)[。.]?$/ : pounds ? /^(单胎|双胎|三胎|三联胎)[。.]?$/ : /^(?:第)?(47|48)(?:组)?[。.]?$/).exec(answer);
  if (!match) return;
  const completed = insert(match[1]);
  return wheelTableSubjects(completed).size === 3 ? { question: completed } : undefined;
}

export function wheelInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext): Intake | undefined {
  const model = scope.model && archiveModelKey(scope.model).toUpperCase();
  if (model && /^(?:[89]\d{3}R?|7R\d{3})$/.test(model) && canonicalBrand(scope.brand) === '约翰迪尔' &&
      !scope.engineModel && !scope.faultCodes?.length && history.at(-1)?.role === 'user') return weightInquiry(history, scope, model);
  if (!model || !/^[56]\d{3}[RM][CL]?$/.test(model) || canonicalBrand(scope.brand) !== '约翰迪尔' ||
      scope.engineModel || scope.faultCodes?.length || history.at(-1)?.role !== 'user') return;
  const topic = model + ' 整机轮胎表';
  const previous = history.at(-2);
  const resume = previous?.role === 'assistant' && previous.content.includes(topic) && history.at(-3)?.role === 'user';
  const question = history.at(resume ? -3 : -1)!.content.normalize('NFKC').trim();
  if (!/多位置|允许的?轴荷|轴荷上限|两胎合计承载能力/.test(question)) return;
  if (!resume && wheelTableSubjects(question).size === 3) return { question };
  const step = missing(question);
  if (!step) return;
  const identity = resolveScope(question, scope);
  if (identity.ambiguous || identity.identityConflict || identity.customBuild || identity.nonEnglishManual ||
      identity.models.length !== 1 || identity.models[0] !== model.toLowerCase() ||
      identity.manualNumbers?.length !== 1 || identity.manualIssues?.length !== 1) return;
  const reply = (understanding: string, ask = false): Intake => ({
    reply: { topic, understanding: topic + '。' + understanding, supportLevel: 'none',
      questions: ask ? [{ text: step.field.text }] : [], suggestions: [], causes: [], sourceNote: '' },
  });
  if (!resume) return reply('还差一项才能确定表格里的读数。', true);
  if (!previous.content.includes(step.field.text)) return;
  const raw = history.at(-1)!.content.normalize('NFKC').trim().replace(/\s/g, '').replace(/[。.]$/, '');
  if (/^(?:不清楚|不知道|不知道了|暂时不清楚|没看清)$/.test(raw)) return reply('缺少这个条件，请先核对记录，不套用相邻档位。');
  const match = step.field.format.exec(raw);
  if (!match) return;
  const completed = step.insert(match[1] ?? '');
  return wheelTableSubjects(completed).size === 3 ? { question: completed } : undefined;
}
