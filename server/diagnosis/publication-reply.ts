import { editionPoint } from './printed-editions';
import { assessSuggestedAction } from './answerGuard';
import { spokenTableTopic } from '../knowledge/operator-language';
import type { ChatKnowledgeSource, ChatResponse } from '../../shared/chat';
import { handoffKind, publicationRequest, verifiedPoint, type PublicationRequest } from '../knowledge/publication-lookup';
import type { KnowledgeChunk } from '../knowledge/types';
import type { RetrievalContext } from '../knowledge/scope';

const kitClarification = '请补充套件号和零件号';
const explicitCode = /^(?:套件号?|件号|零件号|物料号|是|就|查|用)?\s*[:：]?\s*([a-z0-9]{4,26})[。?.？!！]*$/i;

/** Only carry a code from the user's immediately preceding neutral lookup.
 * Never parse a previous AI answer, or a previous machine, as a new part ID. */
export function publicationTurn(history: { role: string; content: string }[], selected: RetrievalContext) {
  const latest = history.at(-1)!.content.trim();
  const direct = publicationRequest(latest, selected);
  // “帮我看看手册怎么说” alone is not a page request when the
  // entire utterance describes a recognized operating symptom.
  if (direct?.kind === 'passage' && spokenTableTopic(latest)) return;
  if (history.length === 1) return direct;
  const previous = history.at(-2);
  const priorUser = history.at(-3);
  if (previous?.role === 'assistant' && previous.content.startsWith(kitClarification) && priorUser?.role === 'user') {
    const prior = publicationRequest(priorUser.content, selected);
    const code = explicitCode.exec(latest)?.[1];
    if (prior?.kind === 'kit' && prior.keys.length === 1 && code && /\d/.test(code) && /[a-z]/i.test(code)) {
      return publicationRequest(prior.question + ' ' + code, selected);
    }
  }
  if (previous?.role === 'assistant' && priorUser?.role === 'user' &&
      /^(?:查到多个版本，请核对封面|这本手册里有多处相关说明|这个标号对应多幅图)/.test(previous.content)) {
    const prior = publicationRequest(priorUser.content, selected);
    const additional = /^(?:印次|版本|版次|手册号|图号|是)?\s*[:：]?\s*((?:[A-Z]{2,}\d+[A-Z]?\s*)?(?:[A-Z]\d{1,2}|\d{2}[a-z]{3}\d{2,4})?|(?:PDF|印刷)?第?\s*\d+(?:[.-]\d+)?\s*页)[。?.？!！]*$/i.exec(latest)?.[1];
    if (prior && additional?.trim()) return publicationRequest(prior.question + ' ' + additional, selected);
  }
  // An explicit new publication can be read without inferring a machine
  // from a stale discussion. Ongoing diagnostic checkpoints are excluded.
  return direct && (direct.id || direct.keys.length > 1 || direct.issue) ? direct : undefined;
}

/** A printed path is a description of the drawing, never a repair plan.
 * Require a complete, neutral question, an unambiguous passage and an exact
 * component-number binding. Mixed reports stay on the ordinary safety route. */
export function pneumaticDiagram(request: PublicationRequest, rows: KnowledgeChunk[]) {
  if (request.kind !== 'passage' || rows.length !== 1) return;
  const words = request.subject?.normalize('NFKC').replace(/[\s,，]/g, '');
  const asked = words && /^(?:请问)?(?:型)?的?(?:随车)?(?:使用|操作)?(?:手册|说明书)(?:里|中|上|里面|上面)?压缩空气(?:是)?(?:(?:通过|经过|经由|沿着)(?:什么|哪条管路)|怎么|如何)(?:到达?|进入|送到|流到)(?:制动阀|刹车阀)(?:\((\d{1,3})\)|(\d{1,3}))(?:的)?[?。]?$/.exec(words);
  const row = rows[0];
  if (!asked || !verifiedPoint(row) || assessSuggestedAction(request.question).restricted) return;
  const fact = detail(row, '手册要点');
  const path = /^Compressed air (?:passes|flows) from the (?:tank|air reservoir) to the brake valve \((\d{1,3})\) via the (?:piping|pipes)\.$/i.exec(fact);
  if (!path || path[1] !== (asked[1] ?? asked[2]) || !row.locator || !row.version) return;
  const section = detail(row, '小节');
  const single = /\bSingle-line pneumatic drive\b/i.test(section);
  const text = (single ? '单管路挂车气制动系统中，' : '按这张图，') +
    '压缩空气从储气筒经管路到达制动阀（' + path[1] + '）。仅说明原图中的流向。';
  const source = [row.version, row.locator, section].filter(Boolean).join(' · ') + ' ' + row.entryId;
  return { text, source, entry: { ...row, diagnosticEvidence: false as const, applicability: 'pending' as const } };
}

