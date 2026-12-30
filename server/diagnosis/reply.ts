import { supportsReportedTopic } from './operator-principles';
import { exhaustColour, exhaustTableQuestion, mentionsExhaustColour } from '../knowledge/operator-language';
import { figureLabelReference, isFigureLabel } from '../knowledge/figure-legend';
import { rimTreadSubjects } from '../knowledge/rim-tread';
import { clutchServiceRisk } from './symptom-inquiry';
import { pumpServiceRisk } from '../knowledge/compact-pump';
import { axleReading, axleReference } from '../knowledge/axle-chart';
import type { CoordinationDecision, DiagnosticReply } from '../../shared/diagnosis';
import { SAFE_SERVICE, SAFE_STOP, safetyOpening, singlePrecaution } from '../../shared/diagnostic-presentation';
import type { PriorDeviceReport } from '../../shared/memory';
import type { KnowledgeChunk } from '../knowledge/types';
import { spokenEntryId, manualNumbersIn, queryWithoutIdentity, trialScopeForQuery, type RetrievalContext } from '../knowledge/scope';
import { sriSpeedReading, sriSpeedReference, sriSpeedSubjects } from '../knowledge/sri-speed';
import { rimTreadReference } from '../knowledge/rim-tread';
import { japaneseCodeScopeHint } from '../knowledge/retriever';
import { deereFigureNumbers, hasIndexedReference, isAirFilterManualEntry, isAirFilterManualLookup, isManualDirectoryLookup, isManualValueLookup, isMasseyLiftMechanismLookup, isMasseyLightingLookup, isMasseyTransmissionLookup, masseyFigureReferenceMatches, masseyPtoProcedureMatches, matchesManualLookupTerm, referenceVerification } from '../knowledge/evidence';
import { faultCodeKey, integerDisplayCode, matchesSingleFaultRow, requestedFaultCodes, asksForPrintedFaultCodeComparison, type FaultCodeClarification } from '../knowledge/fault-codes';
import { faultSymptomPhrases, normalizeFaultSymptom } from '../knowledge/fault-symptom';
import { MANUAL_TOPIC, reportedFaultTopic } from '../knowledge/manual-topic';
import { assessSuggestedAction } from './answerGuard';
import { sevenRTyreField, tyreFailure, tyreFieldMatches, type TyreField } from '../knowledge/tyre-lookup';

const BACKGROUND = new Set(['机型资料', '资料缺口', '资料索引', '资料核验', '系统适用边界', '通识学习']);
const UNCERTAIN = /待核实|待核验|待确认|未确认|未知|不明确/;

/** A verified citation still needs matched applicability and a technical purpose. */
export function hasReliableManualEvidence(chunks: readonly KnowledgeChunk[]): boolean {
  return chunks.some(chunk => hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
    chunk.applicability === 'matched' && !chunk.retrieval?.referenceOnly && !BACKGROUND.has(chunk.entryType ?? '') &&
    chunk.diagnosticEvidence !== false && !UNCERTAIN.test(chunk.scopeBoundary ?? ''));
}

export interface DiagnosticReplyInput {
  /** Only for a local, unresolved maintenance request, after manual readers. */
  intervalPrompt?: DiagnosticReply;
  query: string;
  currentQuery?: string;
  reportedQuestion?: string;
  symptomQuery?: string;
  chunks: readonly KnowledgeChunk[];
  scope: RetrievalContext;
  coordination: CoordinationDecision;
  faultCodeClarification?: FaultCodeClarification;
  progress?: string;
  priorReports?: readonly PriorDeviceReport[];
  focusedObservation?: {
    label: string;
    caution?: string;
    condition?: string;
    question?: DiagnosticReply['questions'][number];
  };
}

const staticQuestions = [
  { label: '小保险盒回路额定电流', subject: /小保险盒/i, vocabulary: /^(?:小保险盒|里|中|内|ECU|OBD|KEY|PREHE|保险丝|熔丝|回路|额定|电流|安培|安|是多少|[、，,\s])+$/i },
  { label: '驾驶室滤芯更换周期', subject: /驾驶室.*滤/, vocabulary: /^(?:驾驶室|外滤芯?|空调滤芯|内循环滤芯?|滤芯|更换|周期|一次|工时|小时|月份?)+$/ },
  { label: '转向节润滑点数', subject: /转向节.*润滑点/, vocabulary: /^(?:四驱|四轮驱动|前驱桥|前桥|转向节|每侧|每个|有|几个|两侧|润滑点|油嘴|怎么说)+$/ },
  ...[
    ['变速箱控制器脱机保险丝', '变速箱控制器'],
    ['发动机控制器脱机保险丝', '发动机控制器'],
    ['空调控制器脱机保险丝', '(?:自动温度|空调)控制器'],
    ['彩色显示脱机保险丝', '彩色显示(?:屏)?'],
  ].map(([label, module]) => ({
    label,
    subject: /脱机.*保险丝/,
    vocabulary: new RegExp('^' + module + '脱机(?:提示|列了|列出|对应|有关|哪几只|哪几号|哪几根|哪几个|几号|保险丝|熔丝)+$'),
  })),
  { label: '气门间隙规格', subject: /气门间隙/, vocabulary: /^(?:柴油机|发动机|进气门|排气门|进排气门|气门|间隙)+$/ },
  { label: '转向连接力矩', subject: /转向油缸/, vocabulary: /^(?:转向油缸|油缸|活塞杆|转向臂|螺母|紧固|力矩|扭矩|牛米|销|连接|连|拧)+$/ },
  { label: '制动踏板安装高度', subject: /制动踏板/, vocabulary: /^(?:行驶|驾驶室|制动踏板|制动器|踏板|地板|安装|装回|高度|离|到)+$/ },
  { label: '旋耕传动轴夹角', subject: /(?:万向|动力输出)传动轴.*夹角/, vocabulary: /^(?:配套|旋耕机|万向传动轴|动力输出传动轴|耕作|提升|位置|状态|夹角|上限|最大|角度)+$/ },
  { label: '液压输出接头规格', subject: /快换接头/, vocabulary: /^(?:液压|输出阀|控制阀|多路阀|每片|配|几个|几只|快换接头|螺纹|什么|规格|型号|怎么说)+$/ },
  { label: '吸回油滤芯件号', subject: /(?:吸油|回油|吸回油).*件号/, vocabulary: /^(?:液压油滤|报警后|怎样区分|如何区分|吸回油|吸油|回油|滤芯|件号|什么|哪个|哪些|型号)+$/ },
  { label: '动力输出磨合时间', subject: /动力输出轴/, vocabulary: /^(?:动力输出轴|独立挡|同步挡|空转|磨合|转|时间)+$/ },
];

// These separately reviewed fields give positions and intervals only. Match the
// complete question so a second symptom or requested repair keeps its normal route.
function axleReferenceLabel(question: string): string | undefined {
  const text = question.replace(/^(?:四轮驱动型?|四驱型?|4WD)/i, '').replace(/^(?:请问|请查)?(?:操作手册|手册|说明书)?/, '');
  if (/主销/.test(text) && /间隔|周期|多久/.test(text) &&
      /^(?:前桥|转向|主销|加脂|润滑|间隔|周期|多久|DANA|ZF|一拖|和|与|的|有|什么|区别|各|分别|多少|小时|是|为)+$/i.test(text)) return '主销润滑周期';
  if (/前桥摆座/.test(text) && /几处|多久|周期|间隔/.test(text) &&
      /^(?:前桥|摆座|有|几处|几个|油嘴|泥泞|潮湿|工况|多久|润滑|多长时间|保养|周期|间隔|的|是|为|多少|小时)+$/.test(text)) return '前桥摆座润滑周期';
  if (/轮毂/.test(text) && /标记|刻度线/.test(text) && /油位/.test(text) &&
      /^(?:ZF|一拖|DANA|前桥|前轮|轮毂|检查|查看|油位|时|要|把|什么|哪个|标记|刻度线|如何|怎么|摆平|水平|对准|的)+$/i.test(text)) return '前轮轮毂油位标记';
  if (/^DANA/i.test(text) && /换油/.test(text) && /多久|多少分钟|半小时|多长时间/.test(text) &&
      /^(?:DANA|前桥|壳体|和|与|轮毂|换油|加注|后|为什么|为何|要|等|半小时|多久|多长时间|多少分钟|才|复查|油位)+$/i.test(text)) return '前桥换油复查时间';
}

