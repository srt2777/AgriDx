import { inconsistentManualTorque } from '../../shared/evidence-review';
import { rankPassages } from './passage-rank';
import { handoffReferenceType } from '../../shared/manual-reference';
import { hasIndexedReference, referenceVerification } from './evidence';
import { archiveModelKey, archiveModelKeys, canonicalBrand, queryWithoutIdentity, resolveScope, type RetrievalContext } from './scope';
import type { KnowledgeChunk } from './types';

/** All search keys come from the checked cards. No answers are copied into the directory. */
export type PublicationRequest = {
  kind: 'kit' | 'label' | 'passage' | 'id';
  id?: string;
  printedHeading?: string;
  keys: string[];
  subject?: string;
  issue?: string;
  marker?: string;
  page?: string;
  pdf?: boolean;
  question: string;
  identity: string;
};

const code = /(?<![A-Z0-9_-])(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{4,26}(?![A-Z0-9_-])/g;
const issue = /(?<![A-Z0-9-])(?:[A-Z]\d{1,2}|[0-3]\d(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:\d\d){1,2})(?![A-Z0-9-])/g;
const danger = /故障|报警|报码|损坏|熄火|高温|过热|异响|冒烟|着火|起火|漏|喷油|受伤|伤人|失控|失灵|失效|不灵|不停|刹不|停不|断裂|爆|危险|救命|紧急|怎么办|咋办|怎么修|怎么拆|怎么换|能否|能不能|能装|可以装|适装|合用|通用吗|代用|兼容|替换|短接|绕过|屏蔽|解除|改装|试车|维修|带压|卸压|扭矩|接线|不亮|不转|不走|不工作|不正常|没劲|坏了|无法|原因|失常|忽然|突然|报错|打滑|缺油|油压低|不熄|不灭|指示灯一直|故障灯|一直亮|亮红|故障现象|修理|更换|拆下|排查|不能|能用|可不可以|能上|能开|可用吗|适用吗|替代|冒汽|抖动|忽高忽低|事故|压伤|报警|缺了|打不着|起不来|不起|抱死|反常|失去|发烫|发热|不对劲|咋整|怎么办|DTC|\b(?:EMERGENCY|FIRE|FAULT|SMOKE|INJURY|LEAK|BYPASS|REPLACE|REPAIR|INSTALL)\b/;
const kitIntent = /套件|件号|物料|清单|共表|表列|每套|数量|几个|几件|多少(?:个|件|只|颗)|\b(?:KIT|QTY|QUANTITY|PARTS? LIST)\b/;
const markerPattern = /(?:标号|标记|标注|代号|字母|序号|编号|CALLOUT|LABEL)\s*(?:是|为|[:#])?\s*[(【]?\s*([A-Z]{1,3}\d{0,2}|\d{1,3})(?![A-Z0-9])/;
const pagePattern = /(?<![A-Z0-9])(PDF(?:物理)?|物理|印刷)?\s*第?\s*([A-Z]{1,4}\s*-?\s*\d+|\d+[A-Z]?(?:\s*[.-]\s*\d+){0,2})\s*页/;
const pageKey = (value?: string) => value?.toUpperCase().replace(/\s+/g, '').replace(/[‐‑–—]/g, '-');
const idPattern = /^(?:查阅|查询|查看|检索|找一下|读一下|READ|LOOK UP)?\s*(?:手册条目|知识条目|知识条|条目)?\s*(KB-(?:JD-(?:SI50|EF50|OG50)|OG50|TT50)-[A-Z0-9-]{4,132})[?.!。]*$/;
const normalize = (value: string) => value.normalize('NFKC').toUpperCase().replace(/[‐‑–—]/g, '-').trim();
export const publicationKey = (term: string) => '手册原条｜' + term;

export function publicationRequest(text: string, selected: RetrievalContext = {}): PublicationRequest | undefined {
  if (!text || text.length > 360 || selected.faultCodes?.length || selected.engineModel) return;
  // An index title can be pasted verbatim. It is a source lookup only
  // when the whole string matches the published heading, including its ID.
  const printed = /^(KB-(?:JD-(?:SI50|EF50|OG50)|OG50|TT50)-[A-Z0-9-]{4,132})｜[^\r\n]+$/.exec(text);
  if (printed) return { kind: 'id', id: printed[1], keys: [], question: text, identity: '', printedHeading: text };
  const question = normalize(text);
  const id = idPattern.exec(question)?.[1];
  if (id) return { kind: 'id', id, keys: [], question, identity: '' };
  if (danger.test(question) || /KB-|\b(?:SPN|FMI|ECU)\b|https?:\/\//i.test(question)) return;
  const marker = markerPattern.exec(question) ??
    /(?:图中|图上|图里|图上的|图里的)\s*[(]?\s*([A-Z]{1,3}\d{0,2}|\d{1,3})\s*[)]?\s*(?:是|表示|代表|指)/.exec(question);
  if (marker && /标号|标记|标注|序号|字母/.test(question.slice(marker.index + marker[0].length))) return;
  const page = pagePattern.exec(question);
  const topic = /原文|原句|引文|手册(?:里|上|说|写|中|是怎么|怎么说)|说明书(?:里|上|说|写|中|是怎么|怎么说)|哪些灯|哪几(?:盏|个灯)|灯.*(?:亮|闪)/.test(question);
  const kind = marker ? 'label' : kitIntent.test(question) ? 'kit' : topic ? 'passage' : undefined;
  if (!kind) return;
  // Machine serials, axle options and tyre readings belong to the
  // dedicated chart/edition readers, even when a question also says
  // “part number” or “in the manual”. A serial is never a kit number.
  if (/(?:整机|发动机|拖拉机|车架)(?:序列号|编号|号)|(?:车架号|出厂号)|载荷指数|实测轴荷|轮辋|轮距|轮胎压力|胎压/.test(question)) return;
  if (kind === 'passage' && /单位|垂直载荷|液压油型号|规格|参数|扭矩|(?:多少|几)(?:公斤|千克|升|毫米|小时)/.test(question) &&
      !/原文|原句|引文/.test(question)) return;
  let identity = (marker ? question.replace(marker[0], ' ') : question).replace(pagePattern, ' ');
  const revisions = [...new Set(identity.match(issue) ?? [])];
  if (revisions.length > 1) return;
  identity = identity.replace(issue, ' ');
  const selectedKey = selected.model && archiveModelKey(selected.model);
  const tokens = [...new Set(identity.match(code) ?? [])].filter(term => !selectedKey || archiveModelKey(term) !== selectedKey);
  if (tokens.length > 8 || (!tokens.length && kind !== 'passage')) return;
  // Do not intercept ordinary tyre, controller or configuration questions.
  if (kind === 'passage' && tokens.length && !tokens.some(t => /^OM[A-Z]+\d+[A-Z]?$/.test(t))) return;
  if (kind === 'passage' && !tokens.length && !selectedKey && !/\d/.test(question)) return;
  if (kind === 'kit' && !/件号|套件|清单|物料|共表|KIT|QTY/.test(question) &&
      (tokens.length < 2 || !tokens.some(t => /^(?:BL|RE|AL|AT|LVB|BXX|BRE|BVV)/.test(t)))) return;
  if (kind === 'label' && !/图|图注|部件|FIGURE|CALLOUT|LABEL/.test(question)) return;
  if (kind === 'label' && /(?:\b[ABC]\b|\d+)\s*(?:、|和|跟|或|\/|以及)\s*(?:[A-Z]\b|\d+)/.test(question)) return;
  // Keep a typed model in the scope check. Publication, drawing and part numbers
  // are not machine identities and must not trip the ordinary model parser.
  identity = identity.replace(code, term => tokens.includes(term) ? ' ' : term);
  let subject: string | undefined;
  if (kind === 'passage') {
    if (!tokens.length) {
      const scope = resolveScope(identity, selected);
      if (scope.ambiguous || scope.identityConflict || scope.models.length !== 1) return;
      tokens.push('@' + scope.models[0]);
    }
    subject = queryWithoutIdentity(identity);
    // Short numeric identities such as 821 are ambiguous without a brand
    // in ordinary prose. A selected model repeated immediately before a
    // publication noun is a scope, not a number printed in the passage.
    if (selectedKey && /^\d{3,4}$/.test(selectedKey)) {
      subject = subject.replace(/^\s*(\d{3,4})(?=\s*(?:型\s*)?(?:的\s*)?(?:随车)?(?:使用)?(?:操作)?(?:说明书|手册))/,
        (all, model) => model === selectedKey ? '' : all);
    }
  }
  return { kind, question, keys: tokens.map(publicationKey), identity, subject,
    issue: revisions[0], marker: marker?.[1], page: page?.[2], pdf: /PDF|物理/.test(page?.[1] ?? '') };
}

export function handoffKind(id?: string) {
  if (!id || !id.startsWith('KB-')) return;
  if (id.startsWith('KB-TT50-')) return 'kit';
  if (id.startsWith('KB-JD-SI50-FIG-') || id.startsWith('KB-JD-EF50-')) return 'caption-or-text';
  if (id.startsWith('KB-OG50-') || id.startsWith('KB-JD-OG50-') || id.startsWith('KB-JD-SI50-')) return 'passage';
}

const marked = /(?:标号|标记)\s*([A-Z]{1,3}\d{0,2}|\d{1,3})\s*(?:·|对应|指)/;
export function publicationTerms(row: KnowledgeChunk): string[] {
  const kind = handoffKind(row.entryId);
  if (!kind) return [];
  if (kind === 'kit') return row.entryId!.slice(8).split('-');
  const book = row.requiredManualNumber ?? row.version?.match(/^[A-Z0-9]{4,26}(?=[ ·，])/)?.[0];
  const terms = book ? [book] : [];
  if (kind === 'caption-or-text' && row.entryType === '机型资料') {
    const figure = /图组?\s+([A-Z0-9]{4,}(?:、[A-Z0-9]{4,})*)\s+(?:的)?标[号记]/.exec(row.heading) ??
      /图组?\s+([A-Z0-9]{4,}(?:、[A-Z0-9]{4,})*)\s*的标[号记]/.exec(row.text);
    if (figure) terms.push(...figure[1].split('、'));
  }
  if (row.entryType !== '机型资料') {
    for (const model of archiveModelKeys(row)) if (model) terms.push('@' + model);
  }
  return terms;
}

/** An intersected list of *parts* is a prefilter. Intersect the actual records again after unpacking. */
export function publicationPositions(request: PublicationRequest, lookup: (key: string) => readonly number[]): number[] {
  const lists = request.keys.map(lookup).sort((a, b) => a.length - b.length);
  if (!lists[0]?.length) return [];
  let positions = [...lists[0]];
  for (const rest of lists.slice(1)) {
    const indexed = new Set(rest);
    positions = positions.filter(n => indexed.has(n));
  }
  return positions;
}

export function verifiedPoint(row: KnowledgeChunk) {
  const proof = /^- 依据：(SRC-[A-Z0-9-]+)，PDF物理第(\d+)页，印刷第([A-Z0-9 \t.-]+)(?:（[^，。\r\n]+）)?页/m.exec(row.text);
  return !!proof && proof[1] === row.sourceId && proof[2] === row.pages?.pdf &&
    proof[3] === row.pages.printed && !inconsistentManualTorque(row.text) &&
    hasIndexedReference(row) && row.riskLevel !== 'high' && !!row.version && !!row.pages?.pdf && !!row.locator &&
    !!row.scopeBoundary && referenceVerification(row.status) === 'verified' &&
    handoffReferenceType(row.entryType, row.entryId, row.status, row.text);
}

export function publicationMatches(request: PublicationRequest, records: KnowledgeChunk[], selected: RetrievalContext) {
  const resolved = resolveScope(request.identity, selected);
  if (resolved.customBuild || resolved.identityConflict || resolved.ambiguous || !resolved.tractorArchive ||
      selected.engineModel || selected.faultCodes?.length || resolved.models.length > 1) return [];
  const brand = selected.brand?.trim() ? canonicalBrand(selected.brand) : resolved.brand;
  const model = selected.model?.trim() ? archiveModelKey(selected.model) : resolved.models[0];
  const list = records.filter(row => {
    if (!verifiedPoint(row) || (brand && canonicalBrand(row.brand) !== brand)) return false;
    // A list printed on a cover may describe a series, a serial range or
    // several markets. Only the reviewed, structured list confirms membership.
    if (model && (!row.models?.length || !archiveModelKeys(row).includes(model))) return false;
    if (request.id) return row.entryId === request.id &&
      (!request.printedHeading || row.heading === request.printedHeading);
    const terms = publicationTerms(row).map(publicationKey);
    if (request.keys.some(key => !terms.includes(key))) return false;
    if (request.issue && !normalize(row.version!).split(/[^A-Z0-9]+/).includes(request.issue)) return false;
    if (request.page && pageKey(request.page) !== pageKey(request.pdf ? row.pages?.pdf : row.pages?.printed)) return false;
    const kind = handoffKind(row.entryId);
    const label = kind === 'caption-or-text' && row.entryType === '机型资料';
    if (request.kind === 'kit') return kind === 'kit';
    if (request.kind === 'label') {
      if (!label || marked.exec(row.heading + '\n' + row.text)?.[1] !== request.marker) return false;
    } else if (label || kind === 'kit') return false;
    return true;
  });
  if (request.kind !== 'passage') return list;
  return rankPassages(request.subject ?? '', list);
}
