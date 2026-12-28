import { electronicCodeManual } from '../knowledge/controller-details';
import { cellReading, isIndexedCell } from '../knowledge/table-selection';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { KnowledgeChunk } from '../knowledge/types';
import { archiveApplicability, type ResolvedScope } from '../knowledge/scope';
import { hasIndexedReference, isManualDirectoryLookup, referenceVerification } from '../knowledge/evidence';
import { MANUAL_TOPIC, manualTopicMatches } from '../knowledge/manual-topic';
import { editionField } from './edition-lookup';
import { assessSuggestedAction } from './answerGuard';

const CONTENT = /^- (资料内容|操作\/维护内容|安全内容)：([^\n\r]+)$/gm;
const FIELDS = new Map([['机型资料', '资料内容'], ['操作/维护知识', '操作/维护内容'], ['安全操作', '安全内容']]);

// A question about a prohibition may contain "漏油" or "行不行".
// Require the complete question, an indexed safety entry and its exact
// constraint. Added symptoms and instructions stay on the normal risk path.
function printedWarning(question: string) {
  const q = question.normalize('NFKC').replace(/[,\s?。!]/g, '').replace(/^(?:东风)?DF(?:254|304|354|404)G2-?6/i, '');
  if (/^(?:东方红|YTO)?ME3[025][04]手册对绕过点火开关怎么规定$/i.test(q)) return '短接起动';
  if (/^擅自改装影响什么$/.test(q)) return '擅自改装影响';
  if (/^漏油用手找(?:行吗|行不行|可以吗)$/.test(q)) return '带压液体找漏的防护边界';
  if (/^气多打一点(?:行不行|行吗|可以吗)$/.test(q)) return '超过推荐胎压的风险';
  if (/^提升没劲拧溢流阀(?:行不行|行吗|可以吗)$/.test(q)) return '液压提升与外接回路溢流阀设定';
  if (/^暖机到多少度才?能带负荷$/.test(q)) return '带负荷最低水温';
}