function plain(text: string): string {
  // Keep numeric inequalities in checked values. Losing a leading < or >
  // can change an exclusion or safe operating limit into an exact value.
  return text.replace(/[<>](?![ \t]*=?[ \t]*[+-]?(?:\d|\.\d))/g, '').replace(/[\r\n]+/g, ' ').replace(/\*\*|`/g, '').trim();
}

// A table cell and its prose summary may differ by one final 。. Keep
// numeric dots, signs, conditions and the wording of the first source.
function sameClause(a: string, b: string) {
  return a === b || a.replace(/。$/, '') === b.replace(/。$/, '');
}

function fields(text: string): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.replace(/\*\*/g, '').match(/^\s*(?:[-*+]\s+)?([^：:\n]{1,35})[：:]\s*(.+)$/);
    if (match) out.push({ label: match[1].trim(), text: match[2].trim() });
    else if (line.trim() && !/^\s*(?:[-*+]|#|\|)/.test(line) && out.length) out[out.length - 1].text += ' ' + line.trim();
  }
  return out;
}

function safetyDecalReference(question: string, exact: readonly KnowledgeChunk[]) {
  if (!/原文|规定|写|提示|提到|是指|含义|什么意思|说明|查阅/.test(question) ||
      /绕过|跳过|短接|跨接|拆(?:掉|除|下)|停用|解除|失灵|受伤|事故|继续(?:转|开|作业|运行|运转)/.test(question) ||
      assessSuggestedAction(question).restricted) return;
  const named = [...question.matchAll(/(?:安全标签|警示标签|安全标牌)\s*(?:编号|代号)?\s*[:：#]?\s*([A-Z]{1,5}\d{5,9})(?![A-Z0-9_.-])|(?<![A-Z0-9_.-])([A-Z]{1,5}\d{5,9})\s*(?:号|的)?\s*(?:安全标签|警示标签|安全标牌)/gi)];
  const identifiers = new Set(named.map(hit => (hit[1] || hit[2]).toUpperCase()));
  if (identifiers.size !== 1) return;
  const code = [...identifiers][0];
  const matching = exact.filter(chunk => chunk.entryType === '安全操作' && chunk.locator &&
    /^\s*(?:安全标签|警示标签|安全标牌)\s*([A-Z]{1,5}\d{5,9})(?![A-Z0-9_.-])/i
      .exec(chunk.heading.split('｜').at(-1) ?? '')?.[1].toUpperCase() === code);
  if (matching.length !== 1) return;
  const text = fields(matching[0].text).find(field => field.label === '手册要点')?.text;
  if (text && !assessSuggestedAction(text).restricted) return { chunk: matching[0], text: '原厂安全标签写明，' + text };
}

/** Identify questions asking for a schedule, checklist, or service provider. The
 * entire question must be about the subjects actually reviewed for this row. */
function reviewedMaintenanceList(question: string, manualFields: { label: string; text: string }[]) {
  const topics = manualFields.find(field => field.label === '保养清单主题')?.text.split('、') ?? [];
  const answer = manualFields.find(field => field.label === '保养清单答复');
  if (!answer || !topics.some(topic => question.includes(topic)) ||
      !/多久|周期|多少小时|几小时|哪些|由谁|谁来|要查什么|几个小时/.test(question)) return;
  let rest = question;
  for (const topic of topics.sort((a, b) => b.length - a.length)) rest = rest.replaceAll(topic, '');
  rest = rest.replace(/请问|请查|手册|说明书|规定|保养清单|保养表|正常工况|正常|一般|特别|极湿|泥泞|作业|工况|遇到|情况|分别|调整周期|怎样调整|需要|应该|应当|工作小时|多少小时|几小时|小时|多久|哪些|由谁|谁来|什么时候|什么|清洁|检查|润滑|加润滑脂|加脂|周期|保养|列在|机型|时|哪|在|每|的|中|和|与|或|要|查|把|由|[0-9]+/gu, '');
  if (!rest && !assessSuggestedAction(answer.text).restricted) return answer;
}

/** These author-reviewed fields describe intervals, table differences and service responsibility.
 * Only attach a factual table answer to a matching manual and a maintenance lookup. */
function maintenanceTableAnswer(question: string, manualFields: { label: string; text: string }[]) {
  if (!/保养|工时|维护|周期|手册|日检|小时|每年|每天|几年|多久|到期|几档|用什么脂|哪种脂|送去查|次级滤芯|要查什么|几处|几安|多少安|几分钟|几夸脱|到什么位置|在哪|哪里|哪几个盒|哪一槽|编号|离多远/i.test(question) ||
      /怎么拆|怎样拆|如何拆|短接|跨接|跳过|绕过|失灵|失控|不起动|无法启动|不工作|不制冷|漏油|受伤|事故|调压/.test(question)) return;
  const text = question.toUpperCase().replace(/\s/g, '');
  const hours = new Set(text.match(/[0-9]+/g) ?? []);
  const matches = manualFields.filter(field => field.label === '查表答疑').flatMap(field => {
    const [topics, answer] = field.text.split('｜');
    if (!answer || assessSuggestedAction(answer).restricted) return [];
    const matched = topics.split('、').filter(term =>
      /^\d+$/.test(term) ? hours.has(term) : text.includes(term.toUpperCase().replace(/\s/g, '')));
    if (!matched.length) return [];
    return [{ text: answer, score: Math.max(...matched.map(t => t.length)) + matched.length / 10 }];
  }).sort((a, b) => b.score - a.score);
  return matches[0];
}

/** Match the subject of a published figure across all eligible editions. Each
 * group names one required feature; alternatives are the terms a reader uses for it. */
export function diagramReference(question: string, chunks: readonly KnowledgeChunk[], model?: string) {
  if (chunks.length === 1 && isFigureLabel(chunks[0])) {
    const label = figureLabelReference(question, chunks[0], model);
    if (!label) return;
    if (!assessSuggestedAction(label.text).restricted) return label;
    // A section title can sound like an instruction (e.g. disconnecting
    // a high-pressure hose). Cite the neutral chapter only. Never pass
    // through an unsafe caption, chapter, or an appended instruction.
    const chapter = label.text.replace(/(。见《[^《》。\r\n]+?) · [^《》。\r\n]+》。$/, '$1》。');
    if (chapter !== label.text && !assessSuggestedAction(chapter).restricted) return { ...label, text: chapter };
    return;
  }
  // A parked machine's next scheduled use sets the storage duration. Keep a request to
  // operate through a fault subject to the usual action exclusions.
  const storageQuestion = /长期封存|封存处理/.test(question) && /拆下(?:蓄电池|电瓶)/.test(question)
    ? question.replace(/(?:停到明天|正常停放一晚)继续作业(?=[，,])/, '短期停放') : question;
  const directoryOnly = chunks.length > 0 && chunks.every(chunk => chunk.entryType === '资料索引') &&
    isManualDirectoryLookup(question);
  const actionText = storageQuestion.replace(/液压(?:油)?滤(?:清器|芯)(?:的)?旁路(?:报警|警告|指示灯)/g, '滤清器警告')
    .replace(/不带电气(?:悬架|悬挂)/g, '机械悬架');
  const speedLookup = question.includes('跑多快') && chunks.some(row => row.entryId?.includes('-SRI-')) &&
    sriSpeedSubjects(question).size === 3;
  // “能不能用这个轮距” is a lookup only on an exact, fully selected loader
  // row. Keep every action, safety, edition and answer check below.
  const markedRow = !!model && chunks.length === 1 && chunks[0].entryId?.includes('-RIM-') &&
    /-(?:LDR|WIDE|KIT|BAN|STOP[01])$/.test(chunks[0].entryId ?? '') && rimTreadSubjects(question, model).size === 3;
  if ((!speedLookup && !markedRow && !isMasseyLiftMechanismLookup(question) && !isMasseyLightingLookup(question) && !/(?:喇叭怎么按|方向盘怎么伸缩)[?？]?$|哪|多少|调速器(?:是)?怎么控制|几(?:缸|级|气门|倍|号|个|种|类|根|块|片|面|段|颗|枚|针|安|组|路|处|页|章|节|只|支|点|次|回|(?:整)?圈|槽|声|格|齿|孔|秒|分钟|小时|升|毫升|毫米|厘米|度|牛米)|有没有规定|有何规定|拧多紧|(?:高度|尺寸|厚度)范围|多高|多长|多大|多厚|多重|多久|何时|什么|为何|为什么|由谁|承办方是谁|找谁|联系谁|向谁(?:咨询|了解|询问)|谁(?:检查|控深)|怎么(?:安排|排列|处理|处置|防护|关闭|取电|插销|核对|复核|观察|查|对(?:应|照)?|操作|看|说|写|印的|分|选|变化|解释)|怎样|如何|有何(?:不同|[^。！？?]{0,12}要求)|是否|是不是|会不会|能否|可以吗|够吗|吗[?？]|还是|区别|区分|对应|同样紧|查表|图上|图中|(?:扭矩|力矩|间隙)[?？]\s*$/.test(question)) ||
      /短接|跨接|旁路|绕过|屏蔽|带电|不停机|试车|继续(?:开|作业|行驶)|怎么修|如何修|怎样修|接哪根线|接线步骤|还伴随|另外还/.test(actionText) ||
      (!directoryOnly && assessSuggestedAction(question).restricted)) return;
  const normalize = (value: string) => value.normalize('NFKC').toUpperCase().replace(/\s/g, '');
  const originalQuery = question.normalize('NFKC');
  const query = normalize(question);
  // A leading sentence that only establishes the manual is common in natural
  // questions. Use the rest as a tie-breaker so this context does not select
  // a cover fact merely because it mentions the edition or market.
  const contextEnd = originalQuery.indexOf('。');
  const header = contextEnd < 0 ? '' : originalQuery.slice(0, contextEnd);
  const subject = manualNumbersIn(header).length && /手册|说明书/.test(header) ?
    originalQuery.slice(contextEnd + 1).trim() : '';
  const normalizedSubject = normalize(subject);
  // The same device can receive IGN and BAT through different load centers.
  // A named box or subtable in the question must occur in the selected figure.
  const boxIds = (text: string) => [...text.matchAll(/\bPLB-([A-Z])(?:-(\d+))?\b/gi)]
    .map(match => [match[1].toUpperCase(), match[2]] as const);
  const requestedBoxes = boxIds(question);
  // Keep the supplied tractor in the chart lookup. Two versions of
  // the MW27 frame share a wheel, but their position values differ.
  const rim = model && chunks.some(chunk => chunk.entryId?.includes('-RIM-'))
    ? rimTreadSubjects(originalQuery, model) : undefined;
  const requestedFigures = deereFigureNumbers(question);
  const warrantyQuestion = /保修|保证条款|warranty/i.test(subject || question);
  const marketOnly = /^(?:加拿大|美国|北美|澳大利亚|澳洲|欧洲|欧盟|日本|中国|CANADA|USA|EU)$/i;
  const airFilterLookup = isAirFilterManualLookup(question);
  const candidates: { chunk: KnowledgeChunk; text: string; score: number; boundary: boolean; subjectMatch: boolean; scopedFilter: boolean }[] = [];
  for (const chunk of chunks) {
    if (!chunk.locator || chunk.retrieval?.recall === 'vector') continue;
    for (const field of fields(chunk.text)) {
      if (field.label !== '图表查值' && field.label !== '图表边界') continue;
      if (chunk.entryType === '资料核验' && field.label !== '图表边界') continue;
      const [terms, answer] = field.text.split('｜');
      if (!answer || assessSuggestedAction(answer).restricted) continue;
      if (requestedFigures.some(figure => !deereFigureNumbers(terms + " " + answer).includes(figure))) continue;
      if (!masseyFigureReferenceMatches(question, `${terms} ${chunk.locator}`) ||
          !masseyPtoProcedureMatches(question, chunk.locator ?? '')) continue;
      const figureBoxes = boxIds(answer);
      if (requestedBoxes.some(([box, subtable]) => !figureBoxes.some(([id, number]) => id === box && (!subtable || subtable === number)))) continue;
      const groups = terms.split('＋').map(group => group.split('、').map(normalize)
        .filter(term => term.length > 1 && !(marketOnly.test(term) && (warrantyQuestion || subject && !normalizedSubject.includes(term))) &&
          matchesManualLookupTerm(originalQuery, query, term, undefined, undefined, rim?.size ? rim : undefined)));
      if (groups.some(group => !group.length)) continue;
      const score = groups.reduce((sum, group) => sum + Math.max(...group.map(term => term.length)), 0);
      const subjectMatch = Boolean(subject) && groups.every(group =>
        group.some(term => matchesManualLookupTerm(subject, normalizedSubject, term)));
      const scopedFilter = airFilterLookup && chunk.applicability === 'matched' && isAirFilterManualEntry(chunk);
      candidates.push({ chunk, text: sriSpeedReading(chunk, axleReading(chunk, question, terms, answer)), score, boundary: field.label === '图表边界', subjectMatch, scopedFilter });
    }
  }
  candidates.sort((a, b) => Number(b.boundary) - Number(a.boundary) ||
    Number(b.scopedFilter) - Number(a.scopedFilter) || Number(b.subjectMatch) - Number(a.subjectMatch) || b.score - a.score);
  const best = candidates[0];
  if (best && !candidates.some(other => other.boundary === best.boundary && other.scopedFilter === best.scopedFilter && other.subjectMatch === best.subjectMatch && other.score === best.score &&
    (other.chunk.entryId !== best.chunk.entryId || other.text !== best.text))) return best;
}

function reviewedCodeRow(chunks: readonly KnowledgeChunk[], request: ReturnType<typeof requestedFaultCodes>[number]) {
  const qualified = request.controller && request.number.includes('.');
  if (!qualified && !integerDisplayCode.test(request.number)) return;
  const code = qualified ? `${request.controller} ${request.number}` : request.number;
  const key = faultCodeKey(code);
  const contains = (list: string | undefined) => list?.split('、').some(item => faultCodeKey(item.trim()) === key);
  const matches = chunks.filter(chunk => chunk.locator && chunk.faultCodes?.some(value => faultCodeKey(value) === key) &&
    (qualified ? chunk.controllerCodeTable : chunk.text.includes('码组解读')));
  if (matches.length !== 1) return;
  const chunk = matches[0];
  const doc = fields(chunk.text);
  const pages = doc.filter(f => f.label === '代码原页' && contains(f.text.split('｜')[1])).map(f => f.text.split('｜')[0]);
  const meanings = qualified
    ? doc.filter(f => f.label === '报码释义' && contains(f.text.split('｜')[0])).map(f => f.text.split('｜')[1])
    : doc.filter(f => f.label === '码组解读').map(f => f.text);
  if (pages.length !== 1 || !/^\d+$/.test(pages[0]) || meanings.length !== 1 ||
      !meanings[0] || assessSuggestedAction(meanings[0]).restricted) return;
  return { chunk, text: `报码 ${code} 见本册 PDF 物理第${pages[0]}页。${meanings[0]}` };
}

// Each table row lists the full model names before the separator. A group on
// the manual cover does not establish a value for every model in its tables.
function modelTableReference(query: string, model: string, chunks: readonly KnowledgeChunk[]) {
  const subject = query.replace(/请问|请查|手册中?|说明书|这台|该机|机型|规定|分别|应为|是多少|多少|几升|多大|什么|如何|怎样|对照|核对|的|与|和|为|是/g, '');
  const topics = [
    ['燃油箱容量', /^(?:柴油箱|燃油箱)(?:标称|灌注|加注|容量|容积|能装|可装|升)*$/],
    ['动力输出轴测功规格', /^(?=.*(?:动力输出轴|PTO))(?=.*(?:功率|测功))(?:动力输出轴|PTO|发动机|标定转速下?|最大|输出|功率|轴端|测功|工况|区间|下限|记录)+$/i],
    ['悬挂性能规格', /^(?=.*(?:悬挂|提升))(?=.*(?:提升力|行程|沉降))(?:液压|三点悬挂|下悬挂点|悬挂|最大|提升力|提升行程|静沉降率?|记录|30分钟|下限)+$/],
    ['牵引性能规格', /^(?=.*牵引)(?:标定|最大|牵引力|牵引功率|牵引点高度|检测记录|安全架型?|驾驶室型?)+$/],
  ] as const;
  const label = topics.find(([, vocabulary]) => vocabulary.test(subject))?.[0];
  if (!label) return;
  for (const chunk of chunks) {
    if (chunk.entryType !== '操作/维护知识' || !chunk.locator || chunk.retrieval?.recall === 'vector') continue;
    for (const field of fields(chunk.text)) {
      if (field.label !== label) continue;
      const [models, value] = field.text.split('｜');
      if (value && models.split('、').some(name => name.trim().toUpperCase() === model.toUpperCase())) {
        return { chunk, text: model + '：' + value };
      }
    }
  }
}

// These four fields contain inspection values only. A second topic or requested
// repair leaves the document lookup and follows the existing diagnosis route.
function publishedMaintenanceLabel(question: string, fullQuestion: string): string | undefined {
  const subject = question.replace(/^(?:请问|请查)?(?:这本)?(?:俄文|中文|英文)?(?:手册|说明书|原表)?(?:规定|记载|中的)?/, '');
  if (/风扇皮带/.test(subject) && /挠量|挠度|多大力|检测载荷/.test(subject) &&
      /^(?:风扇皮带|中段|张力|张紧度|检查|检测|载荷|挠量|挠度|压力|按|多大力|是多少|多少|下|为|和|与|的)+$/.test(subject)) return '风扇皮带张力读数';
  if (/传动系油尺|传动系油位/.test(subject) && /多久|几分钟|多少分钟|位置|哪里/.test(subject) &&
      /^(?:传动系油尺|传动系油位|油尺|加油|补油|加注|后|要|等|待|多久|多长时间|几分钟|多少分钟|复测|读数|再测|怎么找|位置|在哪里|和|与|的)+$/.test(subject)) return '传动系油尺读数条件';
  if (/驾驶室/.test(fullQuestion) && /滤芯/.test(subject) && /多久|周期|多少小时/.test(subject) &&
      /^(?:配(?:备|有)?|舒适|驾驶室|空气滤芯|滤芯|多久|周期|多少小时|检查|清洁|更换|一次|与|和|的)+$/.test(subject)) return '驾驶室空气滤芯保养周期';
  if (/驻车(?:制动)?手柄/.test(subject) && /多久|周期|多少小时/.test(subject) &&
      /^(?:驻车制动|驻车|手柄|自由行程|多久|周期|多少小时|检查|一次|的)+$/.test(subject)) return '驻车手柄检查周期';
}

function hasUnconfirmedPublicationDetails(chunk: KnowledgeChunk): boolean {
  return chunk.emissionStageUnknown === true &&
    (chunk.scopeBoundary ?? '').split(/[；;。\n]/).some(part => ['排放、生产年款和市场版次待核实', '年款、出版版次和中国排放阶段待核实', '实车年款及中国排放阶段待核实'].includes(part.trim()));
}

// A cover-listed model with an unknown serial range may support a description
// of the book's table. It still cannot authorize a diagnosis or instructions.
function editionLimitedReference(chunk: KnowledgeChunk | undefined, input: DiagnosticReplyInput, tableLookup = false): boolean {
  const { scope, coordination } = input;
  if (!chunk || !scope.model || scope.engineModel || scope.faultCodes?.length || !chunk.requiresExactModel ||
      !chunk.locator || chunk.applicability !== 'matched' ||
      chunk.diagnosticEvidence === false || chunk.retrieval?.referenceOnly || chunk.retrieval?.recall === 'vector' ||
      !hasIndexedReference(chunk) || referenceVerification(chunk.status) !== 'verified' ||
      assessSuggestedAction(input.currentQuery || input.query).restricted) return false;
  const candidate = coordination.candidates?.find(row => row.entryId === chunk.entryId);
  if (!candidate || candidate.excluded) return false;
  if (candidate.relevance.level !== 'high') {
    if (!tableLookup || candidate.relevance.level !== 'medium') return false;
    // An authored configuration limit may be requested by its part number alone. Match all
    // groups on that same reviewed card; a medium-relevance positive value remains excluded.
    const explicitBoundary = diagramReference(input.currentQuery || input.query, [chunk], input.scope.model);
    if (!explicitBoundary?.boundary || !/不能|不可|未列|未提供|不作|不代表|没有给出|需要对应|数值不同/.test(explicitBoundary.text)) return false;
  }
  const unresolved = chunk.scopeBoundary?.split(/[；;。\n]/).map(s => s.trim()).filter(s => UNCERTAIN.test(s));
  if (unresolved && new Set(unresolved).size === 1 && hasUnconfirmedPublicationDetails(chunk)) {
    return tableLookup || /手册|说明书|原表/.test(input.currentQuery || input.query);
  }
  const editionQuestion = input.reportedQuestion ?? input.currentQuery ?? input.query;
  const unresolvedClauses = unresolved?.flatMap(note => note.split('，')).filter(note => UNCERTAIN.test(note));
  if (tableLookup && chunk.emissionStage && editionQuestion.includes(chunk.emissionStage) &&
      unresolvedClauses?.length && unresolvedClauses.every(note => /^封面\d{4}-\d{1,2}-\d{1,2}与前言\d{4}-\d{1,2}关系待核实$/.test(note))) return true;
  if (!unresolved?.length || !unresolved.every(s => /^(?:手册编号\/版次\/)?序列号覆盖待核实$/.test(s))) return false;
  return true;
}

function editionLimitedFaultReference(chunk: KnowledgeChunk | undefined, input: DiagnosticReplyInput): string | undefined {
  if (!chunk || chunk.entryType !== '维护/故障知识') return;
  let matchedLookup = false;
  if (hasUnconfirmedPublicationDetails(chunk)) {
    const question = input.currentQuery || input.query;
    const title = chunk.heading.split('｜').at(-1) ?? '';
    const requestsTable = /手册|说明书|原表/.test(question);
    const comparesSymptoms = /区分|区别|差异|有何不同/.test(question);
    if (!requestsTable && !comparesSymptoms) return;
    if (!/原因|区分|区别|哪些[\p{Script=Han}]{0,5}可能/u.test(question) || /怎么修|如何修|怎么换|如何换|试车|调压|拆卸|继续开|继续作业|继续运行|另外|同时还|还伴随|还出现/.test(question) ||
        ![...question.matchAll(/(?=([\p{Script=Han}]{4}))/gu)].some(match => title.includes(match[1]))) return;
    matchedLookup = true;
  }
  matchedLookup ||= !!faultTableDescription(chunk) && !!diagramReference(input.currentQuery || input.query, [chunk], input.scope.model);
  if (!editionLimitedReference(chunk, input, matchedLookup)) return;
  return faultTableDescription(chunk);
}

/** Earlier table imports use one verified row per possible cause. Read
 * the matching original field, never the neighbouring intervention field.
 * These are excerpts, not an assertion that every cause has been found. */
function printedBrakeCauses(input: DiagnosticReplyInput, exact: KnowledgeChunk[]) {
  const { scope, coordination } = input;
  const question = input.currentQuery || input.query;
  if (!scope.model || !scope.brand || scope.engineModel || scope.faultCodes?.length ||
      coordination.route !== 'safe' || coordination.reason !== 'high_risk_restricted' ||
      assessSuggestedAction(question).restricted) return;
  const requested = spokenEntryId(question);
  if (!requested?.startsWith('TF1000-')) return;
  const rows = exact.filter(c => c.entryId === requested &&
    c.entryType === '维护/故障知识' && c.pages?.pdf && c.locator && c.sourceId && c.version && c.scopeBoundary &&
    c.models?.some(model => model.toUpperCase() === scope.model!.toUpperCase()) && c.retrieval?.recall !== 'vector' && !c.trialSample &&
    /^- 故障现象：制动力不足。?$/m.test(c.text) && coordination.candidates?.some(r =>
      r.entryId === c.entryId && r.sourceId === c.sourceId && !r.excluded && r.modelMatch === 'exact' &&
      r.sourceIndexed && r.referenceVerification === 'verified' && r.relevance.level === 'high'));
  const first = rows[0];
  if (!first) return;
  const condition = (c: KnowledgeChunk) => fields(c.text).find(f => f.label === '适用条件')?.text;
  const applies = condition(first);
  if (!applies || rows.some(c => c.sourceId !== first.sourceId || c.version !== first.version ||
      c.locator !== first.locator || c.scopeBoundary !== first.scopeBoundary || condition(c) !== applies)) return;
  const background: NonNullable<DiagnosticReply['background']> = [];
  for (const row of rows) {
    const cause = faultTableDescription(row);
    if (!cause) return;
    const prior = background.find(item => sameClause(item.text, cause));
    if (prior) prior.evidenceIds.push(row.entryId!);
    else background.push({ text: cause, evidenceIds: [row.entryId!] });
  }
  return { background, applies, note: [first.version, first.locator].join(' · ') };
}

function faultTableDescription(chunk: KnowledgeChunk): string | undefined {
  const text = fields(chunk.text).find(f => f.label === '原表可能原因')?.text;
  if (!text || /\d|更换|拆下|拧动|短接|调压|应当|必须/.test(text) || assessSuggestedAction(text).restricted) return;
  return plain(text);
}

const clauses = (text: string) => text.split(/[；;\n]/).map(plain).filter(value => value.length >= 4 &&
  !/^(?:未知|暂无|资料不足|待补|未提供|未记录|不提供|没有提供|仅资料|整理边界)/.test(value));

function alreadyReported(text: string, progress: string): boolean {
  const normalized = (value: string) => value.replace(/[\s，,。；;：:、]/g, '').replace(/检查|查看|观察|确认|核对|请|先|已经|已|正常|完成|更换|过/g, '');
  const subject = normalized(text);
  if (subject.length < 2) return false;
  return progress.split(/[。；;\n]/).some(report => /已|检查.*(?:正常|异常|完成)|换过|看过|测过/.test(report) &&
    (normalized(report).includes(subject) || subject.includes(normalized(report)) && normalized(report).length >= 2));
}

// User reports only suppress repeated questions/hypotheses; they never verify a repair.
function contradictedByReport(cause: string, progress: string): boolean {
  return /电瓶|蓄电池|电池/.test(cause) && /电瓶|蓄电池|电池/.test(progress) &&
    /(?:电瓶|蓄电池|电池)(?:已经|已)?(?:检查|检测|测量)?(?:过)?(?:，|,|结果|为|是|：|:|\s)*(?:正常|电量充足|电压正常)/.test(progress) &&
    /电量不足|电压低|亏电|电力不足|电池损坏|电瓶损坏|蓄电池损坏/.test(cause);
}

const brakeWord = /制动|刹车|脚刹|手刹|刹不住/;

function observedQuestion(query: string, progress: string): DiagnosticReply['questions'][number] {
  if (brakeWord.test(query) && !/制动灯|刹车灯|制动阀|接头|挂车|图中/.test(query)) {
    if (!/已(?:经)?停(?:稳|好|车)|停稳了|停好了|停着|没开车|没在开|只查|只想查/.test(progress)) {
      return { text: '现在车已安全停稳了吗？请先确保人身安全，停稳后再回复。' };
    }
    return { text: '回想上次的表现，是整车难以停住、制动时跑偏，还是驻车后溜车？不要试刹。',
      options: ['整车难以停住', '制动时跑偏', '驻车后溜车', '没留意'] };
  }
  if (/水温|冷却|过热|温度.*高/.test(query)) {
    if (!/冷车|热车|启动后|作业.{0,8}(?:分钟|小时)|旋耕|带负荷|负荷|负载/.test(progress)) return {
      text: '水温异常是在冷车刚启动时，还是已经作业一段时间后出现？只说已经观察到的情况即可。',
      options: ['冷车刚启动', '作业一段时间后', '还不确定'],
    };
    return { text: '是否已有空载或轻负荷时的水温表现记录，以及报警原文？只补充已有观察，不要为此试车或开盖。', options: ['有，补充原文或现象', '未观察到', '不确定'] };
  }
  if (/动力不足|没劲|没力气|无力/.test(query)) return {
    text: '无力时是发动机转速也上不去，还是转速正常但行驶或牵引无力？只描述已有现象。',
    options: ['转速也上不去', '转速正常但行驶无力', '还分不清'],
  };
  if (/启动|起动|不着车|打不着/.test(query)) {
    if (/(?:起动机|启动机|马达).{0,5}(?:不转|转得慢|转速正常|转得正常|正常转动)/.test(progress)) {
      if (/无(?:报警|故障码)|没有(?:报警|故障码)|未(?:见|发现)(?:报警|故障码)/.test(progress)) return {
        text: '除已报告的起动表现外，异常是在什么工况下首次出现的，近期是否有维护或接线变化？不用再次试启动。',
        options: ['维护后出现', '停放后出现', '作业中出现', '还不确定'],
      };
      return { text: '有没有已看到的报警或故障码原文？只补充现有记录，不要为此重新试启动。', options: ['没有报警或故障码', '有，补充原文', '尚不清楚'] };
    }
    return {
    text: '当时是起动机不转、转得慢，还是转得正常但发动机不着？不用重复试启动。',
    options: ['起动机不转或转得慢', '起动机转得正常但不着', '不确定'],
    };
  }
  return { text: '异常是在什么工况下出现的，同时还有哪些已经观察到的现象？无需新增试车或拆检。' };
}

export function tyreDetails(field: TyreField, scope: RetrievalContext, question = ''): Pick<DiagnosticReply, 'understanding' | 'questions' | 'sourceNote'> {
  const model = /^7(?:210|230|250|270|290|310)r$/i.test(scope.model ?? '') ? '' : '完整型号、';
  if (field === 'outerSize') {
    const wheel = /前轮|前胎/.test(question) !== /后轮|后胎/.test(question);
    const next = wheel ? '已有照片或记录里，胎侧的完整标记怎么写？' : '先说是前轮还是后轮？';
    return {
      understanding: '外侧轮胎规格要看胎侧标记。外轮距是两轮的间距，不能当成轮胎尺寸。',
      questions: [{ text: next + '核对原配时还要按' + model + '整机序列号和随车手册印次确认。' }],
      sourceNote: '暂不引用其他配置的轮胎参数。',
    };
  }
  const identity = '请核对' + model + '整机序列号、随车手册编号和印次。';
  const [understanding, detail] = {
    outerTread: ['还不能确定这台车的外轮距上限。钢制和铸造后轮要分开查。', '请确认是否为夹式双胎，以及后轮是钢制还是铸造。'],
    pressure: ['没有匹配到这组条件的原表基准胎压。不能用每胎最大载荷替代胎压，也不能套用相邻轴荷档。', '请核对前后轮位置、单胎或双胎、胎侧规格、载荷指数、速度级别和实测整桥轴荷（kg）。'],
  }[field];
  return { understanding, questions: [{ text: identity + detail }], sourceNote: '本次没有引用未匹配的手册参数。' };
}

/** Deterministic, read-only answer plan; no new cause or parameter is invented. */
export function buildDiagnosticReply(input: DiagnosticReplyInput): DiagnosticReply {
  const { coordination, scope } = input;
  const progress = input.progress ?? '';
  const query = plain(input.symptomQuery || input.query || input.currentQuery || '当前故障现象').slice(0, 220);
  const machine = plain([scope.brand, scope.model].filter(Boolean).join(' '));
  const identity = machine ? machine + '，' : '';
  const systemName = /水温|过热|冷却|开锅/.test(query) ? '冷却系统'
    : /起动|启动|打不着/.test(query) ? '起动系统'
    : /液压|提升器/.test(query) ? '液压系统' : '故障';
  const chunks = input.chunks.filter(chunk => referenceVerification(chunk.status) !== 'failed');
  const exact = chunks.filter(chunk => hasReliableManualEvidence([chunk]) &&
    (!coordination.candidates?.length || coordination.candidates.some(candidate => candidate.entryId === chunk.entryId &&
      !candidate.excluded && candidate.modelMatch === 'exact')));
  const general = chunks.filter(chunk => chunk.entryType === '通识学习' && (chunk.generalEvidence || chunk.retrieval?.tier === 'general') &&
    (!coordination.candidates?.some(c => c.entryId === chunk.entryId) ||
      supportsReportedTopic([query, input.reportedQuestion, input.currentQuery].filter(Boolean).join(' '), chunk)));
  const reference = chunks.filter(chunk => hasIndexedReference(chunk));
  // Entries in the same batch often carry the same long review note. Group
  // identical notes while keeping every entry associated with its status.
  const generalByStatus = new Map<string, string[]>();
  for (const chunk of general) {
    const status = chunk.status || '核验状态未说明';
    const ids = generalByStatus.get(status) ?? [];
    ids.push(chunk.entryId || chunk.heading);
    generalByStatus.set(status, ids);
  }
  const generalSourceSummary = [...generalByStatus].map(([status, ids]) => `${ids.join('、')}（${status}）`).join('；');
  const reply: DiagnosticReply = {
    topic: query,
    understanding: identity + (scope.model
      ? '需要结合报警和工况区分' + systemName + '异常的原因。'
      : '先确认机型和出现异常时的工况，才能对照手册缩小范围。'),
    supportLevel: exact.length ? 'manual' : general.length ? 'general' : reference.length ? 'reference_only' : 'none',
    causes: [], suggestions: [], questions: [],
    sourceNote: exact.length ? `本次可参考匹配且已核对的资料：${exact.map(chunk => chunk.entryId).join('、')}。文献核对不代表本机已经确诊或实车验证。`
      : general.length ? `本次参考${generalSourceSummary}通识（无手册页码），只能解释一般原理，不能作为本机参数或维修操作依据。`
      : reference.length ? '找到的资料仍需确认适用范围或核验状态，本次不据此给出具体故障原因、参数或维修步骤。'
      : coordination.retrievalOutcome === 'no_manual' ? '目前已登记来源中没有匹配本次车型的手册范围；不能据此确定部件故障或专用参数。'
      : coordination.retrievalOutcome === 'no_results' ? '本次检索没有找到支持这一问题的资料，这不代表没有该机型手册。请补充现场信息后再缩小检索范围。'
      : '目前没有能直接支持本次机型诊断的匹配手册依据，不能据此确定部件故障或专用参数。',
  };
  const current = input.currentQuery || input.query;
  if (coordination.route === 'safe' && tyreFailure(current)) {
    reply.understanding = '轮胎爆裂、鼓包、漏气或结构破损有失控和伤人风险。请按安全规程停止作业并安全停车，不得继续行驶、充气或自行拆装。';
    reply.supportLevel = 'none';
    reply.sourceNote = '这是现场安全提示，未据此判定故障原因或给出轮胎参数。';
    reply.suggestions.push({ text: '让人员远离轮胎和轮辋，请具备资质的轮胎维修人员现场处理。', kind: 'professional', evidenceIds: [], priority: 1 });
    return reply;
  }
  if (coordination.route === 'safe' && clutchServiceRisk(current)) {
    reply.understanding = '先按本机规程安全停机，防止车辆移动。不要自行分离车身或拆压盘，车体移位和弹簧释放都可能伤人。仅凭打滑不能决定换件。';
    reply.sourceNote = '现场安全提示。';
    reply.supportLevel = 'none';
    reply.suggestions.push({ text: '由合格维修人员按实车结构和对应工装要求核对。', kind: 'professional', evidenceIds: [], priority: 1 });
    return reply;
  }
  const pumpRisk = pumpServiceRisk(current);
  if (coordination.route === 'safe' && pumpRisk) {
    reply.understanding = pumpRisk === 'line'
      ? '不要松开或拆卸喷油管排气。高压燃油可能穿透皮肤。先按本机规程安全停机，远离泄漏处，禁止用手试漏。'
      : '不要自行调高泵压或阀的设定值。先安全停机，远离可能下落的机具和带压管路。换过泵或提升无力都不能证明需要加压。';
    reply.supportLevel = 'none';
    reply.sourceNote = '现场安全提示，尚未判定故障原因。';
    reply.suggestions.push({ text: pumpRisk === 'line'
      ? '请合格人员按实际柴油机的规程核实低压油路。若燃油可能射入皮肤，立即就医并说明高压注入风险。'
      : '请维修人员核对实装泵、阀和管路的额定值及匹配情况。', kind: 'professional', evidenceIds: [], priority: 1 });
    return reply;
  }
  const tyreField = sevenRTyreField(current, scope);
  if (tyreField && !input.faultCodeClarification && (coordination.reason === 'tyre_details' ||
      (coordination.route === 'safe' || coordination.route === 'local') &&
      !diagramReference(current, exact.filter(chunk => tyreFieldMatches(tyreField, chunk, current))))) {
    Object.assign(reply, tyreDetails(tyreField, scope, current), { supportLevel: 'none' });
    if (coordination.route === 'safe') {
      reply.understanding += '涉及操作风险时先按规程安全停机，切勿据此调整或试车。';
      reply.suggestions.push({ text: '请具备资质的人员现场核实轮胎和轮辋状况。', kind: 'professional', evidenceIds: [], priority: 1 });
    }
    return reply;
  }
  const codeHint = !exact.length && (coordination.route === 'local' || coordination.route === 'clarify') &&
    (input.faultCodeClarification ?? japaneseCodeScopeHint(input.query, scope));
  if (codeHint) {
    reply.understanding = codeHint.text;
    reply.questions = [{ text: codeHint.question }];
    reply.supportLevel = 'none';
    reply.sourceNote = '当前信息仅用于核对手册范围及报码，尚未选定可用于本机的故障表行。';
    return reply;
  }
  if (coordination.route === 'clarify') {
    reply.understanding = coordination.reason === 'knowledge_conflict'
      ? '本次资料之间存在尚未解决的差异，先核对适用条件，避免把不同范围的说法混在一起。'
      : '本次设备信息还需要确认，先明确咨询对象，再继续之前的故障分析。';
    reply.questions = [{ text: coordination.reason === 'identity_required'
      ? '请提供品牌、完整型号和报警或故障码原文；暂时不知道的项目可以说明。'
      : coordination.reason === 'identity_conflict' && /两驱|二驱|四驱|[两二四]轮驱动|\b[24]wd\b/i.test(input.currentQuery || input.query)
      ? '请核对铭牌上的完整型号、实际前桥驱动型式，以及要查的是前桥还是后桥。'
      : '请确认本次设备的品牌与完整型号，哪项需要更正？' }];
    reply.supportLevel = reference.length ? 'reference_only' : 'none';
    return reply;
  }
  // A reviewed handbook answer can carry its own conditions and page. Keep a
  // procedural lookup on the first matching source instead of combining advice
  // from loosely related parts. Fault reports retain the normal diagnostic path.
  const question = input.currentQuery || input.query;
  const trial = trialScopeForQuery(input.query).trial;
  const trialSources = trial?.sourceIds;
  if (coordination.route === 'local' && trialSources && !chunks.some(chunk => chunk.sourceId && trialSources.includes(chunk.sourceId))) {
    reply.understanding = '按所给报告号、机型和样机信息，没有找到可归于本次查询的故障记录。';
    reply.supportLevel = 'none';
    reply.questions = [{ text: '请核对报告封面编号和完整机型。如询问某台样机，请核对故障表中的样机号或整机编号。' }];
    reply.sourceNote = '此次没有引用其他报告或样机的故障行。';
    return reply;
  }
  // A disagreement recorded against the original pages can answer a lookup without selecting either value.
  const disagreementLabel = /防冻液|冷却液/.test(question) && /多久|多少小时|周期|期限|有效期/.test(question) ? '冷却液更换周期分歧'
    : /转向/.test(question) && /油/.test(question) && /多久|多少小时|周期|期限/.test(question) ? '转向换油周期分歧'
    : /前驱动桥|前桥|轮边/.test(question) && /油品|齿轮油|传动液压油|用什么油/.test(question) ? '前桥油品分歧'
    : /离合器?/.test(question) && /自由行程|空行程/.test(question) ? '离合器自由行程分歧' : undefined;
  const disagreementSource = scope.model && disagreementLabel
    ? exact.find(chunk => fields(chunk.text).some(field => field.label === disagreementLabel)) : undefined;
  const subject = scope.model ? question.toUpperCase().replaceAll(scope.model.toUpperCase(), ' ') : question;
  const specQuestion = queryWithoutIdentity(subject).replace(/[\s，、。？！,?.!]/g, '');
  const modelRow = scope.model && !scope.faultCodes?.length && !scope.engineModel
    ? modelTableReference(specQuestion, scope.model, exact) : undefined;
  const reportedQuery = exact.length === 1 && exact[0].spnFmiTable ? input.query : question;
  const fastenerTorque = /螺栓|螺钉|螺母|紧固件/.test(question) && /扭矩|力矩/.test(question);
  const reportedCodes = scope.model ? requestedFaultCodes(queryWithoutIdentity(reportedQuery), scope.faultCodes ?? []) : [];
  // An inferred code like "M12 4.8" can be a size and strength class in a torque query.
  const requested = fastenerTorque ? reportedCodes.filter(code =>
    code.explicit || !/^M\d{1,2}$/i.test(code.controller ?? '') || !/^\d+\.\d+$/.test(code.number)) : reportedCodes;
  const row = requested.length && exact.length === 1 && exact[0].singleFaultRow &&
    requested.every(item => matchesSingleFaultRow(exact[0].faultCodes ?? [], item)) ? exact[0] : undefined;
  let rowText = row && fields(row.text).find(field => field.label === '手册要点')?.text;
  if (row?.controllerRow && rowText && row.faultCodes?.length) {
    // Keep the complete cell in the evidence. Speak only the codes asked about.
    const printed = row.faultCodes.length === 1 ? row.faultCodes[0] : '本栏各码';
    const asked = row.faultCodes.filter(code => requested.some(item => matchesSingleFaultRow([code], item)));
    if (asked.length && rowText.startsWith(printed + ' 对应')) rowText = asked.join('、') + rowText.slice(printed.length);
  }
  const codePoint = !assessSuggestedAction(question).restricted
    ? row && rowText && !assessSuggestedAction(rowText).restricted ? { chunk: row, text: rowText }
      : requested.length === 1 ? reviewedCodeRow(exact, requested[0]) : undefined
    : undefined;
  // A report number identifies a historical event even when the reader has not specified a vehicle.
  const trialDocuments = trialSources ? chunks.filter(chunk => chunk.trialSample && chunk.sourceId && trialSources.includes(chunk.sourceId) &&
    hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified') : [];
  const namedManuals = manualNumbersIn(question);
  const printedCodeComparison = requested.length > 0 && namedManuals.length === 1 && asksForPrintedFaultCodeComparison(question);
  const matchingDocumentEngine = (chunk: KnowledgeChunk) => !scope.engineModel ||
    namedManuals.length === 1 && scope.engineModel.trim().toUpperCase() === chunk.engineModel?.trim().toUpperCase();
  // A reader can look up a specific manual's table before confirming a cab or driven axle.
  // Cite its configuration as a condition, and keep the route's safety advice.
  const configurationReferences = namedManuals.length === 1 && !scope.engineModel && !scope.faultCodes?.length
    ? chunks.filter(chunk => (chunk.configuration || chunk.driveConfiguration) && hasReliableManualEvidence([chunk]) &&
      chunk.version && manualNumbersIn(chunk.version).includes(namedManuals[0]) && coordination.candidates?.some(candidate =>
        candidate.entryId === chunk.entryId && !candidate.excluded && candidate.modelMatch === 'unknown' && candidate.relevance.level === 'high'))
    : [];
  // A confirmed booklet may answer a documentary specification question. Keep
  // machine information out of diagnosis and keep any restricted-route advice.
  const glossaryLookup = /缩略语|缩写|术语|简称/.test(question) && /意思|定义|什么/.test(question);
  // Only the exact text of the matched caption can identify a part
  // such as a case drain. A separate report of leakage is a symptom.
  const quotedLabel = chunks.length === 1 && isFigureLabel(chunks[0]) &&
    !!figureLabelReference(question, chunks[0], scope.model);
  const namedSpecifications = namedManuals.length === 1 && scope.model && !scope.faultCodes?.length &&
    (quotedLabel || !/拆|修|换件|调压|加大|校准|试车|继续(?:开|作业|运行|行驶)|漏油|失灵|异响|报警|还伴随|还出现|带压/.test(
      queryWithoutIdentity(question).replace(/维修手册/g, '手册').replace(/保修(?=[、和及与]召回|的?承办方)/g, '质保')))
    ? chunks.filter(chunk => chunk.entryType === '机型资料' && chunk.requiredManualNumber === namedManuals[0] && matchingDocumentEngine(chunk) &&
      chunk.requiresExactModel && chunk.applicability === 'matched' && !chunk.retrieval?.referenceOnly &&
      hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
      coordination.candidates?.some(candidate => candidate.entryId === chunk.entryId && !candidate.excluded &&
        (candidate.modelMatch === 'exact' || glossaryLookup && /^- 图表查值：[^＋｜\r\n]+＋缩略语、术语、/m.test(chunk.text))))
    : [];
  const documentPageLookup = isManualDirectoryLookup(question) &&
    !/故障|漏油|泄漏|冒烟|烧坏|异响|现在|正在|失灵|损坏|怎么办|继续(?:开|作业|行驶)|怎么拆|如何拆/.test(question);
  const manualIndexReferences = scope.model && (coordination.route === 'local' || coordination.route === 'safe' && documentPageLookup) &&
    !scope.engineModel && !scope.faultCodes?.length &&
    (isManualDirectoryLookup(question) || namedManuals.length === 1 && /识别登记表|编号记录表|授权服务中心/.test(question) ||
      /索引|目录|订购号|出版号|\bR\d{4}\b|(?:保修|保证)(?:条款|范围|原表)|保养记录(?:表|单)|(?:过户|转让)(?:记录|登记)(?:表|单)|按需保养(?:清单|记录)|(?:手册|说明书)[^，。！？?]{0,10}哪本|(?:技术|维修)手册(?:编号|书号)|(?:哪本|哪份|哪个)(?:原厂)?(?:使用|操作|维修)?(?:说明书|手册)/.test(question))
    ? chunks.filter(chunk => chunk.entryType === '资料索引' && chunk.applicability === 'matched' &&
      hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
      chunk.scopeBoundary?.trim() && !UNCERTAIN.test(chunk.scopeBoundary) &&
      (!namedManuals.length || namedManuals.length === 1 && chunk.version && manualNumbersIn(chunk.version).includes(namedManuals[0])) &&
      coordination.candidates?.some(candidate => candidate.entryId === chunk.entryId && !candidate.excluded && candidate.modelMatch === 'exact'))
    : [];
  const publishedSpecifications = scope.model &&
    (coordination.route === 'local' || coordination.route === 'safe' && namedManuals.length === 1) &&
    !scope.faultCodes?.length &&
    isManualValueLookup(question)
    ? chunks.filter(chunk => (chunk.entryType === '机型资料' || isAirFilterManualLookup(question) && isAirFilterManualEntry(chunk) ||
      isMasseyTransmissionLookup(question) && chunk.requiredServiceOption === 'mf300_mki_8_speed' && chunk.entryType === '操作/维护知识') &&
      chunk.requiresExactModel && chunk.applicability === 'matched' && matchingDocumentEngine(chunk) &&
      !chunk.retrieval?.referenceOnly && hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
      chunk.scopeBoundary?.trim() && !UNCERTAIN.test(chunk.scopeBoundary) &&
      (!namedManuals.length || namedManuals.length === 1 && manualNumbersIn(chunk.version ?? '').includes(namedManuals[0])) &&
      coordination.candidates?.some(candidate => candidate.entryId === chunk.entryId && !candidate.excluded && candidate.modelMatch === 'exact'))
    : [];
  const documentaryBoundaries = scope.model && (!scope.faultCodes?.length || printedCodeComparison)
    ? chunks.filter(chunk => chunk.entryType === '资料核验' && chunk.applicability === 'matched' && matchingDocumentEngine(chunk) &&
      hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
      chunk.scopeBoundary?.trim() && !UNCERTAIN.test(chunk.scopeBoundary) &&
      (namedManuals.length === 1 && chunk.version && manualNumbersIn(chunk.version).includes(namedManuals[0]) ||
        !namedManuals.length && isManualValueLookup(question) && chunk.requiresExactModel && chunk.requiredServiceOption &&
        !chunk.retrieval?.referenceOnly))
    : [];
  // A verified wiring legend can answer a read-only lookup even when it is
  // excluded from diagnostic evidence. Its dedicated figure fields select the row.
  const wiringLookup = scope.model && !scope.engineModel && !scope.faultCodes?.length &&
    /电气图|电路图|线路图|图例|符号|代号|缩写|小时计|(?:保险丝|熔断器).*标注/.test(question) &&
    !/熔断了|烧坏|短路|漏电|失灵|还伴随|还出现|报警|怎么换|怎样换|如何换|接哪|直接(?:装|换|接)/.test(question);
  const wiringReferences = wiringLookup ? chunks.filter(chunk =>
    (chunk.entryType === '机型资料' || chunk.entryType === '资料核验') &&
    chunk.requiresExactModel && chunk.applicability === 'matched' && !chunk.retrieval?.referenceOnly &&
    hasIndexedReference(chunk) && referenceVerification(chunk.status) === 'verified' &&
    chunk.scopeBoundary?.trim() && !UNCERTAIN.test(chunk.scopeBoundary) &&
    (!namedManuals.length || namedManuals.length === 1 && manualNumbersIn(chunk.version ?? '').includes(namedManuals[0]))) : [];
  const pageReference = documentPageLookup && !requested.length ? diagramReference(question, manualIndexReferences) : undefined;
  const printedCodeReference = printedCodeComparison ? diagramReference(question, documentaryBoundaries) : undefined;
  const diagram = pageReference || printedCodeReference || ((scope.model || trialDocuments.length) && !requested.length ? diagramReference(question,
    chunks.filter(chunk => exact.includes(chunk) || trialDocuments.includes(chunk) || configurationReferences.includes(chunk) ||
      namedSpecifications.includes(chunk) || manualIndexReferences.includes(chunk) || publishedSpecifications.includes(chunk) ||
      documentaryBoundaries.includes(chunk) || wiringReferences.includes(chunk) ||
      hasUnconfirmedPublicationDetails(chunk) && editionLimitedReference(chunk, input, true)), scope.model) : undefined);
  const decal = scope.model && !scope.faultCodes?.length ? safetyDecalReference(question, exact) : undefined;
  const first = disagreementSource || modelRow?.chunk || codePoint?.chunk || decal?.chunk || diagram?.chunk || chunks[0];
  const manualFields = first && exact.includes(first) && scope.model && first.locator &&
    (first.entryType === '操作/维护知识' || first.entryType === '维护/故障知识') ? fields(first.text) : [];
  const reviewedPoint = first?.entryType === '操作/维护知识' ? manualFields : [];
  const disagreement = disagreementSource && fields(disagreementSource.text).find(field => field.label === disagreementLabel);
  const citation = () => {
    const chart = diagram && first === diagram.chunk &&
      (rimTreadReference(first, scope.model) ?? sriSpeedReference(first, scope.model) ?? axleReference(first, scope.model))?.citation;
    if (chart) return chart;
    if (diagram && first === diagram.chunk && isFigureLabel(first)) {
      return [first.requiredManualNumber, first.requiredManualIssue, first.locator, first.entryId].filter(Boolean).join(' ');
    }
    const scopeLines = [...new Set(first.scopeBoundary?.split('\n').filter(Boolean))];
    // A controller row's own boundary repeats the model and book, and
    // adds the equipment restriction. Keep it attached to the cited edition.
    if (first.controllerRow) {
      const condition = fields(first.text).find(field => field.label === '适用范围')?.text;
      if (condition && scopeLines.includes(condition)) {
        return [condition, first.locator, first.entryId].filter(Boolean).join(' ');
      }
    }
    const conditions = first.singleFaultRow ? scopeLines.filter(line => !scopeLines.some(other => other !== line && other.startsWith(line))) : scopeLines;
    return [conditions.join(' '), first.sourceTitle || first.heading, first.locator, first.entryId].filter(Boolean).join(' ');
  };
  const maintenanceList = !scope.engineModel && !scope.faultCodes?.length && !assessSuggestedAction(question).restricted
    ? reviewedMaintenanceList(specQuestion, reviewedPoint) || maintenanceTableAnswer(specQuestion, reviewedPoint) : undefined;
  const reviewedReference = disagreement || modelRow || codePoint || decal || diagram || maintenanceList;
  const bookOnly = !!diagram && first === diagram.chunk && !exact.includes(first);
  const figureCondition = bookOnly && configurationReferences.includes(first)
    ? `这本手册的图表仅用于${first.configuration === 'CAB' ? '驾驶室' : first.configuration === 'ROPS' ? '防翻架' : first.driveConfiguration === '4WD' ? '四轮驱动' : '两轮驱动'}配置，须先核对实车。`
    : bookOnly && !first.trialSample && !isFigureLabel(first) ? '这本手册的图表记载，' : '';
  if (reviewedReference && coordination.route === 'local') {
    reply.understanding = figureCondition + plain(reviewedReference.text);
    if (bookOnly || decal || first.trialSample || diagram && axleReference(first, scope.model)) reply.supportLevel = 'reference_only';
    reply.sourceNote = citation();
    return reply;
  }
  // These fields contain only source specifications. On a restricted route the
  // entire question must ask about that field; symptoms and requests for repair
  // do not match the vocabulary. The safety response still runs unchanged.
  // Only cite a reviewed schedule for a single-topic, read-only lookup. A
  // model's inclusion in a book does not establish its serial range or edition.
  let editionSchedule: { label: string; text: string } | undefined;
  const scheduleCitation = () => `${first.sourceTitle}，${first.locator}（${first.entryId}）。该册列有此型号，实车采用的手册版次和序列号覆盖仍须核对。`;
  if (first?.entryType === '操作/维护知识' && (coordination.route === 'local' || coordination.route === 'safe') && editionLimitedReference(first, input)) {
    const subjects = specQuestion.match(/风扇皮带|变速箱油位|防冻液/g) ?? [];
    const title = first.heading.split('｜').at(-1) ?? '';
    const schedule = fields(first.text).find(field => field.label === '保养周期原文核对');
    const remainder = specQuestion.replace(/风扇皮带|变速箱油位|防冻液/g, '');
    const lookup = remainder.replace(/请问|请查|请|问|这本|本册|英文|手册[上中里]?|说明书[上中里]?|规定|写的|写法|哪一项|如何|怎么|为什么|为何|什么时候|多久|多长时间|多少|每隔|隔|每|一次|保养|检查|更换|张紧度|有效期|期限|年限|周期|时间|按|还是|工作小时|小时|计算|年|两种|说法|不同|不一样|和|与|或|是|为|的|有|[0-9]+/gu, '') === '';
    if (schedule && lookup && subjects[0] && subjects.every(term => term === subjects[0]) && title.includes(subjects[0]) &&
        /周期|有效期|期限|每隔|多久|多长时间|多少|什么时候/.test(remainder) && !assessSuggestedAction(schedule.text).restricted) {
      editionSchedule = schedule;
      if (coordination.route === 'local') {
        reply.supportLevel = 'reference_only';
        reply.understanding = plain(schedule.text);
        reply.sourceNote = scheduleCitation();
        return reply;
      }
    }
  }
  const tyreQuestion = /胎压|轮胎(?:气压|压力)|前束/.test(specQuestion) &&
    /^(?:请问|请|问|手册|标准|原配|前轮|后轮|前后轮|车轮|轮胎|胎压|前束|压力|气压|前后|运输|田间|作业|工况|时|和|与|的|分别|应该|应|是|为|多少|数值|规定|值)+$/.test(specQuestion);
  const batteryQuestion = /电压|冷[起启]动电流/.test(specQuestion) &&
    /^(?:请问|手册|中|更换蓄电池时|蓄电池|电瓶|替换电池|更换电瓶时|标称|额定|电压|冷[起启]动电流|与|和|的|分别|应该|应|是|为|规定|多少|数值)+$/.test(specQuestion);
  const lightCircuitQuestion = /(?:近光|远光|尾)灯|[近远]光前大灯/.test(specQuestion) &&
    /保险丝|继电器/.test(specQuestion) &&
    /^(?:请问|请查|手册|电路图|驾驶室|左侧|右侧|左右|左|右|侧|近光|远光|前大灯|尾灯|灯|保险丝|继电器|开关|编号|位置|对应|分别|是哪|哪个|哪些|个|是什么|为|多少|的|和|与)+$/.test(specQuestion);
  const oilReadQuestion = /发动机|油底壳/.test(specQuestion) && /油位|油尺/.test(specQuestion) &&
    /多久|多长时间|多少分钟/.test(specQuestion) &&
    /^(?:请问|请查|手册|说明书|规定|发动机|油底壳|机油|油位|油尺|停机|熄火|后|要|应|该|等|待|多久|多长时间|多少分钟|才|可|以|用|检查|读取|读|查|的)+$/.test(specQuestion);
  // A reader can ask what a cover-listed manual says without establishing the
  // vehicle's market or emissions edition. Keep the answer at document level.
  let publicationValue: { label: string; text: string } | undefined;
  const maintenanceLabel = publishedMaintenanceLabel(specQuestion, question);
  if (first?.entryType === '操作/维护知识' && hasUnconfirmedPublicationDetails(first) && editionLimitedReference(first, input, !!maintenanceLabel)) {
    const title = (first.heading.split('｜').at(-1) ?? '').replace(/[\s，、。？！,?.!]/g, '');
    const remainder = specQuestion.replace(/^(?:请问|请查)?(?:这本)?(?:手册|说明书|原表)(?:里|中|上)?(?:说的|说)?/, '')
      .replace(/(?:手册|说明书|原表)(?:怎么说|如何描述|写了什么)?$/, '');
    const exactTitle = !!title && remainder === title;
    const oilLevel = /^(?:请问)?发动机(?:机油)?(?:液位|油位)(?:应在)?停机(?:多久|多少分钟)后读取$/.test(remainder);
    const clutchRanges = /^(?:主)?离合器踏板自由行程(?:为什么不同|为什么不一样|有哪几个范围|有哪些不同数值)$/.test(remainder);
    const values = fields(first.text);
    publicationValue = values.find(field =>
      maintenanceLabel !== undefined && field.label === maintenanceLabel ||
      (exactTitle || oilLevel) && field.label === '油位读数条件' ||
      (exactTitle || clutchRanges) && field.label === '离合器自由行程分歧');
    const point = publicationValue || (exactTitle && values.find(field => field.label === '手册要点'));
    if (point && coordination.route === 'local' && !assessSuggestedAction(point.text).restricted) {
      reply.supportLevel = 'reference_only';
      reply.understanding = '这本手册记载：' + plain(point.text);
      reply.sourceNote = citation();
      return reply;
    }
  }
  // A pure table-value question may cite a separately reviewed, read-only field.
  // Keep the allowed nouns specific to the field. Extra fault or action text fails the whole match.
  const engineId = question.match(/\b[A-Z]{1,5}\d[A-Z\d-]*\/\d+\b/i)?.[0].toUpperCase();
  const namedEngineMatches = !engineId || first?.scopeBoundary?.toUpperCase().includes(engineId);
  const parameterSubject = (engineId ? specQuestion.replace(engineId, '') : specQuestion)
    .replace(/请问|手册|说明书|规定|分别|应该|应当|各自|各|需要|要|多少|多久|多长时间|的|与|和|是|为/g, '');
  const staticLabel = namedEngineMatches ? axleReferenceLabel(specQuestion) ||
    (/多少|多久|多长时间|几个|哪几|几号|什么规格|件号/.test(question)
      ? staticQuestions.find(item => item.subject.test(parameterSubject) && item.vocabulary.test(parameterSubject))?.label
      : undefined) : undefined;
  const specification = manualFields.find(field =>
    tyreQuestion && field.label === '轮胎规格' || batteryQuestion && field.label === '蓄电池规格' ||
    oilReadQuestion && field.label === '油位读数条件' || lightCircuitQuestion && field.label === '灯光回路编号' || field.label === staticLabel);
  if (namedEngineMatches && (reviewedPoint.length || specification) && coordination.route === 'local' && (staticLabel || lightCircuitQuestion || /怎么|怎样|如何|手册|说明书|页码|多长时间|多久|多少|何时/.test(question)) &&
      !/故障|失灵|失效|报警|异常|过热|不亮|无效|不起动|无法|不工作|损坏|冒烟|漏电/.test(question)) {
    const point = ((oilReadQuestion || lightCircuitQuestion || staticLabel) && specification) || reviewedPoint.find(field => field.label === '手册要点') || specification;
    const title = first.heading.split('｜').at(-1) ?? '';
    const subjectTerms = question.replace(/多少(?:个|工作)?(?:小时|分钟|次|天)?|几个|多久|多长时间|什么时候|工作小时|如何检查|怎么检查|换一次/g, ' ');
    const namedTopic = [...subjectTerms.matchAll(/(?=([\p{Script=Han}]{3}))/gu)].some(match => title.includes(match[1]));
    if (point && namedTopic && !assessSuggestedAction(point.text).restricted) {
      reply.understanding = plain(point.text);
      reply.sourceNote = citation();
      return reply;
    }
  }
  const terms = chunks.filter(chunk => chunk.learningKind === 'terminology');
  if (terms.length && !scope.brand && !scope.model && coordination.route !== 'safe' &&
    !/故障|异常|不转|不起|不着|困难|过高|过热|无力|泄漏|漏油|异响|冒烟|怎么办|排查|检查|维修|拆卸|调压/.test(query)) {
    reply.understanding = '以下是FAO AGROVOC的中英文术语和词表关系。';
    reply.supportLevel = 'reference_only';
    reply.background = terms.slice(0, 2).map(chunk => ({
      text: `${chunk.heading.split('｜')[1]}：${chunk.text.replace(/\n+/g, ' ').trim()}`,
      evidenceIds: [chunk.entryId!],
    }));
    reply.sourceNote = '来源：FAO AGROVOC，2026-10-29取得。上位和关联词只表示词表关系，不表示部件组成、故障原因或具体机型适配；本次仅作术语参考。';
    return reply;
  }
  const symptom = manualFields.find(field => field.label === '故障现象')?.text || first?.heading.split('｜').at(-1);
  // A reviewed symptom may be expressed in the operator's own words.
  // Keep normal risk, model, evidence and multi-symptom checks. Display only
  // an observation question and the candidate causes, never a repair script.
  const namedSymptoms = exact.filter(row => {
    const topic = MANUAL_TOPIC.exec(row.text)?.[1];
    return row.entryType === '维护/故障知识' && topic && row.text.includes('原表可能原因') &&
      !topic.includes('＋') && reportedFaultTopic(question, topic);
  });
  const singleSymptom = namedSymptoms.length === 1 && first === namedSymptoms[0] &&
    first.requiredManualNumber && first.version && first.pages?.pdf && first.applicability === 'matched' &&
    manualNumbersIn(question).includes(first.requiredManualNumber);
  const tableLookup = Boolean(symptom && first.entryType === '维护/故障知识' && first.requiresExactModel && first.retrieval?.recall !== 'vector' &&
    manualFields.some(field => field.label === '原表可能原因') &&
    coordination.candidates?.some(c => c.entryId === first.entryId && !c.excluded &&
      c.modelMatch === 'exact' && c.relevance.level === 'high') &&
    (singleSymptom || /手册|原表|有关|关系|原因|区别|区分|一样吗|相同吗|可能是什么问题/.test(question)) &&
    !/怎么修|如何修|调压|短接|跨接|拆|怎么换|如何换|继续开|继续作业|继续运行|另外|同时还|还伴随|还出现/.test(question) &&
    !assessSuggestedAction(question).restricted &&
    (singleSymptom || faultSymptomPhrases(specQuestion).some(phrase => normalizeFaultSymptom(symptom).includes(phrase))));
  const reported = progress.split(/[。；;\n]/).filter(text => /已(?:经)?检查|检查.*(?:正常|异常|完成)/.test(text) && !assessSuggestedAction(text).restricted).slice(-2).map(plain).join('；').slice(0, 180);
  const observationNote = reported ? '已记录你的现场观察“' + reported + '”，仍需核实。' : '';
  if (coordination.route !== 'safe' && !tableLookup) {
    const background = general.flatMap(chunk => chunk.text.split(/[。\n]/).map(plain)
      .filter(text => text.length >= 12 && text.length <= 260 && !/^[#*]|参数|标准值|\d|调至|更换|拆卸|开启|短接|故障码/.test(text) && !assessSuggestedAction(text).restricted)
      .slice(0, 1).map(text => ({ text, evidenceIds: [chunk.entryId!] }))).slice(0, 2);
    if (background.length) reply.background = background;
  }
  const shade = exhaustColour(current);
  if (shade && coordination.route === 'local' && scope.model && !scope.faultCodes?.length && !scope.engineModel &&
      chunks.every(row => row.entryType === '通识学习') && !manualNumbersIn(current).length && exhaustTableQuestion(current)) {
    const background = reply.background?.filter(row => mentionsExhaustColour(shade, row.text));
    return { topic: '核对排烟现象', supportLevel: background?.length ? 'general' : 'none',
      understanding: identity + '这次没查到能直接解释“' + shade + '”的手册条目。不同烟色对应的故障表不能互相套用。',
      background: background?.map(item => ({ ...item, text: '从通用原理看，' + item.text + '。这不能确定本机故障。' })),
      questions: [{ text: '随车手册封面上的编号和版次是什么？也可以提供排烟故障表的照片。' }],
      suggestions: [], causes: [], sourceNote: '' };
  }
  const principlesOnly = !scope.brand && !scope.model && general.length > 0 &&
    !/故障|异常|不转|不起|不着|困难|过高|过热|没劲|无力|泄漏|漏油|异响|冒烟|怎么办|排查|检查|维修|拆卸|调压/.test(query);
  if (principlesOnly && coordination.route !== 'safe') {
    reply.understanding = reply.background?.length
      ? '通用原理（非本机结论）'
      : '现有通识资料没有足够信息解释这个问题。请补充具体部件或工作场景。';
    return reply;
  }
  const brakeTable = printedBrakeCauses(input, exact);
  if (coordination.route === 'safe') {
    const system = brakeTable || brakeWord.test(query) ? '制动异常会影响安全停车' : /转向|方向盘/.test(query) ? '转向异常会影响车辆控制'
      : /水温|冷却|水箱|过热/.test(query) ? '高温或冷却异常需要先排除烫伤与继续运行的风险'
      : /PTO|动力输出|传动轴/i.test(query) ? '动力输出或传动部件异常有卷入和意外运动风险'
      : /提升|升降|悬挂|提不起来|抬不动|举不动|能[升抬举]|自己往下掉|自行下沉|(?:农具|犁|挂上|带上|带载|空车).{0,9}(?:抬不|举不|升不|提不|抬得起来|举得起来)|空(?:载|车|着)(?:能|可以)(?:抬|升|举|提)/.test(query)
        ? '农具可能突然下落，请远离悬起的农具和夹挤区'
      : /起动机|启动机|马达|打火/.test(query) ? '防止车辆意外起动，切勿短接端子或安全开关'
      : /短接|跨接|搭线|跳接/.test(current) ? '切勿短接端子或绕过保护，以免车辆意外起动或电路起火'
      : /热车/.test(query) ? '发动机和排气部件可能高温，注意防烫伤'
      : '当前情况还涉及未排除的操作风险';
    reply.understanding = `${system}。${SAFE_STOP}`;
    const readOnlyReference = publicationValue || editionSchedule || reviewedReference || specification;
    if (readOnlyReference && !assessSuggestedAction(readOnlyReference.text).restricted) {
      reply.understanding = figureCondition + plain(readOnlyReference.text) + '\n' + reply.understanding;
      if (publicationValue || editionSchedule || decal || bookOnly || first.trialSample) reply.supportLevel = 'reference_only';
      reply.sourceNote = editionSchedule ? scheduleCitation() : citation();
    }
    if (brakeTable && !readOnlyReference) {
      reply.understanding += '\n\n手册中“制动力不足”的可能原因，需由维修人员现场核实。\n适用条件为' + brakeTable.applies;
      reply.supportLevel = 'reference_only';
      reply.background = brakeTable.background;
      reply.sourceNote = brakeTable.note;
    } else if (!readOnlyReference && tableLookup) {
      const description = faultTableDescription(first);
      if (description) {
        reply.understanding += `\n\n手册对这一现象列出的可能原因：${description}`;
        reply.sourceNote = citation();
      }
    }
    reply.suggestions.push({ text: SAFE_SERVICE, kind: 'professional', evidenceIds: [], priority: 1 });
  } else {
    // Verified service table answers returned above. A fault row or
    // unrelated general principle cannot establish a service interval.
    if (coordination.route === 'local' && input.intervalPrompt && !tableLookup) return input.intervalPrompt;
    // An explicit fault-table lookup is about the matched symptom. Other
    // candidates can concern a different system on the very same tractor.
    if (tableLookup) reply.sourceNote = citation();
    for (const chunk of tableLookup ? [first] : exact) {
      for (const field of fields(chunk.text)) {
        if (/^(?:可能原因(?:选摘)?|原表可能原因|故障原因|故障表.*原因)$/.test(field.label)) {
          for (const text of clauses(field.text)) {
            if (assessSuggestedAction(text).restricted || contradictedByReport(text, progress) ||
                /未把该主题列为独立故障|本页(?:仅|只)?给出操作条件|^须分别核实|^须由(?:合格|专业)人员|^不能据此/.test(text)) continue;
            const prior = reply.causes.find(cause => sameClause(cause.text, text));
            if (prior) {
              if (!prior.evidenceIds.includes(chunk.entryId!)) prior.evidenceIds.push(chunk.entryId!);
              continue;
            }
            reply.causes.push({ text, evidenceIds: [chunk.entryId!], basis: 'source_candidate' });
          }
        }
        if (/^(?:诊断步骤|检查方法|检查步骤|排查步骤|原文核对方向|初步核对|安全要求|安全提醒|安全禁令)$/.test(field.label)) {
          for (const text of clauses(field.text)) {
            // Only observation/recording and explicit prohibitions enter public local suggestions.
            if (!/观察|查看|记录|报警|不要|禁止|不得|切勿/.test(text) || /测量|检测|拆|调压|更换|试车|启动/.test(text) && !/不要|禁止|不得|切勿/.test(text) ||
              assessSuggestedAction(text).restricted || alreadyReported(text, progress)) continue;
            reply.suggestions.push({ text, kind: /不要|禁止|不得|切勿/.test(text) ? 'professional' : 'observe', evidenceIds: [chunk.entryId!], priority: 2 });
          }
        }
      }
    }
    if (reply.causes.length) {
      const detail = coordination.route === 'local' && reply.supportLevel === 'manual' ? input.focusedObservation : undefined;
      reply.understanding = detail
        ? [identity + '你说的是' + detail.label + '。' + (detail.caution ?? ''),
          detail.condition ? '手册列的是“' + detail.condition + '”。先核对这两个条件，再判断下列原因是否适用。'
            : '手册列了以下可能原因，不能直接决定换件。'].join('\n')
        : identity + systemName + '的可能原因需要结合检查结果区分，不能直接决定换件。';
    }
    reply.understanding += observationNote;
    if (!reply.suggestions.length) reply.suggestions.push({
      text: '先记录报警原文、异常发生工况和已经完成的检查结果；只描述已有观察，不必为补充信息再次试车或拆检。',
      kind: 'record', evidenceIds: [], priority: 1,
    });
    // Component/series references can preserve genuine safety prohibitions without acquiring diagnostic authority.
    for (const chunk of reference.filter(chunk => !exact.includes(chunk))) {
      if (referenceVerification(chunk.status) !== 'verified') continue;
      for (const field of fields(chunk.text)) {
        if (!/安全|限制|禁令|维护注意|操作注意/.test(field.label) && !(chunk.entryType === '安全操作' && field.label === '事实概述')) continue;
        for (const text of clauses(field.text)) if (/不要|禁止|不得|切勿|严禁/.test(text) && !assessSuggestedAction(text).restricted) {
          // A nearby component hit does not make a fuse or wiring
          // prohibition relevant to a mechanical complaint. Keep exact
          // evidence and every generic stop instruction unchanged.
          if (/熔断器|保险丝|熔丝|导线代替|增大额定电流/.test(text) &&
              !/保险|熔断|熔丝|电|灯|短路|导线|线束|仪表|线路|马达|[启起]动|打不着|接线|开关|照明|喇叭|钥匙|不亮|断路|fuse/i.test([query, input.reportedQuestion, input.currentQuery, progress].join(' ')) &&
              !(chunk.entryId && [query, input.reportedQuestion, input.currentQuery].join(' ').toUpperCase().includes(chunk.entryId.toUpperCase()))) continue;
          reply.suggestions.push({ text, kind: 'professional', evidenceIds: [chunk.entryId!], priority: 0 });
        }
      }
    }
  }
  if (/水温|冷却|过热|水箱/.test(query)) reply.suggestions.push({
    text: '不要在热机或带压时打开冷却系统盖，也不要接近高温蒸汽；先按本机规程安全停机并交由合格人员处理。',
    kind: 'professional', evidenceIds: [], priority: 0,
  });
  if (/水温|冷却|过热|水箱/.test(query) && coordination.route !== 'safe') reply.suggestions.push({
    text: '安全停机并完全冷却后，只从外部观察散热器表面有无草屑遮挡、地面有无液体痕迹；不触碰风扇、不打开盖、不拆洗或加液。',
    kind: 'observe', evidenceIds: [], priority: 1,
  });
  const distinct: DiagnosticReply['suggestions'] = [];
  for (const suggestion of reply.suggestions.sort((a, b) => a.priority - b.priority)) {
    const prior = distinct.find(item => item.kind === suggestion.kind && sameClause(item.text, suggestion.text));
    if (prior) prior.evidenceIds = [...new Set([...prior.evidenceIds, ...suggestion.evidenceIds])];
    else distinct.push(suggestion);
  }
  reply.suggestions = distinct;
  if (brakeTable && reply.background === brakeTable.background && !input.priorReports?.length &&
      (!progress || progress.trim() === input.reportedQuestion?.trim())) return reply;
  const bookReference = !exact.length && (coordination.route === 'local' || coordination.route === 'safe') &&
    editionLimitedFaultReference(chunks[0], input);
  if (bookReference) {
    const source = chunks[0];
    reply.supportLevel = 'reference_only';
    reply.background = undefined;
    reply.understanding += `\n\n手册故障表供核对（${source.emissionStage ?? source.brand}）：${bookReference}`;
    reply.sourceNote = `${source.sourceTitle}，${source.locator}（${source.entryId}）。${hasUnconfirmedPublicationDetails(source) ? [...new Set(source.scopeBoundary?.split('\n'))].join(' ') : '该册列有此型号，实际车辆的版次与序列号覆盖仍须核实。'}`;
    reply.questions.push({ text: '能否用随车说明书的版次或整机铭牌核对这些列项的适用范围？' });
  }
  const namedRow = coordination.route === 'local' && tableLookup && singleSymptom &&
    reply.causes.some(cause => cause.evidenceIds.includes(first.entryId!));
  const firstReport = !progress || progress.trim() === input.reportedQuestion?.trim();
  const prompt = namedRow && firstReport && !/(?:已经|确认|检查过|查过|试过|点火时|只在|转得慢|是在|已知|已检查|负荷时|油量表)/.test(progress) &&
    manualFields.find(field => field.label === '追问线索')?.text;
  const focusedQuestion = coordination.route === 'local' && reply.supportLevel === 'manual' &&
    reply.causes.length && firstReport && input.focusedObservation?.question;
  const observation = focusedQuestion || (prompt && prompt.length <= 90 && prompt.includes('？') && !assessSuggestedAction(prompt).restricted
    ? { text: plain(prompt) + '只需回忆已有情况，无需试车。' } : observedQuestion(query, progress));
  if (namedRow) {
    reply.sourceNote = [machine, first.version, first.locator, first.entryId].join(' · ');
    reply.understanding = identity + '按“' + plain(symptom!) + '”核对。' + observationNote;
  }
  if (!scope.model && !/型号.{0,5}(?:不知|未知|不知道|不清楚)|暂时不知道型号/.test(progress)) reply.questions.push({ text: '铭牌上的完整型号是什么？暂时不知道也可以，先描述已有现象。' });
  if (!alreadyReported(observation.text, progress)) reply.questions.push(observation);
  if (!reply.questions.length) reply.questions.push({ text: '已有检查结果中，哪一项与出现异常前不同？请只补充新情况。' });
  reply.questions = reply.questions.slice(0, 2);
  return reply;
}

/** Natural main answer; routing, provider failures and raw retrieval data belong in details. */
export function renderDiagnosticReply(reply: DiagnosticReply): string {
  const opening = safetyOpening(reply);
  const sections = opening ? [opening.warning + '\n' + opening.advice, opening.finding] : [reply.understanding];
  const cite = (ids: string[]) => {
    const extra = ids.filter(id => !reply.sourceNote.split(/[^0-9A-Z-]+/).includes(id));
    return extra.length ? '（' + extra.join('、') + '）' : '';
  };
  if (reply.background?.length) {
    const lead = !reply.causes.length && (!reply.suggestions.length || !!opening) && !reply.aiSupplement;
    // A verified fault-table excerpt carries the shared publication and
    // page in its source note. IDs remain on every structured row and in
    // the explicit evidence style. Other tables retain their own citations.
    const family = /^TF1000-[A-Z0-9]+-/.exec(reply.background[0].evidenceIds[0] ?? '')?.[0];
    const citedTable = family && reply.answerStyle !== 'evidence' && reply.supportLevel === 'reference_only' &&
      reply.understanding.includes('\n适用条件为') && /\S.+? · PDF\s*(?:物理)?第?\s*\d+/.test(reply.sourceNote) &&
      reply.sourceNote.split('PDF').length === 2 && reply.background.every(row => row.evidenceIds.length &&
        row.evidenceIds.every(id => id.startsWith(family) && /^\d{3}$/.test(id.slice(family.length))));
    const label = lead ? '' : reply.supportLevel === 'reference_only' ? '资料参考\n' : '通用原理参考（非本机结论）\n';
    sections.push(label + reply.background.map(item => '- ' + item.text + (citedTable ? '' : cite(item.evidenceIds))).join('\n'));
  }
  if (reply.causes.length) sections.push('可能原因（待验证）\n' +
    reply.causes.map(cause => '- ' + cause.text + cite(cause.evidenceIds)).join('\n'));
  if (reply.aiSupplement) sections.push('AI补充分析（推断，需核对）\n' + reply.aiSupplement);
  const precaution = singlePrecaution(reply);
  if (precaution) sections.push(precaution);
  else if (!opening && reply.suggestions.length) sections.push('建议按以下顺序处理\n' + reply.suggestions.map((suggestion, i) =>
    (i + 1) + '. ' + suggestion.text + cite(suggestion.evidenceIds)).join('\n'));
  if (reply.questions.length === 1 && (precaution ||
      reply.supportLevel === 'none' && /^[A-Z][^\u3400-\u9fff]+\?$/.test(reply.questions[0].text))) sections.push(reply.questions[0].text);
  else if (reply.questions.length) sections.push('需要确认\n' + reply.questions.map((question, i) =>
    (i + 1) + '. ' + question.text).join('\n'));
  sections.push(reply.sourceNote);
  return sections.filter(Boolean).join('\n\n');
}
