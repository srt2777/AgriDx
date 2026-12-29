import type { DiagnosticReply } from '../../shared/diagnosis';
import { isPrintedCause } from '../../shared/retrieval-symptoms';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { archiveApplicability, archiveModelKey, type ResolvedScope, type RetrievalContext } from '../knowledge/scope';
import type { KnowledgeChunk } from '../knowledge/types';
import { assessSuggestedAction } from './answerGuard';
import { UNCERTAIN_SCOPE } from './router';
import type { Section } from './symptom-table';

const compact = (s: string) => s.normalize('NFKC').toUpperCase().replace(/\s/g, '');
const title = (c: KnowledgeChunk) => /^- 故障现象：(.+?)。?$/m.exec(c.text)?.[1];
const condition = (c: KnowledgeChunk) => /^- 适用条件：(.+)$/m.exec(c.text)?.[1];

/** A documentary question, never an inferred malfunction. Remove at
 * most the matching prefix. Any denial, different plate, configuration,
 * action or second symptom must stay in the wording and prevent a match. */
export function causeRequest(question: string, scope: RetrievalContext) {
  if (!scope.model || !scope.brand || scope.engineModel || scope.faultCodes?.length ||
      scope.model.includes('系列') || question.length > 160 ||
      !/(?:手册|说明书|故障表|原表)/.test(question) || !question.includes('原因') ||
      assessSuggestedAction(question).restricted) return;
  const model = scope.model.toUpperCase();
  const brand = compact(scope.brand);
  let q = compact(question).replace(/[?。!]+$/, '').replace(/^(?:请问|请查|请帮我查)?(?:我的这台|我这台|我的是|这台车|我的车|这是)?/, '');
  for (const plate of [brand + compact(model), compact(model)]) {
    if (!q.startsWith(plate)) continue;
    q = q.slice(plate.length).replace(/^[,:的]/, '');
    break;
  }
  // “制动力不足的原因有哪些” names the same field in reverse order.
  // Keep every other word for the exact printed-subject comparison.
  q = q.replace(/的(?:可能)?原因(?:都?有|是)(哪些|什么|哪几种)$/, '$1原因');
  const match = /^(?:(?:手册|说明书|故障表|原表)(?:里|上|中)?(?:写的|列的|说的|说|[:，,])?(.+?)|(.+?)[,]?(?:手册|说明书|故障表|原表)(?:里|上|中)?(?:写了|列了|列出|提到|说的)?)(?:的)?(?:有|是|都有)?(?:哪些|什么|哪几种)(?:可能的?)?原因$/.exec(q);
  if (!match) return;
  const subject = (match[1] ?? match[2]).replace(/^「(.+)」$|^“(.+)”$/, '$1$2');
  return { subject, brand: scope.brand, model };
}

type Request = NonNullable<ReturnType<typeof causeRequest>>;

export function matchesCause(request: Request, c: KnowledgeChunk) {
  return isPrintedCause(c) && c.brand === request.brand &&
    c.models?.some(model => compact(model) === compact(request.model)) && compact(title(c) ?? '') === request.subject;
}

/** These eight table imports have no ordinal. Verify the entire set of
 * matching published rows against the keyword results, including those
 * that did not make top-k. Never present a partial series as complete. */