// Use only a single, edition-matched, approved paragraph. Keep tables,
// evidence conflicts, real breakdowns and ongoing diagnostic steps on their
// usual paths. A topic marker by itself is never proof of review.
export function manualPoint(question: string, chunks: readonly KnowledgeChunk[], resolved: ResolvedScope):
    { chunk: KnowledgeChunk; fact: string; bookOnly: boolean; citation?: string; tableCondition?: string } | undefined {
  // A code definition from an electronic manual is a book lookup. The
  // publication date/market may be unknown, so never promote it to a
  // diagnosis. Let reports, fixes, and questions with extra symptoms use
  // the normal guarded path.
  if (chunks.length === 1 && chunks[0].controllerRow) {
    const row = chunks[0];
    const book = row.requiredManualNumber;
    const questionText = question.normalize('NFKC').toUpperCase().replace(/\s+/g, '');
    const match = /^(?:请问|帮我查一下|查一下)?(?:约翰迪尔|迪尔|JD|JOHNDEERE)?(\d{4}[LSR]?),?(?:随车手册|手册)?(OM(?:AL|AR|RE)\d{6}),?(?:整机(?:序列)?号\d{6},?)?(?:实车配备[^,。！？?!]{1,50},)?(?:仪表报码|仪表显示|故障码|报码)?([A-Z]{2,6}\d?)(\d{6}\.\d\d)(?:是?什么意思|的?含义是?什么|怎么解释|代表什么|啥意思)[?。!]*$/.exec(questionText);
    if (!match || !book || !electronicCodeManual(book) || match[2] !== book || row.sourceId !== 'SRC-JD-' + book + '-19-OMVIEW' ||
        !row.entryId?.includes('-OMV-DC-') || !row.singleFaultRow || !row.models?.includes(match[1]) ||
        !row.requiresExactModel || !row.locator || !row.version || !row.scopeBoundary ||
        !row.sourceUrl?.startsWith('https://manuals.deere.com/omview/' + book + '_19/') ||
        !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified' ||
        row.retrieval?.referenceOnly || row.retrieval?.recall !== 'keyword' || row.applicability !== 'matched' ||
        !resolved.brand || resolved.ambiguous || resolved.identityConflict || resolved.customBuild || resolved.engineModels?.length ||
        resolved.models.length !== 1 || resolved.manualNumbers?.length !== 1 || resolved.manualNumbers[0] !== book ||
        archiveApplicability(row, resolved) !== 'matched' || assessSuggestedAction(question).restricted) return;
    const code = match[3] + ' ' + match[4];
    if (!row.faultCodes?.includes(code)) return;
    const fact = /^- 手册要点：([^\r\n]+)$/m.exec(row.text)?.[1];
    if (!fact || !fact.includes('对应“') || assessSuggestedAction(fact).restricted) return;
    return { chunk: row, fact: fact.startsWith(code) ? fact : code + '，' + fact, bookOnly: true,
      citation: [match[1], book, row.locator].join(' · '),
      tableCondition: row.scopeBoundary.split('\n').at(-1)?.trim() };
  }
  // A validated table lookup can report only the published value. A
  // series label or a cover identifier never confirms an actual tractor.
  if (chunks.length === 1 && isIndexedCell(chunks[0])) {
    const row = chunks[0];
    const value = cellReading(question, row);
    if (!value || !row.requiresExactModel || !row.locator || !row.version || !row.scopeBoundary ||
        !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified' ||
        row.retrieval?.recall !== 'keyword' || row.applicability !== 'matched' ||
        !resolved.brand || resolved.customBuild || resolved.engineModels?.length ||
        resolved.models.filter(name => !['国三', '国四'].includes(name)).length !== 1 ||
        archiveApplicability(row, resolved) !== 'matched' ||
        assessSuggestedAction(question).restricted || assessSuggestedAction(value.text).restricted) return;
    const bookOnly = /待核实|待核验|待确认|未确认|未知|尚未确认|未核实|未核验|不明确/.test(row.scopeBoundary);
    if (row.retrieval.referenceOnly && !bookOnly) return;
    const edition = row.requiredManualNumber ? [row.requiredManualNumber, row.requiredManualIssue].filter(Boolean).join(' ') : '2017 年 1 月版';
    return { chunk: row, fact: value.text, bookOnly, citation: [value.model, edition, row.locator].join(' · '),
      tableCondition: value.condition };
  }
  // A chapter or page request names the subject, but needs the directory
  // locator rather than the procedure described on the destination page.
  if (isManualDirectoryLookup(question) && chunks.some(row => row.entryType === '资料索引' &&
      row.applicability === 'matched' && referenceVerification(row.status) === 'verified')) return;
  const lookup = editionField(question, resolved);
  const warning = printedWarning(question);
  const warningSource = warning === '短接起动' ? 'SRC-YTO-ME30-35-RU' : 'SRC-DONGFENG-DF254-DF404-G2-6-EN';
  if (!resolved.brand || resolved.models.filter(model => model !== '国三' && model !== '国四').length !== 1 || resolved.ambiguous || resolved.identityConflict ||
      !lookup && !chunks.some(row => row.text.includes('- 检索主题：')) ||
      !warning && /综合|对比|比较|还伴随|同时出现|故障码|报码|如何维修|怎么修|怎么调|如何调|调压|调阀|怎么拆|如何拆|试车|短接|跨接|绕过|屏蔽|带压|不停机|运转中|失灵|失控|伤人|被卷|着火|漏油|继续作业|照常开|擅自|强行|能超|能带动|可以超|行不行|能不能挂|可以挂|载人|几个人|带故障|带负荷|还在转|继续运行|能不能加压|开大压力|增压到/.test(question) ||
      assessSuggestedAction(question).restricted) return;
  const uncertain = /待核实|待核验|待确认|未确认|未知|尚未确认|未核实|未核验|不明确/;
  const found = chunks.filter(row => {
    const topic = row.text.match(MANUAL_TOPIC)?.[1];
    if (warning && (row.entryType !== '安全操作' || row.sourceId !== warningSource ||
        topic?.split('、')[0] !== warning)) return false;
    if (lookup ? !lookup(row) : !topic || !manualTopicMatches(question, topic)) return false;
    if (row.entryType !== '安全操作' && /能不能用|能用吗/.test(question)) return false;
    if (!row.entryId || !row.sourceId || !row.version?.trim() || !row.scopeBoundary?.trim() ||
        !row.requiresExactModel || !row.locator || !hasIndexedReference(row) ||
        referenceVerification(row.status) !== 'verified' || row.applicability !== 'matched' ||
        row.retrieval?.referenceOnly || row.retrieval?.recall === 'vector' ||
        ['component', 'general'].includes(row.retrieval?.tier ?? '') ||
        archiveApplicability(row, resolved) !== 'matched') return false;
    if (row.requiredManualNumber && (resolved.manualNumbers?.length !== 1 ||
        resolved.manualNumbers[0] !== row.requiredManualNumber)) return false;
    // Unconfirmed publication/serial coverage can only support a reading
    // from an explicitly named book, never a machine-level conclusion.
    const unknown = row.scopeBoundary.split(/[；;。\n]/).map(s => s.trim()).filter(s => uncertain.test(s));
    const edition = row.scopeBoundary.match(/(\d+)\s*页本/)?.[1];
    const requested = [...question.matchAll(/(\d+)\s*页(?:本|版)/g)];
    if (edition && requested.some(match => match[1] !== edition)) return false;
    const selectionNote = row.entryType === '操作/维护知识' && row.heading.includes('选用配套机具') &&
      /选配|配套|选用/.test(question) && !/安装|调试|改装|能不能用|能用吗|行不行|怎么装|能带|能拉/.test(question);
    if (unknown.length && (!(row.entryType === '机型资料' || selectionNote) || !row.emissionStage ||
        !question.includes(row.emissionStage) || !edition || !requested.length ||
        !unknown.every(note => /^(?:手册编号\/版次\/)?序列号覆盖待核实$/.test(note)))) return false;
    return true;
  });
  if (found.length !== 1) return;
  const chunk = found[0];
  if (lookup) {
    const item = lookup(chunk);
    if (!item || assessSuggestedAction(item.fact).restricted) return;
    return { chunk, ...item, bookOnly: false };
  }
  const rows = [...chunk.text.matchAll(CONTENT)];
  if (rows.length !== 1 || rows[0][1] !== FIELDS.get(chunk.entryType ?? '')) return;
  const fact = rows[0][2].trim();
  if (!fact || assessSuggestedAction(fact).restricted) return;
  return { chunk, fact, bookOnly: uncertain.test(chunk.scopeBoundary!) };
}