function answer(content: string, knowledgeSources: ChatKnowledgeSource[] = []): ChatResponse {
  return { choices: [{ message: { role: 'assistant', content } }], provider: 'knowledge-base',
    model: 'manual-reference', answerMode: 'local-evidence', fellBack: false,
    knowledgeChunks: knowledgeSources.length, knowledgeSources };
}

function detail(row: KnowledgeChunk, key: string) {
  const prefix = '- ' + key + '：';
  return row.text.split('\n').find(line => line.startsWith(prefix))?.slice(prefix.length).trim() ?? '';
}

// Only render a translation when the entire original sentence fits the
// grammar. Copy each captured position from the source, in printed order.
function indicatorText(point: string) {
  const list = (value: string) => value.match(/\d+/g)!.join('、');
  const on = /^Indicator lights (\d+(?:(?:, | and )\d+)*) should flash and (\d+(?:(?:, | and )\d+)*) should glow as soon as the main switch is turned on\.$/i.exec(point);
  if (on) return '主开关刚接通时，' + list(on[1]) + ' 号指示灯应闪烁，' + list(on[2]) + ' 号灯应亮起。';
  const end = /^With main switch in end position, lights (\d+(?:(?:, | and )\d+)*) should glow\.$/i.exec(point);
  if (end) return '主开关在末端位置时，' + list(end[1]) + ' 号指示灯应亮起。';
}

function pointText(row: KnowledgeChunk, english: boolean) {
  const original = detail(row, '手册要点');
  const helper = !english && (indicatorText(original) || detail(row, '中文辅助'));
  const caption = detail(row, '图注对照');
  const context = detail(row, '上下文') || detail(row, '原文定位');
  const source = detail(row, '同段提示');
  return [...new Set([helper, original, context, caption, source].filter(Boolean))].join('\n\n');
}

function citation(row: KnowledgeChunk, english: boolean): ChatKnowledgeSource {
  return {
    entryId: row.entryId, sourceId: row.sourceId, heading: row.heading, source: row.source,
    entryType: row.entryType, evidenceKind: 'archive', evidenceLabel: english ? 'Verified manual · Reference' : '已核验手册 · 查阅',
    sourceIndexed: true, referenceVerification: 'verified', applicability: 'pending',
    usage: 'reference-only', diagnosticEvidence: false, locator: row.locator, version: row.version,
    scopeBoundary: row.scopeBoundary, answerScope: detail(row, '适用条件'), sourceTitle: row.sourceTitle,
    pages: { ...row.pages }, models: row.models?.slice(), status: row.status,
  };
}

export function publicationReply(request: PublicationRequest, matches: KnowledgeChunk[], english = false) {
  if (!matches.length || matches.some(row => !verifiedPoint(row))) {
    return answer(english ? 'Check the publication, edition, page, model and selected codes.'
      : '没有找到同时符合这些条件的已核验原条。请核对原件编号、印次、页码和所选机型。');
  }
  const row = matches[0];
  const kind = handoffKind(row.entryId);
  if (!request.id && kind === 'kit') {
    const part = row.entryId!.split('-').at(-1)!;
    if (matches.length !== 1 || request.keys.length < 2 || !request.keys.some(key => key.endsWith('｜' + part))) {
      return answer(kitClarification + '中缺的那一个。相同件号在不同套件里的数量可能不同。');
    }
  }
  if (matches.length > 1) {
    if (request.kind === 'label') return answer('这个标号对应多幅图。请补充手册号、印次、页码和图号中缺少的信息。');
    const adjacent = matches.every(item => item.sourceId === row.sourceId && item.version === row.version &&
      item.locator === row.locator && detail(item, '适用条件') === detail(row, '适用条件') &&
      detail(item, '整理边界') === detail(row, '整理边界'));
    // Do not fuse values from different pages, editions or configurations.
    if (matches.length > 3 || !adjacent) {
      const editions = [...new Set(matches.map(item => item.version))];
      return answer(editions.length === 1 ? '这本手册里有多处相关说明。请补充页码、指示灯名称或当时的操作位置。'
        : '查到多个版本，请核对封面上的手册号和印次。' +
          (editions.length <= 3 ? '可选版本有 ' + editions.join('、') + '。' : ''));
    }
  }
  const points = matches.map(item => editionPoint(item, detail(item, '手册要点'), detail(item, '适用条件'), english));
  if (points.includes('') || (matches.length > 1 && points.some(Boolean))) {
    return answer(english ? 'Check the original publication, edition and page before use.'
      : '请先核对随车手册的编号、印次和原页，暂不套用其他版本。');
  }
  const statements = points[0] ?? matches.map(item => pointText(item, english)).join('\n\n');
  const limits = [detail(row, '适用条件'), detail(row, '整理边界')].join('\n');
  const location = [row.version, row.locator].join(' · ');
  return answer([statements, limits, location].join('\n\n'), matches.map(item => citation(item, english)));
}