export function printedGroup(req: Request, found: KnowledgeChunk[], scope: ResolvedScope,
  published: readonly KnowledgeChunk[]): Section | undefined {
  if (scope.ambiguous || scope.customBuild || scope.identityConflict ||
      scope.models.length !== 1 || scope.models[0] !== archiveModelKey(req.model) || scope.brand !== req.brand ||
      scope.manualNumbers?.length || scope.manualIssues?.length) return;
  const rows = published.filter(row => matchesCause(req, row));
  const first = rows[0];
  if (!first || !first.sourceId || !first.locator || !first.pages?.pdf ||
      !first.version || !first.scopeBoundary || UNCERTAIN_SCOPE.test(first.scopeBoundary) || !condition(first)) return;
  const byId = new Map(found.filter(row => matchesCause(req, row)).map(row => [row.entryId, row]));
  if (byId.size !== rows.length || new Set(rows.map(c => c.entryId)).size !== rows.length) return;
  const items: Section['items'] = [];
  for (const row of rows) {
    const c = byId.get(row.entryId);
    if (!c || c.text !== row.text || c.sourceId !== row.sourceId || c.version !== row.version ||
        c.pages?.pdf !== row.pages?.pdf || c.scopeBoundary !== row.scopeBoundary ||
        c.locator !== row.locator || c.status !== row.status || c.sourceId !== first.sourceId ||
        c.version !== first.version || !c.locator || !c.pages?.pdf ||
        c.locator.split('；PDF物理第')[0] !== first.locator.split('；PDF物理第')[0] ||
        c.scopeBoundary !== first.scopeBoundary || condition(c) !== condition(first) ||
        c.entryType !== '维护/故障知识' || c.trialSample || c.editionEvidence || c.diagnosticEvidence === false ||
        c.configuration && !scope.configurations.includes(c.configuration) ||
        c.driveConfiguration && c.requiresExplicitDrive !== false && !scope.driveConfigurations.includes(c.driveConfiguration) ||
        !hasIndexedReference(c) || referenceVerification(c.status) !== 'verified' ||
        c.applicability !== 'matched' || archiveApplicability(c, scope) !== 'matched' ||
        c.retrieval?.recall !== 'keyword' || c.retrieval.referenceOnly || ['component', 'general'].includes(c.retrieval.tier ?? '')) return;
    // Never quote the neighbouring intervention column, quantities, or
    // instructions masquerading as a cause, even for a reference-only turn.
    const cause = /^- 原表可能原因：(.+)$/m.exec(c.text)?.[1];
    if (!cause || /\d|更换|拆下|拧动|短接|调压|应当|必须|请检查|建议|应检查|试车|清洗/.test(cause) ||
        assessSuggestedAction(cause).restricted) return;
    items.push({ chunk: c, value: cause, check: false, order: items.length + 1 });
  }
  const book = { source: first.sourceId, number: first.version, group: 'PRINT', issue: '' };
  return { req: { model: req.model, subject: req.subject, book, factor: undefined, fold: false, explicit: true, ordinal: 0 },
    group: 'PRINT', title: title(first)!, count: items.length, items, follow: '' };
}

export function printedReadout(section: Section, safety?: DiagnosticReply): DiagnosticReply {
  const first = section.items[0].chunk;
  const background: NonNullable<DiagnosticReply['background']> = [];
  for (const { chunk, value } of section.items) {
    const prior = background.find(item => item.text === value);
    if (prior) prior.evidenceIds.push(chunk.entryId!);
    else background.push({ text: value, evidenceIds: [chunk.entryId!] });
  }
  const anchors = [...new Set(section.items.map(({ chunk }) => chunk.locator!))];
  const applies = condition(first)!;
  // Retain the explicit market or retrofit limitation even on rows
  // whose own application field only names an assembly.
  const restrictions = first.scopeBoundary!.split('\n')[0].split(/[；。]/).filter(line =>
    /待厂家核实|不能替代中国市场型号|不作为国四后处理操作依据/.test(line) &&
    !applies.includes(line) && !(line.includes('国四') && applies.includes('不扩展') && applies.includes('国四改款')));
  const boundary = restrictions.length ? '\n' + restrictions.join('，') + '。' : '';
  const model = section.req.model;
  const machine = compact(applies).includes(compact(model)) ? '' : model + ' · ';
  const precaution = safety?.understanding.split('\n').filter(line =>
    !section.items.some(item => line === '手册对这一现象列出的可能原因：' + item.value)).join('\n').trim();
  return {
    topic: section.req.model + ' · ' + section.title, supportLevel: 'reference_only', causes: [], background,
    understanding: [precaution, machine + '手册中“' + section.title + '”的可能原因摘录，需结合实车核实。\n适用条件为' +
      applies + boundary].filter(Boolean).join('\n\n'),
    suggestions: safety?.suggestions.filter(item => !item.evidenceIds.length) ?? [], questions: [],
    sourceNote: [first.version, ...anchors].join(' · '),
  };
}
