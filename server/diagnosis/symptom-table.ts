import { seriesFaultTable as series, compactFaultTable as compact } from '../../shared/retrieval-symptoms';
import { printedReadout } from './printed-causes';
import { spokenNameplate, spokenTableTopic } from '../knowledge/operator-language';
import { engineReadout } from './engine-inquiry';
import type { CoordinationDecision, DiagnosticReply } from '../../shared/diagnosis';
import type { KnowledgeChunk } from '../knowledge/types';
import { archiveApplicability, type RetrievalContext, type ResolvedScope } from '../knowledge/scope';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { MANUAL_TOPIC } from '../knowledge/manual-topic';

// Only the two reviewed fault tables use this grouping convention. No answers,
// pressure values or repair steps are copied into the matching code.
const normalize = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[,\s?。!、]/g, '');
export const SYMPTOM_LIMIT = 18;

function ordinalNumber(token?: string) {
  if (!token) return 0;
  const parts = token.split('十');
  const digit = (s: string) => '零一二三四五六七八九'.indexOf(s);
  return parts.length === 2 ? 10 * (digit(parts[0]) || 1) + digit(parts[1]) :
    digit(token) > 0 ? digit(token) : Number(token);
}

export function listPosition(question: string) {
  const match = /^(?:那|所以)?(?:我想问|想问|请问|我说的是|你说的|你刚说的|看一下|看看|那个|就)?第([1-9]\d?|[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)(?:项|条|个)(?:呢|啊|是什么|是啥|是什么意思|说的是什么)?$/.exec(normalize(question));
  return ordinalNumber(match?.[1]);
}

/** Parsing covers the entire utterance. Any unparsed action, negation or incident
 * prevents a plain table read, even if the search engine still finds the row. */
export function symptomRequest(question: string, scope: RetrievalContext, previousLift = false) {
  if (scope.brand !== '约翰迪尔' || !scope.model || question.length > 192) return;
  const model = scope.model.toUpperCase();
  const book = model === '3036E' ? compact : ['3045B', '3050B'].includes(model) ? series : undefined;
  if (!book) return;
  // A user can ask to read a table without reporting a failure. Only
  // remove the closed documentary prefix. Any extra assertion, operation,
  // conflicting scope or denial remains part of the lookup and risk checks.
  const raw = normalize(question);
  const research = /^(?:(?:我的?|我家|我这台|这台)(?:车|拖拉机|机器)(?:现在)?(?:没什么问题|没有故障|没故障|没出问题|是好的))?(?:(?:我)?(?:就是|只是|只想|想|就想))?(?:查查|查一下|看看|了解一下|翻一下)(?:资料|说明书|手册|故障表)(?:里|上|中)?(?:说的|提到的|的)?/.exec(raw);
  const q = raw.slice(research?.[0].length ?? 0).replace(/^(?:换车|换一台|另(?:外)?一台)(?:车|拖拉机)?(?=(?:约翰迪尔|迪尔|JD)30(?:45B|50B|36E))/, '');
  // A closed paraphrase selects a topic, never a cause. Keep additional
  // operations, mixed issues and unsupported versions on the ordinary path.
  const slot = /(?:(?:查表|故障表|手册|表中|表里)(?:的)?)?第([1-9]\d?|[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)项(?:是什么|是啥|说的啥)?$/.exec(q);
  // A caller may say their model and the fault in one breath. Remove
  // only a matching, unbroken nameplate prefix from the observation.
  // Keep the original question intact for all edition and safety checks.
  const badge = /^(?:请问\s*)?(?:我(?:的|家|这台|这辆|这台车|的车)?(?:是|是台)?|这台车?是?)?(?:约翰迪尔|迪尔|JOHN\s*DEERE|JD)(?:的|牌)?\s*(3045B|3050B)(?![A-Z0-9.-])[\s,:、]*/i.exec(question.normalize('NFKC').trim());
  const corrected = spokenNameplate(question).normalize('NFKC').replace(/^不是久保田,/, '').trim();
  const spokenText = badge?.[1].toUpperCase() === model
    ? question.normalize('NFKC').trim().slice(badge[0].length) : corrected.startsWith('约翰迪尔 ' + model + ',')
      ? corrected.slice(('约翰迪尔 ' + model + ',').length) : question;
  const spoken = book === series && spokenTableTopic(slot ? q.slice(0, slot.index) : research ? q : spokenText, previousLift);
  if (spoken) return { subject: spoken, fold: true, model, book, factor: undefined, ordinal: ordinalNumber(slot?.[1]),
    explicit: !!research || !!slot || /手册|说明书|查表|故障表|表里|书里/.test(q) };
  const related = /(?:是否)?(?:和|与|跟)([^与和的跟]{3,20})(?:有关系|有关)(?:吗|么)?$/.exec(q);
  const numbered = slot && !slot[0].startsWith('第') ? slot : undefined;
  const lookup = /(?:按|在)?(?:操作手册|说明书|手册)?(?:(?:故障表|表)(?:中|里|上)?)?(?:列出|列的|列了)?(?:有|是|都有哪些)?(?:什么原因|啥原因|为什么|怎么回事|哪些(?:可能的?)?原因|可能原因是什么|可能原因|哪些核查项|哪些排查方向)$/.exec(q);
  const end = numbered ?? related ?? lookup;
  if (!end && !/离合|脱挡|农具|轻重载|带载|升不|提升|悬挂|马达|发电机|充电|起动|启动|冒[黑灰白]烟|水温|没劲|无力|排气|发动机|打不着/.test(q)) return;
  let subject = q.slice(0, end?.index ?? q.length).replace(/^(?:请问|请查|查一下|帮我查一下)?(?:约翰迪尔|迪尔|JOHNDEERE|JD)?/, '');
  if (subject.startsWith(model)) subject = subject.slice(model.length);
  if (book === compact) subject = subject.replace(/^(?:出口版|出口机型)?(?:整机序列号(?:为|是)?\d{6})?/, '');
  else subject = subject.replace(/^(?:配气制动|配备气制动系统)/, '');
  if (subject.startsWith(book.number + book.issue)) subject = subject.slice(book.number.length + book.issue.length);
  subject = subject.replace(/^(?:的)?(?:操作手册|手册|说明书|故障表)(?:里|上|中(?!央))?/, '');
  if (!end && subject.startsWith('什么原因导致')) subject = subject.slice('什么原因导致'.length);
  if (!subject || subject.length > 56) return;
  // A denial is not a second symptom. Accept only the complete contrast,
  // retaining the original report for applicability, retrieval and safety.
  if (book === series && /^(?:离合器(?:没(?:有)?|不)打滑|(?:没有|不是)离合器打滑)(?:而是|只是|是)?起步时颤抖$/.test(subject)) {
    subject = '起步时颤抖';
  }
  const folded = /^(?:挂上农具就抬不动|带上农具就升不起来)空着能抬$/.test(subject);
  if (folded) subject = '空着能抬挂上农具就不行';
  const fold = folded || /^(?:空着能抬挂上农具就不行|空载能升挂上农具升不起来|空载重载都升不起来)$/.test(subject);
  return { subject, fold, model, book, factor: related?.[1], ordinal: ordinalNumber(numbered?.[1]), explicit: !!research || /手册|说明书|查表|故障表|表里|表中/.test(q) };
}

type Request = NonNullable<ReturnType<typeof symptomRequest>>;

export function matchesSymptom({ book, subject }: Request, c: KnowledgeChunk) {
  return c.sourceId === book.source && MANUAL_TOPIC.exec(c.text)?.[1]
    .split('、').some(n => normalize(n) === subject);
}

/** Match a complete numbered set in one publication before selecting even a
 * single item. A missing, duplicated or incompatible row invalidates the set. */
export function symptomGroup(req: Request, chunks: KnowledgeChunk[], scope: ResolvedScope) {
  const { book, model, ordinal } = req;
  if (scope.customBuild || scope.ambiguous || scope.identityConflict || scope.brand !== '约翰迪尔' ||
      scope.models.length !== 1 || scope.models[0].toUpperCase() !== model ||
      scope.manualNumbers?.some(n => n !== book.number) || scope.manualIssues?.some(i => i !== book.issue)) return;
  const here = chunks.filter(c => matchesSymptom(req, c));
  if (!here.length) return;
  const results: { chunk: KnowledgeChunk; value: string; order: number; check: boolean }[] = [];
  const { version, scopeBoundary } = here[0];
  let group = '', title = '', follow = '';
  for (const c of here) {
    const index = /^- 同症状分项：([AB]\d{2}) (\d{1,2})\/(\d{1,2})$/m.exec(c.text);
    const value = /^- (原表可能原因|核对方向)：(.+)。$/m.exec(c.text);
    const symptom = /^- 故障现象：(.+)。$/m.exec(c.text)?.[1];
    const observation = /^- 观察问题：(.+)$/m.exec(c.text)?.[1];
    if (!index || !value || !symptom || !observation || group && (index[1] !== group || title !== symptom || follow !== observation) ||
        index[1][0] !== book.group || Number(index[3]) !== here.length || here.length > SYMPTOM_LIMIT ||
        !c.models?.includes(model) || c.brand !== scope.brand || c.entryType !== '维护/故障知识' ||
        !c.version?.startsWith(book.number + ' ' + book.issue + ' ') || c.version !== version ||
        !c.scopeBoundary || c.scopeBoundary !== scopeBoundary || !c.locator || !c.entryId ||
        !hasIndexedReference(c) || referenceVerification(c.status) !== 'verified' ||
        c.applicability !== 'matched' || archiveApplicability(c, scope) !== 'matched' ||
        c.retrieval?.referenceOnly || c.retrieval?.recall === 'vector' ||
        ['component', 'general'].includes(c.retrieval?.tier ?? '')) return;
    group = index[1]; title = symptom; follow = observation;
    const order = Number(index[2]);
    const id = 'KB-JD-' + book.number + '-' + book.issue + '-CAUSE-0' + group.slice(1) + '-' + String(order).padStart(2, '0');
    if (c.entryId !== id) return;
    results.push({ chunk: c, order, value: value[2], check: value[1] === '核对方向' });
  }
  results.sort((a, b) => a.order - b.order);
  if (results.some((item, i) => item.order !== i + 1)) return;
  // A question about one factor can only narrow the set with the full
  // factor in a verified line. Absence from a manual never rules out a cause.
  const candidate = (text: string) => normalize(text).replace(/表面|上面/g, '');
  const target = req.factor && candidate(req.factor);
  const items = req.factor ? results.filter(item => target && !item.check && candidate(item.value).includes(target)) :
    ordinal ? results.slice(ordinal - 1, ordinal) : results;
  return { req, group, title, follow, items, count: results.length };
}

export type Section = NonNullable<ReturnType<typeof symptomGroup>>;

/** The previous answer can only confirm that this exact list was shown.
 * Read the item from this turn's newly validated group, never the transcript. */
export function selectShownItem(section: Section, previous: string, position: number) {
  if (position < 1 || section.req.factor || section.req.ordinal || !section.items.length ||
      section.items.length !== section.count || section.req.book.group === 'ENGINE') return;
  const full = symptomReadout(section);
  if (!previous.includes(full.understanding) || !previous.includes(full.sourceNote)) return;
  return { ...section, req: { ...section.req, explicit: true, ordinal: position },
    items: section.items.slice(position - 1, position) };
}

// A named electronic chapter has no separately confirmed print date.
// Read only its listed checks. Never mark the machine as diagnosed or
// turn this reference into a direct repair recommendation.
function chapterReference(section: Section, chunk: KnowledgeChunk): boolean {
  const { book, model } = section.req;
  if (section.group !== 'WEB' || book.group !== 'ENGINE' || book.issue || !book.number ||
      !chunk.entryId?.includes('-OMV-TS-') || chunk.sourceId !== 'SRC-JD-' + book.number + '-19-OMVIEW' ||
      chunk.requiredManualNumber !== book.number || chunk.requiredManualIssue || chunk.brand !== '约翰迪尔' ||
      !chunk.models?.includes(model) || chunk.applicability !== 'matched' || chunk.retrieval?.recall !== 'keyword' ||
      !chunk.locator?.startsWith('电子手册第 ') || !chunk.sourceUrl?.startsWith('https://manuals.deere.com/omview/' + book.number + '_19/')) return false;
  const notice = '未列的独立印刷日期、排放阶段或市场待核实。';
  return !!chunk.scopeBoundary?.includes(notice) &&
    !/待核实|待核验|待确认|未确认|未核实|未核验|未知|不明确/.test(chunk.scopeBoundary.replace(notice, ''));
}

export function admissibleGroup(section: Section, routing: CoordinationDecision) {
  return routing.effectiveMode !== 'ai_assisted' && routing.route !== 'clarify' &&
    routing.reason !== 'unknown_operation_risk' && routing.reason !== 'invalid_config' &&
    section.items.every(({ chunk }) => routing.candidates?.some(row => row.entryId === chunk.entryId &&
      row.referenceVerification === 'verified' && row.sourceIndexed &&
      (row.modelMatch === 'exact' || row.modelMatch === 'unknown' && row.sourceId === chunk.sourceId &&
        chapterReference(section, chunk) && !row.directEligible) &&
      row.relevance.level === 'high' && !row.excluded));
}

export function symptomReadout(section: Section, safety?: DiagnosticReply, answeredHitch = false): DiagnosticReply {
  if (section.group === 'PRINT') return printedReadout(section, safety);
  const { items, group, title, req: { book, model, explicit, ordinal } } = section;
  if (!items.length) return {
    topic: model + ' · ' + title, supportLevel: 'none', causes: [], suggestions: safety?.suggestions ?? [],
    understanding: [safety?.understanding, section.req.factor ?
      '本组已核对的原表没有直接列出这个说法，不能据此肯定或排除。' :
      '这组已核对的分项只有 ' + section.count + ' 项，未列第 ' + ordinal + ' 项。'].filter(Boolean).join('\n'),
    questions: [{ text: '要查看哪一项，也可以直接说现象。' }], sourceNote: '',
  };
  if (book.group === 'ENGINE') return engineReadout(section, safety);
  const pages = [...new Set(items.flatMap(({ chunk }) => /^PDF物理第([\d、]+)页/.exec(chunk.locator!)?.[1].split('、') ?? []))];
  const boundary = items[0].chunk.scopeBoundary!.split('\n').at(-1)!.split('。').slice(3).filter(Boolean).join('。');
  // The safety plan sometimes repeats just one line from the same table.
  // Keep any other warning intact, including advice unrelated to the row.
  const precaution = safety?.understanding.split('\n').filter(line =>
    !items.some(item => line === '手册对这一现象列出的可能原因：' + item.value + '。')).join('\n').trim();
  const excerpt = items.map(item => item.order + '. ' + (item.check ? '核对项 · ' : '') + item.value + '。');
  const subject = items.every(x => x.check) ? '核对项' : items.some(x => x.check) ? '可能原因和核对项' : '可能原因';
  const label = section.req.factor ? '手册有这一可能原因' : ordinal ? '故障表整理第 ' + ordinal + ' 项（共 ' + section.count + ' 项）' :
    '手册列出的' + subject;
  const condition = book === compact ? '出口版，整机序列号 610000 起' : '亚洲、出口版';
  const locator = pages.length ? 'PDF 第 ' + pages.join('、') + ' 页' : items[0].chunk.locator!;
  return {
    topic: model + ' · ' + title, supportLevel: 'reference_only', causes: [],
    understanding: [precaution, model + ' · ' + title + '。' + label + '，需结合实车核实。',
      ...excerpt, boundary && boundary + '。'].filter(Boolean).join('\n'),
    suggestions: safety?.suggestions.filter(step => !step.evidenceIds.length) ?? [],
    // The operator has just distinguished a slow hitch from a complete
    // failure. Repeating that same table prompt would restart the inquiry.
    questions: explicit || safety || answeredHitch ? [] : [{ text: section.follow }],
    sourceNote: [book.number + ' ' + book.issue, condition, locator, '故障表 ' + group].join(' · '),
  };
}