export function citedPoint(point: NonNullable<ReturnType<typeof manualPoint>>, model: string, safety?: DiagnosticReply): DiagnosticReply {
  const { chunk, fact } = point;
  const scope = chunk.scopeBoundary!.split('\n').at(-1)!.split('。')[0].replace(/^仅限/, '');
  // The safety plan may already include the exact diagram reading. Keep
  // all additional conditions, warnings and actions, including partial matches.
  const safetyNote = safety?.understanding.split('\n')
    .filter(line => line.trim().replace(/^这本手册的图表记载，/, '') !== fact).join('\n');
  const name = chunk.models?.find(item => item.toUpperCase() === model.toUpperCase()) ?? model;
  const note = scope.includes(name) ? scope : name + ' · ' + scope;
  const condition = point.tableCondition ?? /^- 适用条件：(.+)$/m.exec(chunk.text)?.[1]?.trim();
  return {
    topic: chunk.heading.split('｜').at(-1),
    understanding: [fact, condition && !fact.includes(condition) && condition, point.bookOnly && (point.tableCondition
      ? '仅供查阅指定版本。独立印刷日期及实车适用性请再核对。'
      : '仅供查阅所选手册。版次和序列号覆盖待核实，配套前须按实车和机具说明书确认。'),
      safetyNote].filter(Boolean).join('\n'),
    supportLevel: 'reference_only', questions: [], causes: [],
    suggestions: safety?.suggestions.filter(s => !s.evidenceIds.length) ?? [],
    sourceNote: (point.citation ?? note + ' · ' + chunk.locator) + ' ' + chunk.entryId,
  };
}

// A reply to the immediate grade question can fill in a single missing
// field. Never carry a size across a switch, a report, or a second question.
const GRADE_QUESTION = '螺栓头部标的强度等级是多少';
const BOLT = /普通装配|一般装配|通用装配|通用螺栓/;
const FASTENER_SIZE = /(?<![a-z0-9.-])M\s*\d+\s*[x×*]\s*\d+(?:\.\d+)?(?![a-z0-9.-])/gi;

export function gradeFollowUp(history: readonly { role: string; content: string }[]): string | undefined {
  if (history.length < 3) return;
  const [question, previous, current] = history.slice(-3);
  if (question.role !== 'user' || previous.role !== 'assistant' || current.role !== 'user' ||
      !previous.content.includes(GRADE_QUESTION) || !BOLT.test(question.content) ||
      (question.content.match(FASTENER_SIZE) ?? []).length !== 1 || !/扭矩|力矩/.test(question.content)) return;
  const grade = current.content.normalize('NFKC').match(/^(?:补充[:：]?\s*)?(?:强度(?:等级)?|标的|是|头上写的)?\s*(8\.8|10\.9|12\.9)\s*级?[。！.]?\s*$/);
  if (!grade) return;
  const rest = question.content.replace(FASTENER_SIZE, '');
  if (/\d+\.\d+/.test(rest)) return;
  return question.content + ' 强度' + grade[1] + '级';
}

export function missingFastener(question: string): DiagnosticReply | undefined {
  if (!/螺栓|螺丝|螺纹|紧固件/.test(question) || !/扭矩|力矩/.test(question) ||
      !/(?<![a-z0-9])M\s*\d+/i.test(question) || /对比|比较|解释|故障|原因|怎么拆|能用吗/.test(question)) return;
  const lacksGrade = BOLT.test(question) && (question.match(FASTENER_SIZE) ?? []).length === 1 &&
    !/\d+\.\d+/.test(question.replace(FASTENER_SIZE, ''));
  const text = lacksGrade ? GRADE_QUESTION + '？请只说已知的标记，不必为此拆卸。' :
    '请核对紧固部位、直径和螺距、强度等级，以及这次的装配条件。有部位专用规定时请优先核对该规定。';
  return {
    topic: '螺栓扭矩查表', understanding: '目前的条件没有对应到唯一可用的扭矩行，不能套用相近规格或上限值。',
    sourceNote: '', questions: [{ text }], causes: [], suggestions: [], supportLevel: 'none',
  };
}

// A request to read a named fault row is not a request to perform a
// workshop procedure. Match the entire question, including the machine when
// given. Do not consume another symptom, repair request or active incident.
export function faultRowPoint(question: string, chunk: KnowledgeChunk, scope: ResolvedScope) {
  if (scope.ambiguous || scope.identityConflict || scope.models.length !== 1 ||
      !scope.brand || !chunk.models || !chunk.entryId || !chunk.sourceId || !chunk.version ||
      chunk.entryType !== '维护/故障知识' || !chunk.scopeBoundary || !chunk.locator ||
      !chunk.requiresExactModel || chunk.applicability !== 'matched' ||
      chunk.retrieval?.referenceOnly || chunk.retrieval?.recall === 'vector' ||
      ['component', 'general'].includes(chunk.retrieval?.tier ?? '') ||
      referenceVerification(chunk.status) !== 'verified' || !hasIndexedReference(chunk) ||
      archiveApplicability(chunk, scope) !== 'matched' ||
      !['SRC-YTO-ME30-35-RU', 'SRC-NORTRAC-YFXT40-50OMAN-EN'].includes(chunk.sourceId)) return;
  const model = chunk.models.find(m => m.toUpperCase() === scope.models[0].toUpperCase());
  const terms = MANUAL_TOPIC.exec(chunk.text)?.[1]?.split('、');
  if (!terms || !model) return;
  const q = question.normalize('NFKC').toUpperCase().replace(/[,\s?。！!]/g, '')
    .replace(/^(?:请问|请查|查一下|帮我查一下)?(?:东方红|YTO|NORTRAC)?/, '');
  const topic = (q.startsWith(model) ? q.slice(model.length) : q)
    .replace(/^(?:的)?(?:手册|说明书|故障表)?(?:里|上|中)?/, '');
  const requested = topic.match(/^(.+?)(?:在|按)?(?:手册|说明书)?(?:的?故障表)?(?:里|中|上)?(?:列出|列的)?(?:有|为|是)?(?:哪些可能原因|哪些原因|什么原因|可能原因是什么|是什么原因|有哪些可能的原因)$/)?.[1];
  if (!requested || !terms.includes(requested) || !/手册|说明书|故障表/.test(q)) return;
  const cause = /^- 原表可能原因：(.+)$/m.exec(chunk.text)?.[1]?.trim();
  const focus = /^- 核对方向：(.+)$/m.exec(chunk.text)?.[1]?.trim();
  const condition = /^- 适用条件：(.+)$/m.exec(chunk.text)?.[1]?.trim();
  if (!cause || !focus || [cause, focus].some(text => assessSuggestedAction(text).restricted)) return;
  return { chunk, model, cause, focus, condition };
}

export function citeFaultRow(point: NonNullable<ReturnType<typeof faultRowPoint>>): DiagnosticReply {
  const { chunk, model, cause, focus, condition } = point;
  const topic = chunk.heading.split('｜').at(-1);
  return {
    topic, supportLevel: 'reference_only', causes: [], suggestions: [], questions: [],
    understanding: [model + ' · ' + topic + '。手册列出的可能原因有' + cause, condition,
      '请维修人员' + focus.replace(/^由维修人员/, '')].filter(Boolean).join('\n'),
    sourceNote: chunk.version + ' · ' + chunk.locator + ' ' + chunk.entryId,
  };
}
