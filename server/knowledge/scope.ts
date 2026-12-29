import { cellRequest } from './table-selection';
import { isPublicationEntry } from '../../shared/manual-reference';
import { cabRimBook } from './cab-rims';
import { clusterBook } from './rim-cluster';
import { hasIndexedReference, referenceVerification } from './evidence';
import { customBuildMentioned, matchingCompactEngine } from './compact-pump';
import { indexedTableEngines, sriModelEngines } from './sri-engines';
import { MANUAL_TOPIC } from './manual-topic';
import { manualRevisionToken } from './manual-issue';
import { j5SpecificationOptions } from './j5-specifications';
import { electronicCodeManual, equipmentObservation } from './controller-details';
import { groundSpeedConfiguration } from './ground-speed';
import { configureCompactControllerCodes, displayFaultCodePattern, readCompactControllerCodes, threeFieldFaultCodePattern } from './fault-codes';
import type { KnowledgeChunk } from './retriever';
import type { EngineSerialRange, ServiceOption } from './types';
import type { ArchiveSource } from './archive';
import { indexTrialReports, matchesTrialScope, readTrialReportNumbers, readTrialScope, type TrialScope, type TrialSource } from './trial-reports';

export interface RetrievalContext {
  machineType?: string;
  brand?: string;
  model?: string;
  engineModel?: string;
  faultCodes?: string[];
}

/** Only a literal request. Preserve all normal machine and risk checks. */
export function spokenEntryId(text: string) {
  return /^(?:我想|想|请|请帮我|帮我)?(?:看看|看一下|查一下|读一下)(?:手册|说明书|资料)?(?:里|中)?(?:写的|说的|这条|这一条)?\s*[:：]?\s*((?:KB(?:2000)?|TF1000|TK)-[A-Z0-9-]{1,143}\d)[？?。!！]?$/i.exec(text.trim())?.[1].toUpperCase();
}

export function requestedEntryIds(query: string) {
  const lookupText = query.replace(/\[[^\]]*\]\([^)]+\)|https?:\/\/\S+/gi, ' ');
  const idPattern = /(?<![a-z0-9_-])(?:TK-\d{4}|(?:KB|KB2000|TF1000|NH|ZL|LV|DF|HH)-[A-Z0-9-]+)(?![a-z0-9_-])/gi;
  const rest = lookupText.replace(idPattern, '').replace(/[\s\p{P}]/gu, '');
  const lookup = spokenEntryId(lookupText) || !rest || /查阅|查找|查看|查询|摘录|解释|解读|学习/.test(lookupText);
  return new Set(lookup ? lookupText.match(idPattern)?.map(id => id.toUpperCase()) ?? [] : []);
}

const BRAND_ALIASES: Record<string, string[]> = {
  久保田: ['久保田', 'kubota'],
  麦赛福格森: ['麦赛福格森', 'massey ferguson', 'massey-ferguson'],
  纽荷兰: ['纽荷兰', 'new holland', 'newholland'],
  凯斯: ['凯斯', 'case ih'],
  道依茨法尔: ['道依茨法尔', 'deutz-fahr', 'deutz fahr'],
  Mahindra: ['mahindra'],
  中联: ['中联', 'zoomlion'],
  雷沃: ['雷沃', 'lovol', '福田雷沃', '雷沃欧豹', '雷沃阿波斯'],
  东风: ['东风', 'dongfeng', 'dong feng'],
  沭河: ['沭河', 'shuhe'],
  鸿鹄: ['鸿鹄', '国科鸿鹄', 'honghu'],
  东方红: ['东方红', 'yto'],
  NorTrac: ['nortrac', 'nor trac'],
  常发: ['常发', 'changfa'],
  沃得: ['沃得', '悍沃'],
  奔野: ['奔野', 'benye'],
  黄海金马: ['黄海金马', '金马', 'jinma'],
  时风: ['时风', 'shifeng'],
  潍泰: ['潍泰', 'weitai'],
  潍河: ['潍河', 'weihe'],
  五征: ['五征', '山拖'],
  玉柴: ['玉柴', 'yuchai'],
  约翰迪尔: ['约翰迪尔', 'john deere', 'johndeere'],
  ISEKI: ['井关', 'iseki'],
  LS: ['ls tractor', 'ls'],
  Belarus: ['belarus', 'беларус'],
  Valtra: ['valtra', 'valmet'],
  Fendt: ['芬特', 'fendt'],
  千寻位置: ['千寻位置', '千耘', 'qianxun', '千寻位置 / 千耘'],
  华测: ['华测', 'chcnav', '华测导航', 'huace'],
};

let indexedEngineNames = new Set<string>();
// Only a verbatim, verified group title can explain a second model in
// a lookup. A similar heading, a different ID or any extra words cannot.
let compactGroupLookups = new Set<string>();
let vocabularyGeneration = 0;

// Independent archive loads can change the recognized machine vocabulary
// even while the snapshot backing the retriever remains the same.
export function referenceVocabulary(id: string): number | undefined {
  return indexedReferenceIds.has(id) ? vocabularyGeneration : undefined;
}
function compactHeadings(chunks: KnowledgeChunk[]) {
  const keys: string[] = [];
  for (const row of chunks) {
    if (row.sourceId !== 'SRC-YTO-ME30-35-RU' || !hasIndexedReference(row) || !row.entryId ||
        referenceVerification(row.status) !== 'verified' || row.models?.length !== 2) continue;
    const prefix = row.entryId + '｜';
    if (!row.heading.startsWith(prefix) || !row.heading.endsWith('（' + row.models.join('、') + '）')) continue;
    const title = row.heading.slice(prefix.length);
    keys.push(title, '查阅 ' + row.entryId + '，' + title);
  }
  return keys;
}
let indexedManualReference: RegExp | undefined;
let indexedReferenceIds = new Set<string>();

// Both the server snapshot and the browser's model dictionary are available
// before the driver has supplied the publication number. Cache question
// selectors here, never body text, values, citations or diagnoses.
type InquiryTopic = { topic: string; needsDrive: boolean; number: string };
let inquiryTopics: readonly InquiryTopic[] = [];
export function kubotaInquiryTopics(): readonly InquiryTopic[] { return inquiryTopics; }
function collectInquiryTopics(chunks: KnowledgeChunk[]) {
  const topics: InquiryTopic[] = [];
  for (const row of chunks) {
    if (row.sourceId !== 'SRC-KB-M7040SU-3C34199711' || row.requiredMarket !== 'US' || !row.requiredManualNumber ||
        row.entryType === '维护/故障知识' || !hasIndexedReference(row) || referenceVerification(row.status) !== 'verified') continue;
    const topic = MANUAL_TOPIC.exec(row.text)?.[1];
    if (topic) topics.push({ topic, needsDrive: !!row.requiresExplicitDrive, number: row.requiredManualNumber });
  }
  return topics;
}
let trialReports = indexTrialReports([]);
let indexedVehicleReferenceCodes = new Set<string>();
let modelDriveTypes = new Map<string, Set<string>>();

// Manufacturer English catalog (printed p.150) and the 2015 3022ДЦ.1 manual
// identify the same BF06M1013FC-equipped model. No spelling rule applies to other models.
const MODEL_ALIASES = new Map([
  ['3022дц.1', '3022dc.1'],
  // The 6M 95 cover and MC17 overview use 95, the Deere catalog uses
  // 095. The older 6095M is a different tractor.
  ['6m095', '6m95'],
  // The Kubota workshop manual prints a Greek alpha. Accept the ASCII keyboard spelling.
  ['stα30', 'sta30'],
  ['stα35', 'sta35'],
]);
const MODEL_CHAR = '[a-z0-9α\\p{Script=Cyrillic}]';
const MODEL_TOKEN_START = `(?<!${MODEL_CHAR})`;
const MODEL_TOKEN_END = `(?!${MODEL_CHAR}|[.-]${MODEL_CHAR})`;
const BELARUS_3022_TOKEN = new RegExp(`${MODEL_TOKEN_START}3022(?:\\.[a-z0-9]+|${MODEL_CHAR}+(?:[.-]${MODEL_CHAR}+)*)${MODEL_TOKEN_END}`, 'giu');
const CYRILLIC_WORD = /^\p{Script=Cyrillic}+$/u;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** References identify documents, not the equipment being diagnosed. Keep scan offsets intact. */
// Some Deere covers separate the publication prefix and the catalog number.
// Do not consume an issue token, a machine serial number or an unrelated model.
function joinPublicationNumber(text: string): string {
  return text.replace(/\b(OM[A-Z]{1,5})[ \t]+(?=\d{5,7}[A-Z]?\b)/gi, '$1');
}

function withoutReferences(text: string, keepManualNumbers = false): string {
  let clean = text.replace(/\[[^\]\r\n]*\]\((?:https?:\/\/|\/)[^)\r\n]*\)|https?:\/\/[^\s<>，；。！？、：,;!:]+?\.(?:pdf|md)(?=\.[\u4e00-\u9fff])|https?:\/\/[^\s<>，；。！？、：,;!:]+|\b(?:SRC|KB|NH|ZL|LV|DF|HH)-[A-Z0-9-]+\b|\bTK-\d+\b|(?:\/|知识库\/|server\/)[^\s<>，；。！？、：,;:!]+?\.(?:pdf|md)\b|(?<![a-z0-9])[a-z0-9][a-z0-9_.-]*?\.(?:pdf|md)\b/gi,
    (reference) => ' '.repeat(reference.length));
  // New collection ID prefixes are index references, not machine identities.
  // Only registered complete IDs are removed; similar unknown models remain visible.
  clean = clean.replace(/(?<![a-z0-9_-])[a-z0-9]+(?:-[a-z0-9]+)+(?![a-z0-9_-])/gi,
    (reference) => indexedReferenceIds.has(reference.toUpperCase()) ? ' '.repeat(reference.length) : reference);
  // A quoted relay (K301) or a slot like F1 on a printed diagram is
  // not a second engine/model/issue. Keep the original offsets and retain
  // every independent identity declaration outside the narrow citation.
  if (/图[中里上示注]/.test(clean)) {
    clean = clean.replace(/(图[中里上示注](?:中|里|上)?的?\s*[“「"])(可变速后动力输出轴(?:540|1000)E?|(?:540|1000)E转\/分位置|播种机折叠)(?=[”」"])/gi,
      (_, lead: string, caption: string) => lead + ' '.repeat(caption.length));
    clean = clean.replace(/(图[中里上示注](?:中|里|上)?的?\s*(?:标号|标记|代号|编号|序号)?\s*)([A-Z]\d)(?=\s*(?:表示什么|指什么|代表什么|是啥|是什么|什么意思|对应什么))/gi,
      (_, lead: string, slot: string) => lead + ' '.repeat(slot.length));
    clean = clean.replace(/(图[中里上示注](?:中|里|上)?的?\s*[“「"])(K\d{2,3})(?=(?:起动机)?继电器[”」"])/gi,
      (_, lead: string, relay: string) => lead + ' '.repeat(relay.length));
  }
  // Exclude only complete metric thread sizes in fastener questions.
  // Keep the pitch and grade intact in the original lookup text.
  if (/螺栓|螺丝|紧固|螺纹|强度|普通装配/.test(clean)) {
    clean = clean.replace(/(?<![a-z0-9.-])M\s*(?:8|10|12|14|16|18|20|22|24|30)\s*[x×*]\s*(?:1\.25|1\.5|1\.75|2)(?![a-z0-9.-])/gi,
      size => ' '.repeat(size.length));
  }
  if (keepManualNumbers) return joinPublicationNumber(clean);
  // A Deere catalog number can be followed by an issue name that also names
  // a different tractor, such as K5. Keep both in the publication parser.
  clean = clean.replace(/\bOM[A-Z]+(?:[ \t]+(?=\d{5,7}[A-Z]?\b))?\d+[A-Z]?(?:\s*(?:[,，(（-]\s*)?(?:(?:ISSUE|EDITION|版次|版本)\s*[:：]?\s*)?[A-Z]\d{1,2}(?![A-Z0-9]))?(?![A-Z0-9.-])/gi,
    reference => ' '.repeat(reference.length));
  // SRI tables also use A–F for ranges and R for reverse. Only the
  // token explicitly followed by 挡 is a gear, leaving other models intact.
  if (/\bSRI\s*[:：=]?\s*\d/i.test(text) && /PowrQuad|Powr\s*Reverser|AutoQuad|CommandQuad|Direct\s*Drive|Syncro\s*Plus/i.test(text) &&
      /车速|地面速度|行驶速度|挡速|表速|跑多快|时速/.test(text)) {
    clean = clean.replace(/(?<![a-z0-9.-])[A-F]\s*(?:范围|区段|区|段|组)?\s*(?:R?[1-8]|R)(?=\s*[挡档])/gi,
      gear => ' '.repeat(gear.length));
  }
  // In a transmission speed question B1–B4 identify gears, even when a
  // short tractor model has the same name. Keep unrelated model tokens.
  if (/车速|地面速度|行驶速度/.test(text) && /PowrQuad|AutoQuad/i.test(text)) {
    clean = clean.replace(/(?<![a-z0-9-])B[1-4](?=\s*[挡档])/gi, '  ');
  }
  // A standalone issue such as L4 may also name a machine. In a direct
  // lookup of a known Deere card, only the explicitly labelled revision
  // belongs to the publication. Keep bare or conflicting model names.
  const deereLookup = /(?:版次|版本|\bISSUE|\bEDITION)/i.test(text) &&
    [...requestedEntryIds(text)].some(id => id.startsWith('KB-JD-') && indexedReferenceIds.has(id));
  if (deereLookup || /\bOM[A-Z]+\d+[A-Z]?\b/i.test(joinPublicationNumber(text))) {
    clean = clean.replace(/(?:版次|版本|\bISSUE|\bEDITION)\s*[:：]?\s*[A-Z]\d{1,2}(?![A-Z0-9]|[.-][A-Z0-9])/gi,
      reference => ' '.repeat(reference.length));
  }
  if (indexedManualReference) {
    clean = clean.replace(indexedManualReference, (reference) => ' '.repeat(reference.length));
  }
  return clean;
}

function cyrillicBrandPattern(alias: string): RegExp {
  return new RegExp(`(?<!\\p{Script=Cyrillic})${alias}(?!\\p{Script=Cyrillic})`, 'giu');
}

function brandsIn(text: string): string[] {
  const lower = withoutReferences(text).toLowerCase();
  return Object.entries(BRAND_ALIASES).filter(([, aliases]) => aliases.some((alias) => {
    // "LS" is also the load-sensing hydraulic line on unrelated tractors.
    if (alias === 'ls') return lower.trim() === 'ls' || /(?<![a-z0-9])ls\s*(?:牌|拖拉机|品牌|mt\s*\d{3})/i.test(lower);
    if (/^[a-z ]+$/.test(alias)) return new RegExp(`(^|[^a-z])${alias.replace(/ /g, '\\s*')}([^a-z]|$)`).test(lower);
    if (CYRILLIC_WORD.test(alias)) return cyrillicBrandPattern(alias).test(lower);
    // “时风” is also the everyday “时 + 风扇/风机” (when the fan/blower …):
    // a bare 时风扇/时风机 is not the Shifeng brand (KB-JD-8RG4-OMTA30801-G3-CN-419
    // 《发动机转速低时风扇传动转速急剧上升》was misread as a Shifeng question).
    if (alias === '凯斯') return /凯斯(?!纽荷兰)/.test(lower);
    if (alias === '时风') return /时风(?![扇机])/.test(lower);
    // “异常发热” describes a symptom and does not name the Changfa brand.
    if (alias === '常发') return /(?<!异)常发/.test(lower);
    return lower.includes(alias);
  })).map(([brand]) => brand);
}

// Cache only the fixed brand names in the alias table. Do not retain user
// input or publications, and discard any answers when the registry changes.
const indexedBrands = new Map<string, string>();

export function canonicalBrand(brand: string | undefined): string | undefined {
  if (!brand) return undefined;
  const prior = indexedBrands.get(brand);
  if (prior !== undefined) return prior;
  const known = brandsIn(brand);
  const result = known.length === 1 ? known[0] : brand.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(BRAND_ALIASES, brand)) indexedBrands.set(brand, result);
  return result;
}

function normalizeModel(model: string): string {
  return model.toLowerCase().replace(/欧豹|系列|平台|拖拉机/g, '').replace(/[\s\-_/()（）]/g, '');
}

function canonicalModel(model: string): string {
  return MODEL_ALIASES.get(model) ?? model;
}

export function archiveModelKey(model: string): string {
  return canonicalModel(normalizeModel(model));
}

// A few Kubota decal part numbers resemble tractor identities or even
// publication numbers (e.g. 3N300-9892-1). Only remove an explicitly labelled
// part from identity parsing. The lookup still sees the original characters.
function withoutKubotaDecalIds(text: string): string {
  return text.replace(/(?<![a-z0-9_.-])(?:TA040-(?:4958-1|4965-2|4935-1|4959-3)|3N300-9892-1)(?![a-z0-9_.-])/gi,
    (code, index: number) => {
      const before = text.slice(Math.max(0, index - 35), index);
      const after = text.slice(index + code.length, index + code.length + 25);
      if (/(?:型号|机型|车型|手册|说明书|MODEL)(?:编号)?\s*[:：=]?\s*$/i.test(before) ||
          /^\s*(?:型|机型|拖拉机|手册|说明书)/.test(after)) return code;
      const label = /(?:标贴|标签|贴纸|警示贴|警告贴|安全标牌)(?:\s*(?:零件号|编号|代号))?\s*[:：=#]?\s*$/.test(before) ||
        /^\s*(?:号|的)?\s*(?:安全|警告|警示|危险|蓄电池)?(?:标贴|标签|贴纸|警示贴|警告贴|安全标牌)/.test(after);
      return label ? ' '.repeat(code.length) : code;
    });
}

/** Published manual identifiers are distinct from tractor models and serial numbers. */
export function manualNumbersIn(text: string): string[] {
  const normalized = joinPublicationNumber(withoutKubotaDecalIds(text.normalize('NFKC'))).toUpperCase()
    .replace(/\b52121611\s*\/\s*(\d{2})\b/g, '52121611/$1')
    .replace(/\b(1856)[ \t-]+(\d{3})[ \t-]+(M\d{1,2})\b/g, '$1-$2-$3');
  return [...new Set(normalized.match(/\b(?:OM[A-Z]+\d+[A-Z]?|9Y\d{3}-\d{5}|(?:3[BCJNS]|6F|TC)\d{3}-\d{4}-\d|32821-1957-8|52121611\/\d{2}|TD\d{3}-\d{4}-\d|1856-\d{3}-M\d{1,2}|\d{4}-\d{3}-\d{3}-\d[A-Z]?-[A-Z]{2}|[A-Z][A-Z0-9]*-SM-\d+(?:[.-][A-Z0-9]+)*)\b/g) ?? [])];
}

export function publicationIdsIn(text: string): string[] {
  const numbered = manualNumbersIn(text);
  // The Dongfeng G2 distributor edition is identified by the name on its cover.
  return /\bDEVONN\b/i.test(text) ? [...numbered, 'DEVONN'] : numbered;
}

/** Only Chinese national-emission labels are aliases; Tier/Stage IV is a separate standard. */
function normalizeNationalEmissions(text: string): string {
  return text.replace(/国\s*(三|3|iii|Ⅲ|四|4|iv|Ⅳ)(?![a-z0-9])/gi, (_label, stage: string) =>
    ['三', '3', 'iii'].includes(stage.normalize('NFKC').toLowerCase()) ? '国三' : '国四',
  );
}

/** Explicit lists and parenthetical product names are aliases, never inferred submodels. */
// The archive shares frozen model arrays across table rows. Mutable
// request arrays and standalone readers are always normalized independently.
const frozenModels = new WeakMap<readonly string[], string[]>();
function declaredModels(chunk: Pick<KnowledgeChunk, 'model' | 'models'>): string[] {
  if (chunk.models?.length) {
    if (!Object.isFrozen(chunk.models)) return chunk.models.map(normalizeModel);
    let normalized = frozenModels.get(chunk.models);
    if (!normalized) {
      normalized = chunk.models.map(normalizeModel);
      frozenModels.set(chunk.models, normalized);
    }
    return normalized;
  }
  const model = chunk.model || '';
  if (model === 'QYBD-2.5SD（QY210 Pro）') return ['qybd2.5sd', 'qy210pro'];
  return model.split(/[/、,，]|-(?=lx)/i).map(normalizeModel);
}

export function archiveModelKeys(chunk: Pick<KnowledgeChunk, 'model' | 'models'>): string[] {
  return declaredModels(chunk).map(canonicalModel);
}

let indexedModels: string[] = [];
let ambiguousNumericModels = new Set<string>();
let modelPatterns: { model: string; pattern: RegExp; ascii: boolean }[] = [];
let modelFamilies: string[] = ['workmaster', 'lx', 't', 'pl', 'tg'];
let numericModelPattern: RegExp | undefined;
let shortNumericModelPattern: RegExp | undefined;

const numericEdition = 'g\\d+[a-z0-9]*(?:[.-][a-z0-9]+)*';
const parenthesizedEdition = `[ \t]*[(（][ \t]*${numericEdition}[ \t]*[)）][a-z0-9]*`;
const numericModelSuffix = `(?:${parenthesizedEdition}|[ \t]+${numericEdition}|[ \t]*-[ \t]*[a-z][a-z0-9]*(?:${parenthesizedEdition})?|[a-z][a-z0-9]*(?:${parenthesizedEdition})?)`;
const numericMeasurementUnits = [
  'r[ \\t]*[/／][ \\t]*min', 'rpm', 'mpa', 'kpa', 'pa', 'bar', 'kwh', 'kw', 'km/h', 'km',
  'mm', 'cm', 'kg', 'nm', 'n[ \\t]*[·⋅•][ \\t]*m', 'l/min', 'hz', '°[cf]?', '℃', '℉', '[%％‰]',
  '转[ \\t]*(?:[/／每][ \\t]*分(?:钟)?|[·⋅•][ \\t]*分(?:钟)?[⁻−-]?[¹1])',
  '(?:运行)?小时', '分钟', '毫秒', '千瓦(?:时)?', '公里', '千米', '毫米', '厘米', '微米',
  '千克', '公斤(?:力)?', '千帕', '兆帕', '升[ \\t]*[/／每][ \\t]*分(?:钟)?',
  '牛[ \\t]*(?:顿|[·⋅•])?[ \\t]*米', '毫安', '伏特',
].join('|');
const numericMeasurementUnit = `(?:[ \\t]*(?:${numericMeasurementUnits})|[ \\t]+[shvalw])(?![a-z0-9])`;

/** Compute the complete identity vocabulary once, independent of which body
 * parts a preview query requests. Order matters for equal-length model names. */
export function collectIndexedModels(chunks: KnowledgeChunk[]) {
  const tableEngines = indexedTableEngines();
  // Only registered manual numbers are references; dotted model suffixes remain identities.
  // Preserve first occurrence order while parsing each edition only once.
  // Preserve first-seen order without allocating several complete
  // copies of the edition list and its (frequently repeated) model names.
  const versions = new Set<string>();
  const engines = new Set<string>();
  const ids = new Set<string>();
  const models = new Set<string>();
  const codes = new Set<string>();
  const trials: { trialSample: NonNullable<KnowledgeChunk['trialSample']> }[] = [];
  for (const chunk of chunks) {
    versions.add(chunk.version ?? '');
    if (chunk.entryId) ids.add(chunk.entryId);
    if (chunk.sourceId) ids.add(chunk.sourceId);
    if (chunk.engineModel) engines.add(chunk.engineModel.toUpperCase());
    else {
      const byModel = tableEngines(chunk);
      if (byModel) for (const names of Object.values(byModel)) for (const name of names) engines.add(name);
    }
    // A publication's free-form cover can include transmissions, axle
    // options and serial ranges. Only structured machine names may expand
    // the tractor vocabulary. The original cover stays in its citation.
    if (chunk.models?.length || !isPublicationEntry(chunk.entryId)) {
      for (const model of declaredModels(chunk)) models.add(model);
    }
    if (chunk.faultCodes) for (const code of chunk.faultCodes) codes.add(code);
    if (chunk.trialSample) trials.push({ trialSample: chunk.trialSample });
  }
  const manualReferences = [...new Set([...versions].flatMap(version => [
    ...manualNumbersIn(version),
    ...(version.match(/\b(?:SM-[A-Z0-9]+(?:[.-][A-Z0-9]+)+|OM[A-Z]+\d+[A-Z]|TD\d{3}-\d{4}-\d)\b|(?<![a-z0-9\p{Script=Cyrillic}])\d+[\p{Script=Cyrillic}]+\.\d+-\d+(?:-\d+)?\s+РЭ(?!\p{Script=Cyrillic})/giu) ?? []),
  ]))];
  return {
    manualReferences,
    inquiryTopics: collectInquiryTopics(chunks),
    compactGroupLookups: compactHeadings(chunks),
    engineNames: [...engines],
    referenceIds: [...ids],
    models: [...models],
    faultCodes: [...codes],
    trials,
  };
}

/** Rebuilt on reload so source model lists drive recognition as the archive grows. */
export function configureIndexedModels(chunks: KnowledgeChunk[], sources: readonly ArchiveSource[] = []): void {
  configureModelVocabulary(collectIndexedModels(chunks), sources);
}

export type IdentitySource = TrialSource & Pick<ArchiveSource, 'model_drive_types'>;

export function configureModelVocabulary(data: ReturnType<typeof collectIndexedModels>, sources: readonly IdentitySource[]): void {
  const nextReportIndex = indexTrialReports(sources, data.trials);
  indexedEngineNames = new Set(data.engineNames);
  compactGroupLookups = new Set(data.compactGroupLookups);
  const numericBrands = new Map<string, Set<string>>();
  for (const source of sources) {
    const brand = source.brand && canonicalBrand(source.brand);
    if (!brand) continue;
    for (const name of source.models ?? []) {
      if (!/^\d{3,4}$/.test(name)) continue;
      const brands = numericBrands.get(name) ?? new Set<string>();
      brands.add(brand);
      numericBrands.set(name, brands);
    }
  }
  ambiguousNumericModels = new Set([...numericBrands].filter(([, brands]) => brands.size > 1).map(([name]) => name));
  modelDriveTypes = new Map();
  for (const source of sources) {
    for (const [model, drive] of Object.entries(source.model_drive_types ?? {})) {
      const key = canonicalBrand(source.brand) + '/' + canonicalModel(normalizeModel(model));
      if (!modelDriveTypes.has(key)) modelDriveTypes.set(key, new Set());
      modelDriveTypes.get(key)!.add(drive);
    }
  }
  indexedBrands.clear();
  vocabularyGeneration++;
  indexedReferenceIds = new Set(data.referenceIds);
  // Optional for previous version-1 manifests. Do not keep another edition's
  // questions when reloading an archive without this manual.
  inquiryTopics = Array.isArray(data.inquiryTopics) && data.inquiryTopics.every(item =>
    item && typeof item.topic === 'string' && item.topic.length > 0 && item.topic.length <= 1000 &&
    typeof item.needsDrive === 'boolean' && item.number === '3C341-9971-1') ? data.inquiryTopics : [];
  const manualReferences = [...data.manualReferences];
  const alternatives = manualReferences.sort((a, b) => b.length - a.length).map(number =>
    /^1856-\d{3}-M\d{1,2}$/.test(number) ? escapeRegex(number).replace(/-/g, '[ \\t-]+') : escapeRegex(number)
  ).join('|');
  indexedManualReference = alternatives ? new RegExp(`${MODEL_TOKEN_START}(?:${alternatives})(?![a-z0-9.\\p{Script=Cyrillic}-])`, 'giu') : undefined;
  const declared = new Set([...data.models, ...MODEL_ALIASES.keys(), ...MODEL_ALIASES.values()]);
  indexedModels = [...declared].filter((model) => /^[a-z0-9.]+$/.test(model)).sort((a, b) => b.length - a.length);
  modelPatterns = [...declared].filter((model) => /^[0-9a-z.α\p{Script=Cyrillic}]+$/u.test(model)).map((model) => {
    const token = [...model].map(escapeRegex).join('[\\s\\-_/()（）]*');
    return { model, ascii: /^[a-z0-9.]+$/.test(model), pattern: new RegExp(`${MODEL_TOKEN_START}${token}${MODEL_TOKEN_END}`, 'giu') };
  });
  const numericBases = [...new Set(indexedModels.flatMap((model) => /^(\d{4})(?:g\d+)?$/.exec(model)?.[1] ?? []))];
  // Product names such as 1604(G4) must retain the suffix even when that edition is absent from the archive.
  numericModelPattern = numericBases.length
    ? new RegExp(`${MODEL_TOKEN_START}(?:${numericBases.join('|')})(?!${numericMeasurementUnit})(?:${numericModelSuffix}(?:[.-][a-z0-9]+)*)?${MODEL_TOKEN_END}`, 'giu')
    : undefined;
  // Three-digit names need an explicit suffix, brand, or type label to avoid bare measurement values.
  const shortBases = [...new Set(indexedModels.flatMap((model) => /^(\d{3})(?:g\d+)?$/.exec(model)?.[1] ?? []))];
  const shortBase = `(?:${shortBases.join('|')})(?!${numericMeasurementUnit})`;
  const shortIdentity = '(?:奔野|(?<![a-z])benye|潍河|(?<![a-z])weihe|约翰迪尔|(?<![a-z])john[ \t]*deere|(?:型号|机型)[ \t]*[:：=]?[ \t]*(?:为|是)?)[ \t:：-]*';
  const shortSuffix = `(?:${numericModelSuffix}|[ \t]*-[ \t]*\\d+(?:${parenthesizedEdition})?)`;
  const shortWithSuffix = `${shortBase}${shortSuffix}(?:[.-][a-z0-9]+)*`;
  shortNumericModelPattern = shortBases.length
    ? new RegExp(`(?:${MODEL_TOKEN_START}${shortWithSuffix}|(?<=${shortIdentity})(?:${shortWithSuffix}|${shortBase}))${MODEL_TOKEN_END}`, 'giu')
    : undefined;
  // MF alone names the manufacturer, even where an imported index lists it as a model.
  modelPatterns = modelPatterns.filter(({ model }) => model !== 'mf' && !/^(?:\d{3}(?:g\d+)?|\d{4})$/.test(model));
  const modelNames = new Set(indexedModels);
  const faultCodes = data.faultCodes;
  configureCompactControllerCodes(faultCodes, modelNames);
  indexedVehicleReferenceCodes = new Set(faultCodes
    .map(code => code.toLowerCase()).filter(code => /^(?:p[a-f0-9]{4}|u[0-3][a-f0-9]{3})$/.test(code) && !modelNames.has(code)));
  modelFamilies = [...new Set([
    'workmaster', 'lx', 't', 'pl', 'tg',
    ...indexedModels.filter(model => !/^\d{3}g\d+$/.test(model)).flatMap((model) => {
      const prefix = model.match(/^(?:\d+[a-z]+|[a-z]+)(?=\d)/)?.[0];
      return prefix ? [prefix] : /^[a-z]{1,5}$/.test(model) ? [model] : [];
    }),
  ])].sort((a, b) => b.length - a.length);
  familyPattern = undefined;
  trialReports = nextReportIndex;
}

interface ModelMention {
  start: number;
  end: number;
  model: string;
}

function withoutHydraulicTestPortLabels(text: string): string {
  const portLabel = /((?:测压[口点]|压力?测试?[口点]|(?:液压|压力)检测[口点]|\bpressure\s+(?:test\s+)?(?:port|point|tap)\b)\s*[:：#]?\s*)([A-Z]{1,2}\d{1,2})(?![a-z0-9_.-])/gi;
  return text.replace(portLabel, (_match, prefix: string, label: string) => prefix + ' '.repeat(label.length))
    .replace(/((?:液压输出(?:口)?|第[一二三四\d]+路输出口)\s*)([AB]\d{1,2}(?:[、，,/（(]\s*[AB]\d{1,2})*)(?![a-z0-9_.-])/gi,
      (_match, prefix: string, labels: string) => prefix + ' '.repeat(labels.length))
    .replace(/(测(?:量|试)?\s*)([A-Z]\d{1,2})(?=\s*(?:口\s*)?压力)/gi,
      (_match, prefix: string, label: string) => prefix + ' '.repeat(label.length));
}

const biodieselGrade = 'b(?:100|[1-9]\\d?|0)';
const biodieselRange = `${biodieselGrade}(?:\\s*(?:至|到|~|～|–|—|-)\\s*${biodieselGrade})?`;
const gradeAfterFuel = new RegExp(`((?:生物柴油(?:的)?(?:允许范围|掺混比例|等级|标号|可用|可到|使用|(?:常规)?(?:浓度|掺混比例)?上限)?|\\bbiodiesel(?:\\s+blend)?)\\s*(?:为|是|[:：=])?\\s*)(${biodieselRange})(?![a-z0-9_.-])`, 'gi');
const gradeBeforeFuel = new RegExp(`(?<![a-z0-9_.-])${biodieselRange}(?=\\s*(?:[-－]|以上|以下|或更低|或更高)?\\s*(?:浓度)?(?:的)?(?:生物柴油|燃油维护周期|biodiesel\\b))`, 'gi');
const gradeBeforeService = new RegExp(`((?:改用|换用)\\s*(?:高于|低于)\\s*)(${biodieselGrade})(?=\\s*前(?:建议|应|须|需)?(?:先)?更换机油)`, 'gi');
// Handbook titles put the grades after a topic phrase and a colon, e.g.
// 《生物柴油使用要求与限制：B20与B100功率经济性影响》— the label and the
// grades are separated by topic words, so gradeAfterFuel (label immediately
// before the grade) does not fire. Only the short B0–B100 grade codes are
// stripped here; longer codes (B2301, B20W) are protected by the grade
// pattern itself, and a following 拖拉机/机型/型号 means the code is a
// machine identity, not a grade.
const gradeAfterFuelTopic = new RegExp(
  `((?:生物柴油|\\bbiodiesel\\b)[^A-Za-z0-9]{0,16}?[：:]\\s*)(${biodieselRange}(?:\\s*(?:与|和|及|、|，|,|~|～|–|—|-|至|到)\\s*${biodieselRange})*)(?![a-z0-9_.-])(?!\\s*(?:拖拉机|机型|型号|系列))`, 'gi');

const gradeAfterFuelLimit = new RegExp(
  `((?:生物柴油|\\bbiodiesel\\b)[^。！？\\n；;]{0,24}?(?:最高比例|比例上限|浓度上限)[^A-Za-z0-9。！？\\n；;]{0,16})(${biodieselRange})(?![a-z0-9_.-])(?!\\s*(?:拖拉机|机型|型号|系列))`, 'gi');

/** Keep gauge readings out of the numeric model and lookup selectors. */
export function withoutReportedSpeedChange(text: string) {
  return text.replace(/转速\s*从\s*\d{2,4}\s*转?\s*(?:降|掉)到\s*\d{2,4}(?![.\da-z-])/gi, match => ' '.repeat(match.length));
}

function withoutNumericMeasurementsOrSerials(text: string): string {
  // Only unambiguous labels qualify single-letter units and numbers used as parts or serial references.
  const serialNumber = /((?:零件号|零件编号|部件号|部件编号|整机号|整机编号|出厂号|出厂编号|车架号|发动机号|序列号|线束编号)[ \t]*[:：=#]?[ \t]*(?:为|是)?[ \t]*)(\d{3,4}(?:[a-z0-9]+|[.-][a-z0-9]+)*)(?![a-z0-9]|[.-][a-z0-9])/gi;
  const ordinal = /(第[ \t]*)(\d{3,4})(?=[ \t]*号(?:线|针脚|插针|端子))/g;
  const engineSpeed = /((?:每分钟|发动机(?:转速)?|主轴转速|PTO转速)[ \t]*[:：=]?[ \t]*(?:为|是)?[ \t]*)(\d{3,4})(?=[ \t]*转(?!向|动|速|矩|子|轴|换|角))/gi;
  const ptoSpeed = /((?:\bPTO\b|动力输出轴?)(?:转速|[挡档]位)?[ \t]*[:：=]?[ \t]*(?:的[ \t]*)?(?:(?:在|到|为|是)[ \t]*)?)((?:540|750|1000)(?:[ \t]*(?:或|和|与|及|、|\/)[ \t]*(?:540|750|1000))*)(?=[ \t]*(?:[挡档]|转(?!向|动|速|矩|子|轴|换|角)))/gi;
  const ptoLeadingSpeed = /(?<![a-z0-9_.-])(?:540|750|1000)(?=[ \t]*(?:转(?:\s*\/\s*分)?|rpm)\s*(?:的\s*)?(?:PTO(?![a-z0-9])|动力输出轴?|农?机具))/gi;
  const ptoAxleSpeed = /(?<![a-z0-9_.-])(?:(?:100|540|750|1000|1200)[ \t]*(?:还是|或|和|与|及|、|\/)\s*)*(?:100|540|750|1000|1200)(?=[ \t]*(?:rpm\b|r\s*\/\s*min\b|转(?!向|动|矩|子|换|角)))/gi;
  const hours = /((?:工时|运行时间|使用时间|运行|运转|工作|开机|累计)[ \t]*[:：=]?[ \t]*(?:为|是)?[ \t]*)(\d{3,4}[ \t]*h)(?![a-z0-9])/gi;
  // A shared hours unit applies to every value in a service schedule list.
  const listedHours = /(?<![a-z\d.-])\d{1,5}(?:[ \t]*(?:、|或|和|与|及|\/|,|，)[ \t]*\d{1,5})*(?=[ \t]*(?:工作[ \t]*)?小时)/gi;
  // "完成400h技术保养" names a service interval. A standalone 400H can still be a model.
  const serviceHours = /(完成[ \t]*)(\d{3,4}[ \t]*h)(?=[ \t]*(?:技术)?保养)/gi;
  const liters = /((?:油箱容量|容积|容量|加注|补充|消耗|油量)[ \t]*[:：=]?[ \t]*(?:为|是)?[ \t]*)(\d{3,4}[ \t]*[l升])(?![a-z0-9]|降|程|举|高|压|档|挡)/gi;
  const blankValue = (_match: string, label: string, value: string) => label + ' '.repeat(value.length);
  return withoutReportedSpeedChange(text).replace(serialNumber, blankValue).replace(ordinal, blankValue)
    .replace(engineSpeed, blankValue).replace(ptoSpeed, blankValue)
    .replace(ptoLeadingSpeed, speed => ' '.repeat(speed.length))
    .replace(ptoAxleSpeed, (speed, offset: number, query: string) => {
      const before = query.slice(0,offset).split(/[。！？?!；;\n]/).at(-1) ?? '';
      const after = query.slice(offset+speed.length).split(/[。！？?!；;\n]/)[0];
      const pto = /动力输出|\bPTO\b|\bTL51[125]\b/i.test(before + after);
      return pto && !/(?:机型|型号|拖拉机)\s*[:：=]?\s*$/i.test(before) ? ' '.repeat(speed.length) : speed;
    })
    .replace(hours, blankValue)
    .replace(listedHours, value => ' '.repeat(value.length)).replace(serviceHours, blankValue).replace(liters, blankValue);
}

// Metric thread sizes overlap tractor model names. Mask a size only where the
// text identifies it as fastener hardware, preserving the offsets of real models.
const metricThread = /(?<![a-z0-9_.-])[mｍ][ \t]*[0-9０-９]{1,2}(?:[ \t]*[×xｘ＊*][ \t]*[0-9０-９]+(?:[.．][0-9０-９]+)?){0,2}(?![a-z0-9０-９_.．-])/giu;
function withoutFastenerSizes(text: string): string {
  return text.replace(metricThread, (size: string, start: number) => {
    const before = text.slice(0, start);
    const after = text.slice(start + size.length);
    if (/(?:机型|型号|拖拉机|\bmodel)[ \t:：]*(?:为|是)?[ \t]*$/iu.test(before) ||
        /^[ \t]*(?:型)?(?:拖拉机|机型|型号|tractors?\b)/iu.test(after)) return size;
    const sentenceBefore = before.split(/[。；;！？?!\n]/u).at(-1) ?? '';
    const sentenceAfter = after.split(/[。；;！？?!\n]/u)[0];
    const torqueContext = /(?:紧固|拧紧|复紧|上紧|壳体.{0,8}(?:长度|规格))/.test(sentenceBefore) &&
      /(?:扭矩|力矩|拧多紧)/.test(sentenceAfter) &&
      (/(?:[两二三四五几多]种)?(?:不同)?长度(?:的)?\s*$/.test(sentenceBefore) ||
        /[mｍ]\s*[0-9０-９]{1,2}\s*[、和与及]\s*[mｍ]\s*[0-9０-９]{1,2}/iu.test(sentenceBefore + size + sentenceAfter));
    const part = /(?:螺栓|螺母|螺钉|螺纹|螺杆|螺柱|螺丝|紧固件)(?:的)?(?:公称直径|规格|尺寸|螺距)?[ \t:：]*(?:也?是|为|用|采用)?[ \t]*$/u.test(before) ||
      /^[ \t]*(?:的)?(?:ISO[ \t]+)?(?:通用|普通|细牙|粗牙|公制|(?:内|外)?六角头?|法兰头?|锁紧|自锁|固定|高强度|紧固|连接|双头|主轴承)*(?:螺栓|螺母|螺钉|(?:内|外)?螺纹|螺杆|螺柱|螺丝|紧固件)/iu.test(after);
    // A table query can put the strength class and head shape before the part name.
    const fastenerClass = /^[ \t]*(?:尺寸[ \t]*)?[、，,]?[ \t]*(?:(?:Class|(?:性能|强度)?等级)[ \t:：]*)?(?:4\.8|8\.8|9\.8|10\.9|12\.9)(?![\d.])/iu;
    const tableCell = fastenerClass.test(sentenceAfter.normalize('NFKC')) &&
      (/公制\s*$/.test(sentenceBefore) ||
        /螺栓|螺母|螺钉|紧固件|紧固扭矩/.test(sentenceBefore.slice(-18) + sentenceAfter.slice(0, 36)));
    const torqueTable = (fastenerClass.test(sentenceAfter.normalize('NFKC')) ||
      /^[ \t]*(?:SAE[ \t]*[58](?!\d)|软钢)/i.test(sentenceAfter)) &&
      /扭矩|力矩/.test(sentenceAfter);
    // A size between a component and its explicit tightening moment is also a fastener.
    const assemblyTorque = /(?:半轴壳|后桥壳|差速器齿轮|主传动轴承座|后桥(?:的)?两处$)/.test(sentenceBefore) &&
      /(?:紧固(?:力矩|扭矩)|拧[多少几\d.]*牛米|拧多紧)/.test(sentenceAfter);
    const namedTorqueRow = /专用(?:紧固)?(?:扭矩|力矩)表/.test(sentenceBefore) &&
      /^\s*(?:供油管接头|前桥车架(?:装配|安装|固定)?)螺(?:钉|栓)/.test(sentenceAfter);
    // An independently printed pressure-test fitting uses the same notation as a short tractor model.
    const testFitting = /压力试验|测压|压力测试|9C-01/i.test(sentenceBefore + sentenceAfter) &&
      /快接|公头|母头|[阳阴]接头|\bquick coupling\b/i.test(sentenceBefore + sentenceAfter);
    const wheelTorque = /(?:前轮|轮辋|轮盘)\s*(?:八|十六|8|16)位置\s*$/.test(sentenceBefore) &&
      /^\s*(?:的)?(?:紧固)?(?:扭矩|力矩)/.test(sentenceAfter);
    // “有头螺钉，M20” is a quoted figure name. Keep M20 as a tractor
    // identity elsewhere, including when it follows an explicit model field.
    const inFigureLabel = /图[里中上注示]/.test(sentenceBefore) &&
      (/[“「"]\s*(?:有头)?螺(?:钉|栓|母)\s*[,，]\s*$/.test(sentenceBefore) && /^\s*[”」"]/.test(sentenceAfter) ||
        /[“「"]\s*$/.test(sentenceBefore) && /^\s*有头螺钉\s*[”」"]/.test(sentenceAfter));
    return inFigureLabel || part || wheelTorque || tableCell || torqueTable || torqueContext || assemblyTorque || namedTorqueRow || testFitting ?
      ' '.repeat(size.length) : size;
  });
}

// A confirmed engine code can share a prefix with tractor models. Preserve offsets
// and mask only a registered engine identified as an installed component in this text.
function readInstalledEngines(text: string) {
  const names: string[] = [];
  if (!/配|搭载|装用|换装|发动机|柴油机/.test(text)) return { names, identity: text };
  const identity = text.replace(/(?<![a-z0-9._/-])(?:[a-z]|\d+[a-z])[a-z0-9]*(?:[./-][a-z0-9]+)*(?![a-z0-9._/-])/gi,
    (token: string, start: number) => {
      if (!/\d/.test(token)) return token;
      const name = token.toUpperCase();
      const known = indexedEngineNames.has(name) ||
        /^(?:TY395|SL3100ABT)$/.test(name) && /ME3[025][04](?![a-z0-9])/i.test(text);
      const before = text.slice(0, start);
      const after = text.slice(start + token.length);
      const labelled = /(?:发动机|柴油机)(?:型号|机型|代号)?\s*[:：=]?\s*(?:为|是|采用)?\s*$/.test(before);
      const equipped = /(?:配(?:套|备|装|有)?|搭载|装(?:用|有|配|的是)|换装)\s*$/.test(before);
      const engineAfter = /^\s*(?:型|系列)?(?:柴油机|发动机)/.test(after);
      if (!labelled && !(known && engineAfter) &&
          !(equipped && (engineAfter || known && !/^\s*(?:整机|拖拉机|变速箱|农具)/.test(after)))) return token;
      names.push(name);
      return known ? ' '.repeat(token.length) : token;
    });
  return { names, identity };
}

// An electrical table's F01 is a fuse position. Preserve explicit model names.
function withoutFusePositionLabels(text: string): string {
  return text.replace(/(?<![a-z0-9_.-])(?:[FK]\d{1,2}|[A-E](?:1[0-2]|[1-9]))(?![a-z0-9_.-])/gi, (label, index: number) => {
    const left = text.slice(Math.max(0, index - 60), index).split(/[。；！？\n]/).at(-1) ?? '';
    const right = text.slice(index + label.length, index + label.length + 24).split(/[。；！？\n]/)[0];
    if (/(?:芬特|\bfendt|洋马|井关|型号|机型|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(left) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(right)) return label;
    const position = left + right;
    const context = /^F/i.test(label) ? /保险(?:丝|盒)|熔断(?:器|丝)|\bfuses?\b|负载中心|AutoPowr\s*驻车制动图|RXA008(?:0187|2292)|TR128524/i
      : /保险盒|继电器|负载中心|RXA008(?:0187|2292)|TR128524|熔断器(?:盒|座)|\bfuse box\b/i;
    return context.test(position) ? ' '.repeat(label.length) : label;
  });
}

function withoutSafetyLabelIds(text: string): string {
  return text.replace(/(?<![a-z0-9_.-])[a-z]{1,5}\d{5,9}(?![a-z0-9_.-])/gi, (code, index: number) => {
    const before = text.slice(Math.max(0, index - 45), index);
    const after = text.slice(index + code.length, index + code.length + 25);
    if (/(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(before)) return code;
    const labelBefore = /(?:安全标签|安全标牌|警示标签|\bsafety label)(?:\s*(?:编号|代号))?\s*[:：=#]?\s*$/i.test(before);
    const labelAfter = /^\s*(?:号|的)?\s*(?:安全标签|安全标牌|警示标签|safety label\b)/i.test(after);
    return labelBefore || labelAfter ? ' '.repeat(code.length) : code;
  });
}

/** TG is a printed component label on the Fendt GT electrical diagram. */
function withoutFendtElectricalLabels(text: string): string {
  if (!/\bF\s*(?:345|360|380)\s*GT\b/i.test(text) ||
      !/电路图|线路图|电气图|搭铁|下引线|下侧线|圆形元件|\bwiring diagram\b/i.test(text)) return text;
  return text.replace(/(?<![a-z0-9_.-])TG(?![a-z0-9_.-])/gi, (label, index: number) => {
    const before = text.slice(0, index);
    const after = text.slice(index + label.length);
    if (/(?:久保田|洋马|井关|型号|机型|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(before) ||
        /^\s*(?:型号|机型|车型|拖拉机|系列|tractors?\b)/i.test(after)) return label;
    return ' '.repeat(label.length);
  });
}

let familyPattern: RegExp | undefined;
let unknownModelPatterns: RegExp[] | undefined;

function buildFamilyPattern() {
  const families = modelFamilies.map(escapeRegex).join('|');
  return new RegExp(`${MODEL_TOKEN_START}(?:${families})[\\s-]*\\d[a-z0-9]*(?:[.-]\\s*[a-z0-9]+)*(?:\\s+(?:pro|su))?(?:\\s*[(（]\\s*g\\d+\\s*[)）])?(?!${MODEL_CHAR})`, 'giu');
}

function buildUnknownModelPatterns() {
  // Unknown families require a recognized brand or an explicit model label, never a bare number.
  const letters = '[a-z\\p{Script=Cyrillic}]';
  const candidate = `(?:${letters}+|\\d+${letters}+)[\\s-]*\\d${MODEL_CHAR}*(?:[.-]\\s*${MODEL_CHAR}+)*(?:\\s+(?:pro|su))?(?:\\s*[(（]\\s*g\\d+\\s*[)）])?`;
  const aliases = Object.values(BRAND_ALIASES).flat().sort((a, b) => b.length - a.length)
    .map((alias) => /^[a-z ]+$/.test(alias)
      ? `(?<![a-z])${alias.replace(/ /g, '\\s*')}(?![a-z])` : escapeRegex(alias)).join('|');
  return [
    new RegExp(`(?:${aliases})[\\s:：-]*(${candidate})(?!${MODEL_CHAR})`, 'giu'),
    new RegExp(`(?:型号|机型)\\s*[:：=]?\\s*(?:为|是)?\\s*(${candidate})(?!${MODEL_CHAR})`, 'giu'),
  ];
}

// Preserve offsets and use the untouched input for configuration and serial
// validation. New series like 3R and 6R must not turn reverse gears into
// tractors. Likewise 4600 is both a tractor and a display generation.
function withoutHardwareLabels(text: string): string {
  const blank = (value: string) => ' '.repeat(value.length);
  const labelled = (_match: string, prefix: string, value: string) => prefix + blank(value);
  return text
    .replace(/((?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:：=#]?\s*(?:为|是)?\s*)([A-Z]{1,2}\d{5,6})(?![a-z0-9._-])/gi, labelled)
    .replace(/(?<![a-z0-9._-])\d{1,2}F\s*[x×*]\s*\d{1,2}R(?![a-z0-9._-])/gi, blank)
    .replace(/(\bCommandCenter[ \t]+)(4600)(?![a-z0-9._-])/gi, labelled)
    .replace(/((?:速度(?:级别|等级|符号|代号|级)|速级|速度标记|speed\s*(?:index|rating|symbol))\s*[:：=]?\s*)(A[1-8])(?![a-z0-9._-])/gi, labelled)
    .replace(/(?<![a-z0-9._-])[A-Z]-\d-(?:IN|OUT)(?![a-z0-9._-])/gi,
      (code: string, start: number, query: string) =>
        /挡泥板|轮距|轮辋/.test(query) && !/(?:型号|机型|拖拉机|model)\s*[:：=]?\s*$/i.test(query.slice(0, start))
          ? blank(code) : code)
    .replace(/(?<![a-z0-9._-])(?:1150|1300|1500)(?=[ \t]*(?:系列[ \t]*)?(?:HD[ \t]+)?MFWD\b)/gi,
      (code: string, start: number, query: string) =>
        /(?:型号|机型|拖拉机|model)\s*[:：=]?\s*$/i.test(query.slice(0, start)) ? code : blank(code));
}

/** Keep the offsets used by queryWithoutIdentity. A bare number such as
 * 2800 can be a tractor. Mask it only in a measurement slot, never when
 * the operator actually lists two machines or names a model separately. */
function withoutDimensionValues(text: string) {
  if (!/轴距|整车长度|总长度|总长|车长|机身长度/.test(text)) return text;
  return text.replace(/((?:轴距|整车长度|总长度|总长|车长|机身长度)[ \t]*(?:(?:到底|约|为|是|:|：)[ \t]*){0,2})([0-9０-９]{4}(?:[ \t]*(?:毫米|mm)?[ \t]*还是[ \t]*[0-9０-９]{4})?)(?![0-9０-９a-z./_-]|[ \t]*(?:型|机型|拖拉机))/gi,
    (_, label: string, values: string) => label + values.replace(/[0-9０-９]/g, ' '))
    .replace(/第[ \t]*(?:500A-1|145-1|310|123)[ \t]*页/gi, page => ' '.repeat(page.length))
    // MR47 identifies the wheel configuration in the 6M-2104(G4) figure.
    .replace(/((?:6M-?2104(?:\s*[(（]?G4[)）]?)?|[（(]G4[)）]|轮胎配置|单轮配置|这台是)[ \t,，]*)MR47(?![a-z0-9./_-])/gi,
      (_, prefix: string) => prefix + '    ');
}

function modelMentions(text: string): ModelMention[] {
  text = withoutDimensionValues(text);
  // Preserve the existing LX2620-LX2620SU grouped alias without merging two identities.
  const sourceText = withoutHardwareLabels(readTrialReportNumbers(withoutReferences(text), trialReports).clean)
    // Instrument labels in the ME manual aren't a second tractor. A code
    // explicitly presented as a vehicle keeps its normal identity checks.
    .replace(/(?<![a-z0-9./-])ZB106[AB](?![a-z0-9./-])/gi, (code: string, offset: number, query: string) => {
      const prefix = query.slice(0, offset);
      const suffix = query.slice(offset + code.length);
      const panel = /(?:组合)?仪表(?:盘|型号|代号)?\s*$/.test(prefix) || /^\s*(?:组合)?仪表/.test(suffix);
      const vehicle = /(?:整机|机型|型号|车辆|拖拉机)\s*[:：]?\s*$/.test(prefix) || /^\s*(?:拖拉机|车型|机型)/.test(suffix);
      return panel && !vehicle ? ' '.repeat(code.length) : code;
    });
  // An explicit workshop tool ID is distinct from the MF350 or MF355 tractor.
  const namedTools = sourceText.replace(
    /((?:专用工具(?:编号|代号|号)?|工具(?:编号|代号|号)|工装(?:编号|代号|号)|\btool[ \t]*(?:no\.?|number))\s*[:：#]?\s*)((?:M-?F|MS|PD|KM-?F|FT)[ \t]*\d{1,4}[A-Z]?(?:-[A-Z0-9]+)?|M-2001|\d{1,3})(?![a-z0-9-])/gi,
    (_match, label: string, number: string) => label + ' '.repeat(number.length),
  ).replace(/\b(?:M-?F|KM-?F)[ \t]*\d{3,4}[A-Z]?(?![a-z0-9-])(?=\s*(?:专用工具|工具|工装))/gi,
    number => ' '.repeat(number.length));
  // Historical MF catalog numbers and packaged products are searchable without becoming machine identities.
  const machineText = namedTools
    // B1 can identify another tractor. In a CommandQuad ECO speed row
    // "B1 前进挡" labels a ratio. Preserve explicitly named equipment.
    .replace(/(?<![a-z0-9.-])[a-e][1-4](?=\s*(?:前进|倒车?|后退|倒退|反向)[挡档])/gi, (gear, offset: number, query: string) => {
      if (!/\bCommandQuad\s+ECO\b/i.test(query) || !/(?:车速|地面速度|行驶速度|挡速)/.test(query) ||
          /(?:机型|车型|型号|拖拉机|另一台|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(query.slice(0, offset))) return gear;
      return ' '.repeat(gear.length);
    })
    // A 12/12 or 24/12 PowrReverser table uses B1–B4 as gear labels.
    // Retain explicitly named machines and keep scan offsets for queryWithoutIdentity.
    .replace(/(?<![a-z0-9.-])(?:hi|lo)?(?:[abc]|cr)[1-4]r?(?![a-z0-9.-])/gi, (label, offset: number, query: string) => {
      if (!/\bPowr\s*Reverser\b/i.test(query) || !/(?<!\d)(?:12|24)\s*(?:F\s*)?[/／×x]\s*12R?(?!\d)/i.test(query) ||
          !/传动比|速比|车速|行驶速度|行进速度|时速|跑多快|速度/.test(query)) return label;
      if (/(?:机型|型号|车型|另一台|拖拉机|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(query.slice(0, offset)) ||
          /^\s*(?:型号|机型|车型|拖拉机|系列|tractors?\b)/i.test(query.slice(offset + label.length))) return label;
      return ' '.repeat(label.length);
    })
    .replace(/\bM-?F[ \t]*(?:295B|366|265A|267A|367A|267-[12])(?![a-z0-9/-])/gi, (number, offset: number, query: string) => {
      const before = query.slice(0, offset);
      const after = query.slice(offset + number.length);
      const tool = /后桥|后轮|\bPAVT\b|轮(?:毂|轴|螺柱)|(?:轴承|减速器)预紧|\b8A-\d+/i.test(query) &&
        /工具|工装|量具|套筒|\btool/i.test(query);
      const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(before) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(after);
      return tool && !namedModel ? ' '.repeat(number.length) : number;
    })
    .replace(/\b(?:M-?F[ \t]*414\/[1-3]|(?:M-?F[ \t]*255B|KM-F1004)\/[12])(?![a-z0-9/-])/gi, match => ' '.repeat(match.length))
    .replace(/\b(?:M-?F[ \t]*(?:263(?:-[235]\/[12])?|264(?:-[128]\/[12])?|444|451A|454|471|195C)|MS[ \t]*550)(?![a-z0-9/-])/gi,
      (number, offset: number, query: string) => {
        const frontAxle = /前(?:驱动)?桥|转向节|衬套|铰刀|\b10[ABC]-\d+\b/i.test(query);
        const hydralockTool = /^M-?F[ \t]*471$/i.test(number) && /液压差速锁|\bHydralock\b|\bTL999\b|压簧器/i.test(query);
        const steeringTool = /^M-?F[ \t]*454$/i.test(number) && /转向缸|转向油缸|\b11A-12\b|\bTL708\b/i.test(query);
        const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
          /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
        return (frontAxle || hydralockTool || steeringTool) && !namedModel ? ' '.repeat(number.length) : number;
      })
    .replace(/(?<![a-z0-9])(?:(?:898[ \t-]*01[89]|898[ \t-]*020|882[ \t-]*8(?:68|96)|1695[ \t-]*(?:04[0-4]|48[6-9]|490))[ \t-]*M1|(?:377[ \t-]*12[67]|365[ \t-]*69[01])[ \t-]*X1)(?![a-z0-9])/gi,
      (number, _offset: number, query: string) => /前桥|横梁|隔管|垫片|\b10[AB]-\d+\b|\b11A-09\b/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/(?<![a-z0-9])(?:3426[ \t-]*(?:14[6-9]|150|23[0-4]|289|29[0-4]|30[0-4]|46[4-8]|51[1-5]|64[67]|968)|3427[ \t-]*28[1-6])[ \t-]*M1(?![a-z0-9])/gi,
      (number, _offset: number, query: string) => /前(?:驱动)?桥|枢轴|轮边|垫片|\b10C-\d+\b/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/\b(?:M-F[ \t]*415|MF[ \t]*550|KM-F(?:1004|1104))(?![a-z0-9/-])/gi, (number, offset: number, query: string) => {
      const figureTool = /^MF/i.test(number) && (/\bTL249\b/i.test(query) || /\bTL371\b/i.test(query) && /\bMulti[ \-‐‑–]?Power\b/i.test(query)) && /图注|图内印|图中印|工具|工装/.test(query);
      const synchronizerTool = /^M-F/i.test(number) && /同步器/.test(query) && /组装|装配|回装|工具|工装/.test(query);
      const shuttleTool = /^KM-F/i.test(number) && /\b7C-06\b/i.test(query) && /工具表|油封保护套/.test(query);
      const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
      return (figureTool || synchronizerTool || shuttleTool) && !namedModel ? ' '.repeat(number.length) : number;
    })
    .replace(/\bTellus[ \t]*T(?:15|37)\b/gi, (name, offset: number, query: string) =>
      /制动液|刹车油|制动用油|\b8B-2\b/i.test(query) && !/^\s*(?:拖拉机|车型|机型)/.test(query.slice(offset + name.length))
        ? ' '.repeat(name.length) : name)
    .replace(/\bM-?F[ \t]*(?:3001|3004|467(?:\/[12])?)(?![a-z0-9/-])/gi, (number, offset: number, query: string) => {
      const tool = /制动|刹车|独立动力输出|\bIPTO\b|\b(?:8B|9C)-\d+/i.test(query) && /工具|工装|压力试验|密封保护|护具|护套|\bTL1084\b|\b8B-(?:12|13)\b/i.test(query);
      const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
      const panelTester = /^M-?F[ \t]*3004$/i.test(number) && /仪表台|组合仪表|\bTL73[056]\b|\b14A-2[23]\b/i.test(query) &&
        /工具|测试|试验|工装|什么|用途/i.test(query);
      return (tool || panelTester) && !namedModel ? ' '.repeat(number.length) : number;
    })
    .replace(/(?<![a-z0-9])(?:1694[ \t-]*259[ \t-]*M1|3405[ \t-]*396[ \t-]*M1|1852[ \t-]*913[ \t-]*M91)(?![a-z0-9])/gi,
      (number, _offset: number, query: string) => /制动|排气|Loctite|差速器|环氧|\b8[BC]-\d+/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/\b(?:MF[ \t]*(?:245D(?:-1)?|555-2A)|FT[ \t]*4062A)(?![a-z0-9/-])/gi, (number, offset: number, query: string) => {
      const tool = /差速|锥齿轮|预紧|\b8C-\d+/i.test(query) && /工具|工装|量具|直尺|拉拔器|预紧/.test(query);
      const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
      return tool && !namedModel ? ' '.repeat(number.length) : number;
    })
    .replace(/\b(?:M-?F[ \t]*(?:168|195(?:C|-5[AB](?:\/[12])?|-6[AB](?:\/1)?|-6\/4)?|364)|MS[ \t]*550)(?![a-z0-9/-])/gi, (number, offset: number, query: string) => {
      const tool = /动力输出|\bPTO\b|\bTL50[678]\b|\b9[AB]-\d+/i.test(query) && /工具|工装|油封|唇封|护套|滚针轴承|拉拔器/.test(query);
      const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
      return tool && !namedModel ? ' '.repeat(number.length) : number;
    })
    // A single PTO mode can precede an engine-speed question.
    .replace(/((?:动力输出轴?|\bPTO)\s*)(?:540E|1000E|1000标准[档挡])(?=\s*(?:[档挡]位?)?\s*的?\s*发动机转速)/gi,
      (value, prefix: string) => prefix + ' '.repeat(value.length - prefix.length))
    // Printed PTO speed sets and a guidance receiver identify parts, not tractor models.
    .replace(/((?:动力输出轴?|\bPTO\b)\s*)540E\s*[/／]\s*1000E\b/gi,
      (value, prefix: string) => prefix + ' '.repeat(value.length - prefix.length))
    .replace(/\b540\s*[/／]\s*540E\s*[/／]\s*1000\b/gi, (value, _offset: number, query: string) =>
      /动力输出|\bPTO\b/i.test(query) ? ' '.repeat(value.length) : value)
    .replace(/\bSF3000\b/gi, (id, _offset: number, query: string) =>
      /AutoTrac|StarFire|卫星接收机|导航接收机/i.test(query) ? ' '.repeat(id.length) : id)
    .replace(/(?<![a-z0-9])540\s*[/／]\s*1000(?=\s*(?:转|r\s*\/\s*min|rpm))/gi,
      (value, _offset: number, query: string) => /动力输出|\bPTO\b/.test(query) ? ' '.repeat(value.length) : value)
    .replace(/(?<![a-z0-9])(?:1870[ \t-]*01[01][ \t-]*M1|888[ \t-]*738[ \t-]*M2|1671[ \t-]*886[ \t-]*M1|377[ \t-]*913[ \t-]*X1)(?![a-z0-9])/gi,
      (number, _offset: number, query: string) => /独立动力输出|\b(?:IPTO|9C-\d+)\b|隔垫|肩螺栓/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/(?<![a-z0-9])3405[ \t-]*389[ \t-]*M1(?![a-z0-9])/gi, (number, _offset: number, query: string) =>
      /制动液|刹车油|制动用油|\b8B-2\b|\bPowerpart\b/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/(?<![a-z0-9])(?:168[ \t-]*054|521[ \t-]*401|187[ \t-]*689|892[ \t-]*17[0-3]|191[ \t-]*124)[ \t-]*M1(?![a-z0-9])/gi,
      (number, _offset: number, query: string) => /差速器|预紧|隔垫|\b8C-05\b/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/(?<![a-z0-9])(?:882[ \t-]*60[1-9]|894[ \t-]*75[7-9])[ \t-]*M1(?![a-z0-9])/gi, (number, _offset: number, query: string) =>
      /后桥|半环|预紧|\b8A-(?:04|05)\b/i.test(query) ? ' '.repeat(number.length) : number)
    .replace(/(?<![a-z0-9])(?:189[ \t-]*901[ \t-]*M2|194[ \t-]*22[4-8][ \t-]*M1|1671[ \t-]*(?:888[ \t-]*M[12]|889[ \t-]*M1|(?:890|891)[ \t-]*M2)|(?:1661[ \t-]*951|1667[ \t-]*60[78]|1693[ \t-]*59[89])[ \t-]*M1)(?![a-z0-9])/gi,
      (number, offset: number, query: string) => {
        const shuttleShim = /输入轴(?:的)?止推垫圈/.test(query) && /\b7C-08\b|六挡机械换向/i.test(query);
        const mkiiShim = /^1671/.test(number) && /主轴(?:的)?止推(?:垫圈|垫片)/.test(query) &&
          /\b7D-09\b|(?:十二|12)\s*[挡档速].{0,10}\bMK[ -]*(?:II|2)\b/i.test(query);
        const multiPowerInputShim = /^166[17]/.test(number) && /前止推(?:垫圈|垫片)/.test(query);
        const multiPowerMainShim = /^1671/.test(number) && /主轴(?:的)?(?:止推)?(?:垫圈|垫片)/.test(query);
        const multiPowerShim = (multiPowerInputShim || multiPowerMainShim) &&
          /\b7E-(?:10|12)\b|(?:十二|12)\s*[挡档速].{0,12}\bMulti[ \-‐‑–]?Power\b/i.test(query);
        const transferShim = /^1693/.test(number) && /分动箱/.test(query) && /(?:垫圈|垫片|厚度)/.test(query) &&
          /四驱|四轮驱动|\b4WD\b/i.test(query);
        const namedModel = /(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(query.slice(0, offset)) ||
          /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(query.slice(offset + number.length));
        return (shuttleShim || mkiiShim || multiPowerShim || transferShim) && !namedModel ? ' '.repeat(number.length) : number;
      })
    .replace(/(?<![a-z0-9])(?:(?:189[14]|3405)[ \t-]*\d{3}|180[ \t-]*481)[ \t-]*M\d{1,2}(?![a-z0-9])/gi, match => ' '.repeat(match.length))
    .replace(/\bMF[ \t]+Antigel\b/gi, match => ' '.repeat(match.length))
    .replace(/\bTL108[01]\b/gi, (number, offset: number, query: string) =>
      /安装(?:点|图)|图号|平面图|示意图|图\s*TL108[01]/i.test(query) &&
      !/(?:型号|机型|model)\s*[:：]?\s*$/i.test(query.slice(0, offset)) ? ' '.repeat(number.length) : number);
  const identity = withoutFendtElectricalLabels(withoutFusePositionLabels(withoutSafetyLabelIds(withoutFastenerSizes(withoutKubotaDecalIds(machineText)))))
    // Printed bearing designations can look like machine identities.
    // Preserve explicit models, offsets and the unmodified search text.
    .replace(/(?<![A-Z0-9._/-])(?:K223020|NF205)(?![A-Z0-9._/-])/gi, (code, start: number, question: string) => {
      const before = question.slice(0, start), after = question.slice(start + code.length);
      if (/(?:车型|机型|型号|拖拉机|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(before) ||
          /^\s*(?:型)?(?:机型|型号|拖拉机|tractors?\b)/i.test(after)) return code;
      return /^\s*(?:滚针|圆柱滚子)?轴承/.test(after) || /轴承(?:代号|编号)?\s*[:：=]?\s*$/.test(before)
        ? ' '.repeat(code.length) : code;
    })
    // In a gear label such as 前进B3挡, B3 names the ratio rather than the machine.
    .replace(/((?:前进|倒车|倒退)\s*)((?:[LH]\s*[-‐–]\s*)?[A-D]\s*(?:[1-9]|R))(?=\s*(?:挡|档))/gi,
      (_match, direction: string, gear: string) => direction + ' '.repeat(gear.length))
    // WF8X1 and L32X1 look like machine families. Only a labelled
    // arrangement code on a wheel chart is a diagram. Keep bare names,
    // model labels and unknown suffixes for the ordinary identity check.
    .replace(/((?:图组|轮辋图号|轮辋组号|图号|rim\s*cluster)\s*[:：]?\s*)((?:WF8|I8|LI16|RF16|L32)[x×][1-9])(?![a-z0-9.-]|\s*(?:型|机型|拖拉机|型号|tractor))/gi,
      (_match, label: string, diagram: string) =>
        label + (/轮距|轮辋|轮圈|钢圈/i.test(text) ? ' '.repeat(diagram.length) : diagram))
    // The speed-rated load index can look like a tractor (e.g. 178D).
    // Keep it in the original question for the exact table matcher. Only
    // hide it from machine recognition between a labelled SRI and axle limit.
    .replace(/(\bsri\s*\d{3,4}\s*(?:mm|毫米)[，,\s]*li\s*)(\d{3}(?:a8(?:\/[bd])?|a2|[bd]))(?=[，,\s]*(?:的)?(?:允许的?轴荷|轴荷上限|两胎合计承载能力))/gi,
      (_match, label: string, grade: string) => label + ' '.repeat(grade.length))
    // In an unballasted weight lookup the inch designation is a tyre,
    // e.g. 20.8R42 is not an additional 8R tractor. Keep named models.
    .replace(/((?:未加|无|没装|不加)配重[，,\s]*)(\d{2}\.\d\s*R\s*\d{2})(?=[，,\s]*(?:单胎|双胎|三联胎|三胎|无悬挂|带悬挂|有\s*PTO|仅分悬挂))/gi,
      (_match, label: string, size: string) => label + ' '.repeat(size.length))
    // In a labeled tire size, the radial notation can overlap a tractor family.
    .replace(/((?:(?:前|后)(?:轮)?胎|轮胎|[前后]轮)\s*(?:规格)?\s*[:：]?\s*)(\d{2}\.\d\s*R\s*[-‐‑–]?\s*\d{2})(?![a-z0-9.])/gi,
      (_match, label: string, size: string) => label + ' '.repeat(size.length))
    // Also accept the size before its tire label, as in 16.9R30轮胎.
    .replace(/(?<![a-z0-9.])\d{2}\.\d\s*R\s*[-‐‑–]?\s*\d{2}(?=\s*(?:(?:前|后)(?:轮)?胎|轮胎))/gi,
      size => ' '.repeat(size.length))
    // A complete military lubricant specification is an oil standard, not a tractor model.
    .replace(/\bMIL\p{Pd}L\p{Pd}\d{4,6}[A-Z]?(?![a-z0-9])/giu, match => ' '.repeat(match.length));
  const scanText = readCompactControllerCodes(withoutHydraulicTestPortLabels(readInstalledEngines(identity).identity), true).replace(/-(?=lx\s*\d)/gi, '/')
    // NorTrac40XT and NorTrac 40XT 4WD each name one tractor. Keep
    // the original offsets and the entire suffix on unknown variants.
    .replace(/(?<![a-z0-9])nor\s*trac(?=[\s-]*[45]0XT(?![a-z0-9._/-]))/gi, label => ' '.repeat(label.length))
    // Printed chapter pages are part of a named handbook lookup.
    .replace(/(?<![a-z0-9-])(?:Index-\d{1,2}|\d{2,3}[A-Z]?-\d{1,2})(?![a-z0-9-])/gi, (label, offset: number, source: string) => {
      if (!/手册|说明书|\bmanual\b/i.test(source) || !/索引|目录|页码|印刷|第.{0,10}页|哪页|\bindex\b/i.test(source)) return label;
      if (/(?:型号|机型|\bmodel)\s*[:：=]?\s*$/i.test(source.slice(0, offset)) ||
          /^\s*(?:型号|机型|拖拉机|车型|tractors?\b)/i.test(source.slice(offset + label.length))) return label;
      return ' '.repeat(label.length);
    })
    // A nozzle timing diagram labels its opening pressures and axes P1/P2 and X1/Y1/X2/Y2.
    .replace(/\b[pxy][12]\b/gi, (label, offset: number, source: string) => {
      const diagramLookup = /(?:喷油嘴|喷嘴|针阀)[^。！？?]{0,18}(?:开度|升程|开启|压力)[^。！？?]{0,12}(?:图|坐标|曲线)/.test(source) &&
        /坐标|图例|压力代号|图示|曲线/.test(source);
      const model = /(?:型号|机型|\bmodel)\s*[:：=]?\s*(?:为|是)?\s*$/i.test(source.slice(0, offset)) ||
        /^\s*(?:型号|机型|拖拉机|车型|tractor\b)/i.test(source.slice(offset + label.length));
      return diagramLookup && !model ? ' '.repeat(label.length) : label;
    })
    // Illustration numbers remain query terms, without becoming additional machine models.
    .replace(/(?<![a-z0-9-])(?:LVAL|LV)\d{5}(?![a-z0-9-])/gi, (code, offset: number, text: string) =>
      /(?:图(?:号|示|例)?\s*|\bfig(?:ure)?\.?\s+)$/i.test(text.slice(0, offset)) ||
      /^\s*(?:图|的?\s*[A-H](?![a-z0-9]))/i.test(text.slice(offset + code.length))
        ? ' '.repeat(code.length) : code)
    // This complete Deere illustration ID remains searchable in the question text.
    .replace(/\bRG22427A\b(?=\s*(?:图|的?\s*[A-H](?![A-Z0-9])))/gi, code => ' '.repeat(code.length))
    // Keep a named handbook illustration number out of machine identity resolution.
    .replace(/((?:图(?:号)?\s*|\bfig(?:ure)?\.?\s+))([RTX]\s*\d{4,6})(?![a-z0-9])/gi,
      (_match, label: string, number: string) => label + ' '.repeat(number.length))
    .replace(/\bLX1048547\b(?=\s*(?:图|的?\s*(?:轴距|后悬)))/gi, label => ' '.repeat(label.length))
    .replace(/\bTS(?:1670|1671|1741|1742)\b(?=\s*(?:的?\s*(?:原图|图号|图示|识别标记)|图的\s*(?:(?:性能|强度)?等级|识别标记)|[^。；;！？?!\n]{0,22}(?:螺栓|紧固件|紧固扭矩)))/gi,
      label => ' '.repeat(label.length))
    // A labeled JDM F13 coating code describes the fastener finish.
    .replace(/\bJDM[ \t]+F13[BCEFHJ]\b/gi, label => ' '.repeat(label.length))
    // F2 and F3 are tread patterns when attached to the full tyre size
    // in a two-tyre axle chart. Do not hide a separate machine or issue.
    .replace(/(每轴(?:两|2)条轮胎\s*\d{1,2}(?:\.\d{1,2}|L)?-\d{1,2}(?:\.\d)?-)(F[23])(?=[，,\s]*SRI\s*\d{3,4}\s*(?:mm|毫米))/gi,
      (_match, tyre: string, pattern: string) => tyre + ' '.repeat(pattern.length))
    // The label between a tire size and its ply rating describes the tread pattern.
    .replace(/(?<![a-z0-9_.-])(\d{1,2}(?:\.\d{1,2})?L?[-‐‑–]\d{1,2}(?:\.\d)?[ \t、，,]+(?:胎型[ \t]*)?)(F-?[123])(?=[ \t]*\d{1,2}[ \t]*(?:PR(?![a-z0-9])|层级|层))/gi,
      (_match, tyre: string, pattern: string) => tyre + ' '.repeat(pattern.length))
    // Keep the part number searchable without treating it as another machine.
    .replace(/(?<![a-z0-9])T\d{4,6}[A-Z](?![a-z0-9])(?=\s*(?:夏季)?冷却液(?:调理|调节)剂|\s+summer\s+coolant\s+conditioner)|((?:冷却液(?:调理|调节)剂|零件号|部件编号)\s*[(（]?\s*[:：]?\s*)(T\d{4,6}[A-Z])(?![a-z0-9])/gi,
      (match, label?: string) => label ? label + ' '.repeat(match.length - label.length) : ' '.repeat(match.length))
    .replace(/\b(?:3[JC]\d{3}-\d{4}-\d|\d{4}-\d{3}-\d{3}-\d[A-Z]?-[A-Z]{2})\b|(?<![a-z0-9_.-])(?:SPN|FMI)\s*[:：=#]?\s*\d+(?![a-z\d_.-])/gi, code => ' '.repeat(code.length))
    .replace(/(\b(?:ECU|ACU|ARU|VCU\d?)\s*(?:报(?:码|出|了)?|显示)?\s*[:：]?\s*)(P[A-F\d]{4})(?![a-z0-9_.-])/gi,
      (_match, unit:string, code:string) => unit + ' '.repeat(code.length))
    // LG manual table 2-2 and table 5-1a identify 6A3L as an engine family.
    // Preserve the tractor brand and do not consume a stand-alone or longer model.
    .replace(/(东方红\s*)6A3L(?=\s*(?:(?:或|和|与|、|\/)\s*(?:上柴\s*)?7H\s*)?(?:系列\s*)?(?:柴油机|发动机|配套说明))/gi,
      (_match, brand: string) => brand + '    ')
    // Deere lists M60HD as a front-axle designation alongside 755.
    // Outside an axle label it still participates in normal model resolution.
    .replace(/(?<![a-z0-9_-])M60HD(?=\s*[)）]?\s*(?:悬挂\s*)?前(?:轮驱动|驱动|驱)?(?:车)?桥)/gi, code => ' '.repeat(code.length))
    .replace(/(前(?:轮驱动|驱动|驱)?(?:车)?桥(?:型号|代号)?\s*[:：]?\s*(?:为|是)?\s*)M60HD(?![a-z0-9_-])/gi,
      (_match, label: string) => label + '     ')
    // B-series model families overlap biodiesel blends such as B5 and B20.
    // Ignore the code only when nearby text identifies it as a fuel blend.
    // The topic pattern runs first: it strips a whole grade list after a
    // colon (e.g. 生物柴油：B20与B100); gradeAfterFuel only strips one grade
    // and would leave the second grade behind.
    .replace(gradeAfterFuelTopic, (_match, label: string, grades: string) => label + ' '.repeat(grades.length))
    .replace(gradeAfterFuelLimit, (_match, label: string, blend: string) => label + ' '.repeat(blend.length))
    .replace(gradeAfterFuel, (_match, label: string, blend: string) => label + ' '.repeat(blend.length))
    .replace(gradeBeforeService,
      (_match, label: string, blend: string) => label + ' '.repeat(blend.length))
    .replace(gradeBeforeFuel, blend => ' '.repeat(blend.length))
    .replace(/(?<![a-z0-9_-])M[1-9]\d?(?=\s*(?:的\s*)?(?:(?:组装|装配|固定|紧固|连接|贯穿|安装)\s*)?(?:螺钉|螺栓|螺母|螺纹|螺丝|紧固件|快接|快速接头|阳接头|阴接头))/gi, size => ' '.repeat(size.length))
    .replace(displayFaultCodePattern, code => ' '.repeat(code.length))
    .replace(threeFieldFaultCodePattern, code => ' '.repeat(code.length))
    .replace(/((?:故障码|错误码|报警码|报码|\b(?:dtc|(?:fault|error)\s+code)\b)\s*[:：=]?\s*)([a-z]+\d[a-z0-9]*(?:[.-][a-z0-9]+)*|\d{1,7}(?:\.\d{1,2})?)(?![a-z0-9_.-])/gi,
      (_match, label: string, code: string) => label + ' '.repeat(code.length))
    .replace(/\b(?:p[a-f0-9]{4}|u[0-3][a-f0-9]{3})\b/gi, code => indexedVehicleReferenceCodes.has(code.toLowerCase()) ? ' '.repeat(code.length) : code);
  const mentions: ModelMention[] = [];
  // Declared ASCII identities can only match a contiguous substring after
  // removing every allowed separator. /iu also folds long s and Kelvin sign.
  // The original regex still owns boundaries, offsets, aliases and ordering.
  const compactIdentity = scanText.replace(/[\s\-_/()（）]/gu, '').toLowerCase().replace(/ſ/g, 's');
  for (const {model, pattern, ascii} of modelPatterns) {
    if (ascii && !compactIdentity.includes(model)) continue;
    for (const match of scanText.matchAll(pattern)) {
      mentions.push({ start: match.index!, end: match.index! + match[0].length, model });
    }
  }
  const numericText = withoutNumericMeasurementsOrSerials(scanText);
  for (const pattern of [numericModelPattern, shortNumericModelPattern]) {
    if (!pattern) continue;
    for (const match of numericText.matchAll(pattern)) {
      mentions.push({ start: match.index!, end: match.index! + match[0].length, model: normalizeModel(match[0]) });
    }
  }
  // Nearby unknown 3022 variants remain complete identities, including mixed scripts.
  for (const match of scanText.matchAll(BELARUS_3022_TOKEN)) {
    mentions.push({ start: match.index!, end: match.index! + match[0].length, model: normalizeModel(match[0]) });
  }
  // Unknown models in indexed families remain identities, preventing a generic fallback.
  const regex = familyPattern ??= buildFamilyPattern();
  for (const match of scanText.matchAll(regex)) {
    mentions.push({ start: match.index!, end: match.index! + match[0].length, model: normalizeModel(match[0]) });
  }
  for (const pattern of (unknownModelPatterns ??= buildUnknownModelPatterns())) {
    for (const match of scanText.matchAll(pattern)) {
      const model = normalizeModel(match[1]);
      if (/^err\d/.test(model)) continue;
      const start = match.index! + match[0].length - match[1].length;
      mentions.push({ start, end: start + match[1].length, model });
    }
  }
  // A longer identity always wins: WORKMASTER25S must not be read as WORKMASTER25.
  const sorted = mentions.sort((a, b) => a.start - b.start || b.end - a.end);
  return sorted.filter((mention, index) => !sorted.slice(0, index).some((previous) =>
    previous.start <= mention.start && previous.end >= mention.end,
  ));
}

/** Family patterns also catch unknown variants. They are not a catalog hit. */
export function isDeclaredModelKey(model: string) {
  return indexedModels.includes(model);
}

function modelsIn(text: string): string[] {
  text = normalizeNationalEmissions(text);
  const models = modelMentions(text).map((mention) => canonicalModel(mention.model));
  if (text.includes('国三')) models.push('国三');
  if (text.includes('国四') && !models.some((model) => model.endsWith('g4'))) models.push('国四');
  return [...new Set(models)];
}

/** Identity selects eligible documents without inflating their symptom relevance. */
export function queryWithoutIdentity(query: string): string {
  let text = normalizeNationalEmissions(withoutReferences(query)).replace(/(?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:：=#]?\s*(?:为|是)?\s*\d{6}(?![a-z\d._-])/gi, ' ');
  for (const aliases of Object.values(BRAND_ALIASES)) {
    for (const alias of [...aliases].sort((a, b) => b.length - a.length)) {
      text = /^[a-z ]+$/.test(alias)
        ? text.replace(new RegExp(`(^|[^a-z])${alias.replace(/ /g, '\\s*')}(?=[^a-z]|$)`, 'gi'), '$1 ')
        : CYRILLIC_WORD.test(alias)
          ? text.replace(cyrillicBrandPattern(alias), ' ')
          // Same 时风扇/时风机 exception as brandsIn: keep the fan/blower wording intact.
          : alias === '时风'
            ? text.replace(/时风(?![扇机])/g, ' ')
            : text.replaceAll(alias, ' ');
    }
  }
  for (const mention of modelMentions(text).sort((a, b) => b.start - a.start)) {
    text = text.slice(0, mention.start) + ' ' + text.slice(mention.end);
  }
  return text.replace(/欧豹|系列|平台|国三|国四/g, ' ');
}

const regionalManualLabels = {
  AR: /阿根廷(?:版|市场|规格)|\bArgentin(?:a|ian)\s+(?:edition|market)\b/i,
  MX: /墨西哥(?:及出口)?(?:版|市场|规格)|\bMexic(?:o|an)\s+(?:and export|edition|market)\b/i,
  SA: /南美(?:洲)?(?:版|市场|规格)|\bSouth American\s+(?:edition|market)\b/i,
};

export interface ResolvedScope {
  trial?: TrialScope;
  brand?: string;
  models: string[];
  emissions: string[];
  configurations: ('CAB' | 'ROPS')[];
  driveConfigurations: ('2WD' | '4WD')[];
  excludedPowershiftEditions?: ('full' | 'partial')[];
  engineModels?: string[];
  customBuild?: boolean;
  engineSerial?: string;
  engineBrand?: '上柴' | '东方红';
  engineFuels?: NonNullable<KnowledgeChunk['requiredEngineFuel']>[];
  cabExcluded?: boolean;
  excludesFirstTierOil?: boolean;
  frontLoader?: boolean;
  frontPto?: boolean;
  frontAxleSuspension?: boolean;
  airConditioning?: boolean;
  frontHitch?: boolean;
  categoryThreeDrawbar?: boolean;
  airBrakes?: boolean;
  serviceOptions?: ServiceOption[];
  machineSerial?: string;
  manualNumbers?: string[];
  europeanEdition?: boolean;
  japaneseEdition?: boolean;
  incompatibleJapaneseMarket?: boolean;
  australianEdition?: boolean;
  australianNewZealandEdition?: boolean;
  unitedStatesEdition?: boolean;
  northAmericanEdition?: boolean;
  incompatibleNorthAmericanMarket?: boolean;
  manualIssues?: string[];
  matchedOnboardManual?: boolean;
  otherMarketEdition?: boolean;
  regionalManualMarket?: keyof typeof regionalManualLabels | 'conflict';
  nonEnglishManual?: boolean;
  incompatibleChineseExport?: boolean;
  incompatibleChinaEdition?: boolean;
  incompatibleDtcExport?: boolean;
  confirmedExport?: boolean;
  ambiguous: boolean;
  identityConflict: boolean;
  tractorArchive: boolean;
  genericKnowledge: boolean;
  /** No brand and no concrete model named: archive and 通识 entries are searched together (2026-10-22). */
  openArchive: boolean;
  electric: boolean;
}

// A part can have a fault on an equipped vehicle. Only a denial of the assembly
// itself, or a statement it was removed, excludes a later mention of that assembly.
function equipmentMentioned(text: string, name: RegExp): boolean {
  if (!name.test(text)) return false;
  const equipment = '(?:' + name.source + ')';
  const absence = new RegExp('(?:没(?:有)?|未|不)(?:安装|装配|配备|配|带|装|选装)?(?:相应|该|任何)?\\s*' + equipment +
    '|无(?:此|该)?\\s*' + equipment + '|' + equipment + '\\s*(?:总成)?(?:已|已经)?(?:拆下|拆除|卸下|卸除|没(?:有)?安装|未安装|没(?:有)?装|未装)' +
    '|\\b(?:no|without|not equipped with)\\s+(?:a |the )?' + equipment, 'i');
  return !absence.test(text);
}

const machineIdentifier = '(?:\\d{5,6}|[A-Z]{1,2}\\d{6}|[A-Z][A-Z0-9]{9}\\d{7})';
const manualSerialPattern = new RegExp('^' + machineIdentifier + '$');
export const isManualMinimumSerial = (value: unknown): value is string =>
  typeof value === 'string' && manualSerialPattern.test(value);

export function serialIsInEdition(serial: string, minimum: string, maximum?: string): boolean {
  if (serial.length !== minimum.length) return false;
  // A full 17-character PIN identifies its family before the production sequence.
  if (serial.length === 17 && serial.slice(0, 10) !== minimum.slice(0, 10)) return false;
  if ((serial.length === 7 || serial.length === 8) && serial.slice(0, -6) !== minimum.slice(0, -6)) return false;
  return serial >= minimum && (maximum === undefined || serial <= maximum);
}

/** An exact machine ID is required for serial-limited manuals. A parts ID or a quoted range cannot identify a tractor. */
function explicitMachineSerial(text: string, identifier = machineIdentifier): string | undefined {
  const labels = [...text.matchAll(/整机序列号|拖拉机序列号|整机编号|整机号|序列号|(?<![a-z0-9])PIN(?![a-z0-9])/gi)].filter(label => {
    // Questions about the field or the abbreviation can accompany an actual machine ID.
    const suffix = text.slice(label.index + label[0].length);
    if (/^[ \t]*的?[ \t]*(?:填写栏|栏位|字段)[^。！？?]{0,24}(?:什么|哪些|是否|如何|怎么|含义|哪一页)/.test(suffix)) return false;
    if (/^PIN$/i.test(label[0]) && /^[ \t]*[)）]?[ \t]*的?[ \t]*(?:手册[ \t]*)?(?:登记[段栏表]|记录栏|字段|标签|标牌|铭牌|位置|含义|缩略语|缩写|术语|全称|定义|是什么意思|代表什么)/.test(suffix)) return false;
    if (/^PIN$/i.test(label[0]) &&
      /^[ \t]*(?:的[ \t]*)?(?:WMC\b|Build Factory\b|Machine Series\b|Engine Hp\b|Machine Family\b|Check Letter\b|Calendar Year\b|Model (?:Year|Number)\b|Operator Station\b|Build Sequence\b|Serial Number\b|校验字母|制造日历年|型号年|型号码段|序列号段|(?:制造工厂|机器系列|拖拉机系列|发动机马力|机型家族|驾驶位|生产顺序)(?:字段|代码))[^。！？?]{0,24}(?:什么|哪些|如何|怎么|含义|哪一页)/i.test(suffix)) return false;
    const preceding = text.slice(0, label.index);
    if (/^pin$/i.test(label[0]) && /\b(?:lock(?:ing)?|cotter|pivot|drawbar)[ \t]+$/i.test(preceding) &&
        !/^[ \t]*(?:[:：=#]|[A-Z0-9]{17}\b)/i.test(suffix)) return false;
    if (/(?:封面|手册|原册|原文)(?:上(?:的)?|的)?\s*$/.test(preceding) &&
      /^[ \t]*(?:(?:起点|下限|起始号|范围)(?=[\s，,。？?]|是(?:多少|什么|哪)|怎么|怎样|在哪里|$)|从(?:哪|什么))/.test(suffix)) return false;
    if (label[0] !== '序列号') return true;
    const before = preceding.replace(/[\s，,。]*$/, '');
    const model = modelMentions(before).find(mention => mention.end === before.length);
    return !!model && !/(?:如果|假设|手册(?:注明|标注|规定)?)\s*$/.test(before.slice(0, model.start));
  });
  let serial: string | undefined;
  for (const label of labels) {
    const before = text.slice(0, label.index);
    if (/(?:没(?:有)?(?:确认|核对|看清)|未(?:确认|核对|看清)|不(?:是|确定|清楚)|并非|可能|好像|大概|估计|记不清|看不清|说不准|疑似|假设|猜的)(?:是|为|这台车的|的|是否是)?\s*$/i.test(before)) return undefined;
    if (/(?:排除|不适用|假设|如果|手册(?:注明|标注|的|上|封面)?|封面|适用|要求|最低|起始|终止)\s*$/.test(before)) return undefined;
    const suffix = text.slice(label.index + label[0].length);
    const pinLabel = /^pin$/i.test(label[0]);
    const value = new RegExp('^\\s*[:：=#]?\\s*(?:为|是)?\\s*(' + identifier + ')(?![a-z\\d._-])', 'i').exec(suffix);
    if (!value || (pinLabel && value[1].length !== 17)) return undefined;
    const actual = value[1].toUpperCase();
    if (serial && serial !== actual) return undefined;
    const after = suffix.slice(value[0].length);
    if (/^\s*(?:左右|不确定|未核对|可能不对|记不清|没看清|不一定|没核实|没确认|还未确认|我不确定)/.test(after)) return undefined;
    if (new RegExp('^\\s*(?:起|以上|以下|以前|以后|及以|之前|之后|范围|and after|or later|[~～–—至到]|(?:或|和|与|、|，|,|/|or)\\s*' + identifier + '(?![a-z\\d]))', 'i').test(after)) return undefined;
    serial = actual;
  }
  return serial;
}

const engineSerialFormat = /^[A-Z]\d{6}[A-Z]$/;
const engineSerialFamily = (serial: string) => serial[0] + serial.at(-1);

export function isEngineSerialRange(value: unknown): value is EngineSerialRange {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const range = value as EngineSerialRange;
  const serials = Object.values(range);
  if (Object.keys(range).some(key => key !== 'first' && key !== 'last') || !serials.length ||
      serials.some(serial => typeof serial !== 'string' || !engineSerialFormat.test(serial))) return false;
  return !range.first || !range.last ||
    engineSerialFamily(range.first) === engineSerialFamily(range.last) && range.first <= range.last;
}

function readEngineSerial(text: string): string | undefined {
  let serial: string | undefined;
  for (const label of text.matchAll(/(?:发动机|柴油机)(?:出厂)?(?:序列号|编号)|\bengine serial(?:\s*(?:number|no\.?))?/gi)) {
    const before = text.slice(0, label.index);
    const after = text.slice(label.index + label[0].length);
    if (/(?:假设|如果|手册(?:注明|标注|列为)?|原文(?:注明|列为)?|据手册|范围|低于|截至|至|从|自)\s*$/i.test(before)) return undefined;
    const value = /^\s*[:：=#]?\s*(?:为|是)?\s*([A-Z]\d{6}[A-Z])(?![a-z\d._-])/i.exec(after);
    if (!value || /^\s*(?:起|以上|以下|以前|以后|及以|之前|之后|范围|and after|or later|through\b|to\b|[-~～–—至到]|(?:或|和|与|、|，|,|\/|or)\s*[A-Z]\d{6}[A-Z](?![a-z\d]))/i.test(after.slice(value[0].length))) {
      return undefined;
    }
    const candidate = value[1].toUpperCase();
    if (serial && serial !== candidate) return undefined;
    serial = candidate;
  }
  return serial;
}

function engineSerialMatches(serial: string | undefined, range: EngineSerialRange): boolean {
  if (!serial || engineSerialFamily(serial) !== engineSerialFamily((range.first ?? range.last)!)) return false;
  return (!range.first || serial >= range.first) && (!range.last || serial <= range.last);
}

export function trialScopeForQuery(query: string) {
  const reports = readTrialReportNumbers(withoutReferences(query), trialReports);
  const trial = readTrialScope(reports.clean, reports.allowed, trialReports);
  const document = withoutReferences(query, true);
  const publicationIds = publicationIdsIn(document);
  const mfBrakeBook = /制动|刹车|\b8B-\d+/i.test(document) && (publicationIds.includes('1856-559-M1') ||
    /麦赛福格森|\bMF(?:350|355|360|365|375|383|390|398|399)\b/i.test(document));
  const printedBrakeCutoff = mfBrakeBook &&
    /(?:目录|手册|原书|原印)[^。！？]{0,35}序列号\s*V3946[56]\s*(?:及|起|止|以前|以后|之前|之后)/i.test(document);
  const machineSerial = (publicationIds.length ? explicitMachineSerial(document) : undefined) ||
    (mfBrakeBook ? explicitMachineSerial(document, 'V\\d{5}') : undefined);

  // A matching serial in an identified operation manual concerns that machine.
  // An explicit report or sample request still takes its existing trial scope.
  const manualSerial = machineSerial && trial?.serials.length === 1 && trial.serials[0] === machineSerial &&
    !trial.sourceIds && !trial.sampleNumbers.length && !/试验|样机|报告|鉴定/.test(document);
  return { identity: reports.clean, trial: manualSerial || printedBrakeCutoff && !trial?.sourceIds && !trial?.sampleNumbers.length ? undefined : trial };
}

// Some Deere publications print a calendar date in place of an ISSUE code.

export function resolveScope(query: string, context: RetrievalContext): ResolvedScope {
  // A complete cell already resolved all of its selectors. Do not treat a
  // tyre, gear, year or pressure as another machine. Preserve form conflicts.
  query = cellRequest(query)?.identity ?? query;
  // A printed part name may contain a PTO speed, thread, relay or
  // pin number that resembles a machine model. Mask only a closed
  // caption in a standalone reverse question. Identity in the prefix
  // and any other clauses must remain visible to the scope checks.
  if (/图[中里上注示]/.test(query)) {
    query = query.replace(/(图[中里上注示](?:中|里|上)?的?\s*[“「"])([^”」"\r\n]{1,100})(?=[”」"]\s*(?:是哪个标号|在哪一页|在哪页|哪个标号|对应什么标号|是哪个字母)[呢啊]?[?？。！!]*\s*$)/gi,
      (_, prefix: string, caption: string) => {
        const slot = /^(?:(?:Softkey,\s*)?PTO Speed\s*(?:540|1000)E?|动力输出轴转速挡\s*(?:540|1000)E?|(?:540|1000) End|F\d+ - Not Used)$/i;
        const part = /^(?:(?:Spring Locking Pin|弹簧锁销)\s*[(（]L\d+[)）]|[A-Za-z -]+ Relay \(K\d+\)|(?:Load-Sense|Pressure|Return) Port \(M\d+ x [0-9.]+ thread\))$/i;
        const screw = /^(?:(?:Cap Screw(?: and Washer)?, )?M\d+(?: x \d+){0,2}(?: (?:Flange Head |Hex Head )?Cap Screws?)? \(\d+ (?:Used|per side)\)|M\d+ Cap Screws)$/i;
        const electrical = /^(?:Fuses? F\d{2}(?:PLB)?|Relays?(?:\/diodes)? K\d{2}(?:PLB)?|熔断器 F\d{2}|继电器 K\d{2}|(?:9-)?Pin (?:Harness|Implement Feedback Connector)|Electric Heating Element|Fuel Cooler \(only for 5075E\)|5060E,5070E, and 5080E 4-Cylinders Engine Tractors)$/i;
        const fastener = /^(?:Cap Screws, M\d{2}|M\d{2} 螺栓|(?:Float )?Pin in (?:(?:Horizontal|Vertical)(?: \((?:Rigid|Float)\))? Position|(?:Float|Fixed) Position \((?:Vertical|Horizontal)\)))$/i;
        if (slot.test(caption) || part.test(caption) || screw.test(caption) || electrical.test(caption) || fastener.test(caption)) return prefix + ' '.repeat(caption.length);
        return prefix + caption
          .replace(/^电动多功能操纵杆$/, '电控多功能操纵杆')
          .replace(/\bPin\b(?=$|\s+(?:Diameter|Hole|Outlet|Connector|Shaft|with|and|Lube Fitting|Fitting|Location|Area)\b)/gi, '销')
          .replace(/\b(?:Electrical(?:ly)?|Electric(?=\s+Fuel Shut[- ]?Off))\b/gi, '电气');
      });
  }
  const { identity: queryIdentity, trial } = trialScopeForQuery(query);
  const documentQuery = withoutReferences(query, true);
  const manualNumbers = publicationIdsIn(documentQuery);
  // The full LR nameplate includes its slash suffix. Keep variants distinct.
  const namedEngines = queryIdentity.match(/\bLR[A-Z0-9-]*\d[A-Z0-9-]*\/\d+\b/gi) ?? [];
  const compactCodes = /ME3[025][04](?![a-z0-9])/i.test(queryIdentity) || /^ME3[025][04]$/i.test(context.model?.trim() ?? '') ?
    queryIdentity.match(/(?<![a-z0-9_-])(?:JD390|ZN390T|TY395|SL3100ABT)(?![a-z0-9_-])/gi) ?? [] : [];
  const customBuild = customBuildMentioned(queryIdentity);
  const engineModels = [context.engineModel, ...compactCodes, ...namedEngines, ...readInstalledEngines(queryIdentity).names].map(value => value?.trim().toUpperCase()).filter((value): value is string => Boolean(value));
  const queryBrands = brandsIn(queryIdentity);
  const explicitBrand = context.brand?.trim();
  const contextBrands = brandsIn(explicitBrand || '');
  const brand = explicitBrand ? canonicalBrand(explicitBrand) : queryBrands.length === 1 ? queryBrands[0] : undefined;
  const explicitModel = context.model?.trim();
  // Remove only recognized emission labels; undocumented model suffixes remain distinct identities.
  const contextModels = explicitModel ? [...new Set(declaredModels({
    model: normalizeNationalEmissions(explicitModel).replace(/国三|国四/g, ''),
  }).filter(Boolean).map(canonicalModel))] : [];
  // In a registered heading JD390 is the engine, not a third tractor.
  // Keep the engine check and require the row to support the entire pair.
  const groupTitle = compactGroupLookups.has(query.trim());
  const queryModels = modelsIn(groupTitle ?
    queryIdentity.replace(/\b(?:JD390|ZN390T)\b/g, ' ') : queryIdentity);
  // This pair is an explicitly documented product alias, not a shared-manual model range.
  const modelIdentity = (model: string) => model === 'qy210pro' ? 'qybd2.5sd' : model;
  const contextIdentities = new Set(contextModels.map(modelIdentity));
  const printedGroup = contextIdentities.size === 1 && queryModels.length === 2 &&
    queryModels.some(model => contextIdentities.has(modelIdentity(model))) && groupTitle;
  const models = contextModels.length && !printedGroup ? contextModels : queryModels;
  const modelConflict = !printedGroup && contextIdentities.size > 0 && queryModels
    .filter((model) => model !== '国三' && model !== '国四')
    .some((model) => !contextIdentities.has(modelIdentity(model)));
  const brandConflict = Boolean(explicitBrand && queryBrands.some((queryBrand) => queryBrand !== brand));
  const emissionText = normalizeNationalEmissions([queryIdentity, explicitModel].filter(Boolean).join(' '));
  const emissions = ['国三', '国四'].filter((stage) => emissionText.includes(stage));
  // A later or disclaimed engine certification must never inherit an early
  // engine's fuel-sulphur rule merely because the model number is shared.
  const excludesFirstTierOil = /(?:Tier|Stage)\s*[-‐]?\s*(?:[2-5]|II|III|IV|V)(?:[AB])?(?![A-Z0-9])|\b(?:IT4|FT4)\b|(?:不是|并非|排除|不属于|不符合|不确定|未确认)\s*(?:Tier|Stage)\s*[-‐]?\s*(?:I|1)(?![A-Z0-9])/i.test(emissionText);
  const configurationText = [queryIdentity, explicitModel].filter(Boolean).join(' ');
  const configurations: ('CAB' | 'ROPS')[] = [];
  const cabExcluded = /(?:没有|没装|未装|不带|无|拆除)\s*(?:封闭式)?驾驶室|\b(?:no|without)\s+(?:a\s+)?cab\b/i.test(configurationText);
  if (!cabExcluded && /\bcab\b|驾驶室/i.test(configurationText)) configurations.push('CAB');
  if (/\brops\b|防翻架|防翻滚架|翻车防护架/i.test(configurationText)) configurations.push('ROPS');
  const excludedPowershiftEditions = new Set<'full' | 'partial'>();
  for (const match of configurationText.matchAll(/(不是|并非|并不是|非)?(全|半)动力换[挡档]/g)) {
    const excludeFull = match[1] ? match[2] === '全' : match[2] === '半';
    excludedPowershiftEditions.add(excludeFull ? 'full' : 'partial');
  }
  const driveConfigurations: ('2WD' | '4WD')[] = [];
  // A choice in a question about drivetrain type is not an assertion
  // of *both* configurations. Preserve other explicit claims and exclusions.
  const driveText = configurationText.replace(/(?:两驱|二驱|四驱|[两二四]轮驱动)\s*还是\s*(?:两驱|二驱|四驱|[两二四]轮驱动)/g, pair =>
    /(?:ME3[025][04])(?![a-z0-9])/i.test(configurationText) &&
    !/(?:改装|换成|不是|并非|不确定|混用|通用|都能|选配|前桥|前轮|后轮|气压|胎压|轮距|保养|怎么)/.test(configurationText) && /(?:两|二)/.test(pair) && /四/.test(pair)
      ? ' '.repeat(pair.length) : pair);
  if (/\b2wd\b|两驱|二驱|两轮驱动|二轮驱动/i.test(driveText)) driveConfigurations.push('2WD');
  if (/\b4wd\b|四驱|四轮驱动/i.test(driveText) ||
      equipmentMentioned(configurationText, /\bmfwd\b|机械前轮驱动/i)) driveConfigurations.push('4WD');
  const type = context.machineType?.trim();
  const tractorContext = Boolean(type && /^(拖拉机|tractor|新能源农机|new-energy|无人农机|autonomous)$/i.test(type));
  // “联合收获机 / 收获机”是用户对联合收割机的常用说法，与“收割机”同指一类机型；
  // 只写“收割机”会漏掉它，导致联合收获机问题被当成拖拉机问题检索（2026-11-07 实测）。
  const nonTractor = /收割机|收获机|插秧机|植保机|播种机|无人机|\b(combine|transplanter|sprayer)\b/i;
  const nonTractorQuery = nonTractor.test(queryIdentity);
  const tractorArchive = type ? tractorContext : !nonTractorQuery;
  // Clearly attached implements are not a change of the machine being discussed.
  // 配套 / 配装也是挂接动词（归档条目 KB-WZ-TSME-0374《配套收获机械时加高一级
  // 滤清器效果更好》说的就是拖拉机配套收获机具时的滤清器做法，不是换机型）。
  const attachedImplements = queryIdentity.replace(/(?:挂接|连接|牵引|配套|配装|\bPTO\s*接)\s*(?:的\s*)?(?:收割机|收获机|插秧机|植保机|播种机|无人机|combine|transplanter|sprayer)/gi, ' ');
  // The implement noun need not sit directly after the hitch verb: handbook
  // titles such as《机具连接例1压力控制阀应用：谷物条播机与气吹式播种机》
  // (KB-JD-8RG4-OMTA30801-G3-CN-231) and real questions ("8R拖拉机怎么连接
  // 气吹式播种机") name the implement after other words. Strip implement
  // nouns that appear after the first remaining hitch verb; a machine named
  // before it (e.g. 联合收割机挂接播种机) still identifies the machine.
  const hitchVerbAt = attachedImplements.search(/(?:挂接|连接|牵引|配套|配装|\bPTO\s*接)/i);
  const queryTypeIdentity = hitchVerbAt < 0 ? attachedImplements
    : attachedImplements.slice(0, hitchVerbAt) + attachedImplements.slice(hitchVerbAt)
      .replace(/(?:收割机|收获机|插秧机|植保机|播种机|无人机|combine|transplanter|sprayer)/gi, ' ');
  const typeConflict = Boolean(type && (tractorContext ? nonTractor.test(queryTypeIdentity)
    : nonTractor.test(type) && /拖拉机|\btractor\b/i.test(queryTypeIdentity)));
  // A drive type attached to a front axle or model identifies the hardware.
  // A switchable drive operating mode does not identify the installed axle.
  const hardwareDrive = /(?:两驱|二驱|四驱|[两二四]轮驱动|\b[24]wd\b)\s*(?:型|机型|车型|版|拖拉机|(?:的)?前(?:轮|桥|驱桥|轴)|tractor|front)/i.test(configurationText);
  const knownDrives = brand && models.length === 1 ? modelDriveTypes.get(brand + '/' + models[0]) : undefined;
  // A driven front axle is a hardware question. Resolve its type only from a
  // verified specification for the named model when no drive was supplied.
  if (!driveConfigurations.length && knownDrives?.size === 1 && knownDrives.has('4WD') &&
      /前驱桥|前驱动桥/.test(configurationText)) driveConfigurations.push('4WD');
  const compactNorTrac = brand === 'NorTrac' && models.length === 1 && /^[45]0xt$/.test(models[0]);
  const compactYto = brand === '东方红' && models.length === 1 && /^me3[025][04]$/.test(models[0]);
  const driveConflict = (hardwareDrive && driveConfigurations.length === 1 || compactYto || compactNorTrac) && knownDrives?.size === 1 &&
    driveConfigurations.some(drive => !knownDrives.has(drive));
  // The export FT4 and European Stage V books both list 5075EN and the same starting serial.
  const incompatibleFt4 = manualNumbers.includes('OMTR150096') &&
    /(?:Stage|fase|阶段)\s*(?:V|5|IV|4)\b|欧[五四]|欧洲第五阶段|(?:并非|不是|非|不确定|未确认)\s*FT4\b/i.test(queryIdentity);
  const identityConflict = incompatibleFt4 || brandConflict || modelConflict || typeConflict || Boolean(driveConflict);
  // Powered accessories and service tools do not identify the tractor's propulsion system.
  // Electric mirrors are accessories too: 电动(手动)伸缩/折叠/加热/调节后视镜
  // (KB-JD-8RG4-OMTA30801-G3-CN-274《调整后视镜：电动手动伸缩与加热》was
  // misread as an electric-tractor question).
  const queryPowerIdentity = queryIdentity.replace(/电动(?:工具|扳手|螺丝刀)|\belectric\s+(?:tools?|wrenches?|screwdrivers?)\b/gi, ' ')
    .replace(/\belectric(?:al)?\s+(?=outlets?\b|sockets?\b|systems?\b)/gi, '')
    .replace(/电动(?=(?:供油|输油|燃油|提升|液压|冷却|水|机油|润滑)?泵|风扇|预热装置|雨刷|座椅|车窗|(?:手动)?(?:伸缩|折叠|加热|调节)|后视镜|镜(?!头)|小时计|计时表)|\belectric(?:al)?\s+(?=(?:(?:fuel|lift|feed|hydraulic|coolant|oil|water)\s+){0,2}pumps?\b|fans?\b|wipers?\b|mirrors?\b|hour[ -]meters?\b)/gi, '')
    .replace(/电动(?=(?:燃油|供油|汽油)(?:截止阀|截止件|切断阀))|\belectric(?:al)?\s+(?=(?:fuel\s+)?shut[- ]?off\s+solenoid\b)/gi, '')
    .replace(/((?:后视镜|双镜|镜臂)[^。！？?，,]{0,24})电动(?=调整|调角|伸出|缩回)/g, '$1')
    // Manual steering becoming unavailable does not identify an autonomous tractor.
    .replace(/无人力转向/g, '人力转向')
    .replace(/无人(?=看管|时)/g, '没有人员')
    .replace(/((?:路径|路线|通道|作业区|工作区|现场|周围|附近|后方)(?:内|中)?)无人(?!驾驶|机)/g, '$1没有人员')
    .replace(/有无(?=人员|人在场|人经过|人靠近)/g, '是否有')
    .replace(/无(?=人员|人在场|人经过|人靠近)/g, '没有')
    // A named transmission control is not an electric tractor identity.
    .replace(/电动指令变速器/g, '变速器')
    .replace(/(?:起动|启动)电动机/g, '起动机')
    // A motor referred to by its cab accessory does not identify the tractor's propulsion.
    .replace(/((?:雨刮|雨刷|鼓风机|送风机|车窗|座椅|后视镜)[^。！？?；;]{0,24})电动机/g, '$1马达');
  const electric = /电动|新能源|无人|electric|autonomous|new-energy/i.test([type, explicitBrand, context.model, queryPowerIdentity].filter(Boolean).join(' ')) ||
    brand === '鸿鹄' || models.includes('t70');
  const ambiguous = queryBrands.length > 1 || contextBrands.length > 1;
  // Bucket alone can describe a rear excavator. A denial wins over later mentions of the same attachment.
  const loader = /前(?:置)?装载机|前装机|前铲斗|铲斗|\bfront[ -](?:end[ -])?loader\b|\bloader bucket\b/i;
  const absentLoader = /(?:没(?:有)?|未|不)(?:安装|装配|挂接|配备|配|带|装|挂|是)?(?:相应|配套|该|任何)?(?:前(?:置)?装载机|前装机|前铲斗|铲斗)|(?:前(?:置)?装载机|前装机|前铲斗|铲斗)(?:已|已经)?(?:拆下|拆除|卸下|卸除|没装|未装)|\b(?:no|without) (?:a |the )?(?:front[ -](?:end[ -])?loader|loader bucket)\b/i;
  // A loader's attachment plug can be referred to without repeating “front”. Require a named connector
  // or its wire designator, and keep explicit rear equipment and absence ineligible.
  const loaderConnector = /装载机(?:附件|附属装置)(?:插头|连接器)/.test(configurationText) &&
    /\bX\d{3}[A-Z]\b|\b\d{4}、\s*\d{4}\b/.test(configurationText);
  const frontLoader = (loader.test(configurationText) || loaderConnector) && !absentLoader.test(configurationText) &&
    !/(?:没(?:有)?|未|不)(?:安装|装配|挂接|配备|带|装|挂)?(?:该|任何)?装载机|后(?:置|部)?装载机|后挖|挖掘机|挖斗|反铲|\bbackhoe\b/i.test(configurationText);
  const frontPtoName = /前(?:置)?(?:动力输出(?:轴|箱)|\s*PTO)|\bfront[ -]PTO\b/i;
  // These Chinese export manuals share the same tests for installed options.
  // The publication, printed issue and serial requirements stay on each record.
  const controllerBook = brand === '约翰迪尔' && manualNumbers.length === 1 &&
    ['OMRE594847', 'OMRE589196', 'OMRE589198', 'OMRE558745', 'OMRE299306',
      'OMRE321411', 'OMAR276070', 'OMRE346470', 'OMRE560330', 'OMRE317090'].includes(manualNumbers[0]);
  const pairedChineseManual = controllerBook || brand === '约翰迪尔' && manualNumbers.length === 1 &&
    ['OMRE312193', 'OMRE346368', 'OMAR309179', 'OMRE346369', 'OMAR287624', 'OMAR291051', 'OMAR309197', 'OMRE312223'].includes(manualNumbers[0]);
  // A guess, a question about an option, or a quoted manual heading does
  // not establish that this tractor has the assembly. The fault attached
  // to a confirmed assembly (e.g. "前制动器没反应") is not a denial.
  const electronicController = brand === '约翰迪尔' && manualNumbers.length === 1 && electronicCodeManual(manualNumbers[0]);
  const european7R = electronicController && manualNumbers[0] === 'OMRE340554';
  const observed = pairedChineseManual || electronicController ? equipmentObservation(configurationText) : configurationText;
  const installed = (name: RegExp) => {
    if (!equipmentMentioned(observed, name)) return false;
    if (!pairedChineseManual && !electronicController) return true;
    const option = '(?:' + name.source + ')';
    return !new RegExp('(?:不清楚|不确定|不太确定|可能|也许|大概|好像|似乎|不知道|不晓得|记不清|没看清|未确认|无法确认|未核对|假设|如果|是不是|不是|并非|是否|有没有|装没装|配没配|猜的|说不准|好像是|应该是)[^，,。！？?!；;]{0,16}' + option +
      '|' + option + '\\s*(?:吗|么|呢[？?]|有没有|装没装|配没配|是否配备|不确定|不清楚|记不清|未确认|没装|没配|[?？])', 'i').test(observed);
  };
  const onChineseDiagnosticBook = (name: RegExp) => pairedChineseManual && installed(name);
  const frontPto = controllerBook || electronicController ? installed(frontPtoName) : equipmentMentioned(configurationText, frontPtoName);
  const frontAxleSuspension = installed(
    /前(?:驱动)?桥悬架|前桥悬挂|悬浮(?:式)?前(?:驱动)?桥|独立连杆(?:式)?悬[挂架]|\b(?:front[ -]axle suspension|suspended front axle|independent link suspension)\b/i);
  const frontHitch = installed(/前(?:置|部)?(?:三点)?悬挂(?:装置)?|前提升(?:器|装置)|\bfront[ -]hitch\b/i);
  const categoryThreeDrawbar = equipmentMentioned(configurationText, /(?:三类|(?:CAT(?:EGORY)?[ .]*)?(?:III|Ⅲ|3)\s*类?)\s*(?:的)?牵引(?:杆|板)|牵引(?:杆|板)\s*(?:是|为|属|类别)?\s*(?:三类|(?:CAT(?:EGORY)?[ .]*)?(?:III|Ⅲ|3)\s*类?)/i);
  const shanghaiEngine = equipmentMentioned(configurationText, /上柴(?:柴油机|发动机|机型)?/);
  const ytoEngine = equipmentMentioned(configurationText, /(?:东方红(?:牌)?|一拖)(?:柴油机|发动机)|(?:发动机|柴油机)(?:品牌)?(?:为|是|用|装|配)?(?:东方红|一拖)/);
  // A stated installation takes precedence over the other engine named in a comparison.
  const installedEngines = new Set([...configurationText.matchAll(/(?:^|[，,。；;？?]|实车|本车|该车|这台|[A-Z0-9])(?:实车|本车|该车|这台)?(?:是|装有|装的?是?|配的?是?|搭载)(上柴|东方红|一拖)(?=柴油机|发动机|机型|机)/gi)]
    .map(hit => hit[1] === '上柴' ? '上柴' as const : '东方红' as const));
  const engineBrand = installedEngines.size === 1 ? [...installedEngines][0] :
    shanghaiEngine === ytoEngine ? undefined : shanghaiEngine ? '上柴' : '东方红';
  const fuelConfigurations = [
    ['diesel', /柴油(?:发动机|机|版|型|配置)|\bdiesel[ -](?:engine|tractor|version)\b/i],
    ['gasoline', /汽油(?:发动机|机|版|型|配置)|\bgasoline[ -](?:engine|tractor|version)\b/i],
    ['lpg', /(?:液化石油气|液化气|\bLPG\b|\bLP[ -]gas\b)\s*(?:发动机|版|型|配置|engine\b|tractor\b|version\b)/i],
  ] as const;
  const engineFuels = fuelConfigurations.filter(([, pattern]) => equipmentMentioned(configurationText, pattern)).map(([fuel]) => fuel);
  const statedRevision = new RegExp(
    `\\bOM[A-Z]+\\d+[A-Z]?\\s*(?:[,，(（-]\\s*)?(?:(?:ISSUE|EDITION|版次|版本)\\s*[:：]?\\s*)?(${manualRevisionToken})(?![A-Z0-9])|(?:版次|版本|\\bISSUE|\\bEDITION)\\s*[:：]?\\s*(${manualRevisionToken})(?![A-Z0-9])|\\b(${manualRevisionToken})\\s*版`, 'g');
  const manualIssues = [...documentQuery.toUpperCase().matchAll(statedRevision)].map(hit => hit[1] || hit[2] || hit[3]);
  const matchedOnboardManual = /(?:随车|随机|原车)(?:配套|所附|所带)?(?:操作|使用|维修|保养)?(?:手册|说明书)\s*[:：]?\s*(?:OM[A-Z]+\d+|3[JC]\d{3}-\d{4}-\d)/i.test(documentQuery);
  const japaneseEdition = /日本(?:出口版|版|市场|仕向|规格)|日(?:本国内仕様|版|规)|\b(?:JP|Japanese)\s*(?:edition|market|版\b)|\bExport\s*[—–-]\s*Japan\b/i.test(queryIdentity);
  const incompatibleJapaneseMarket = /(?:中国|国内|北美|美国|欧洲|欧盟|加拿大|俄罗斯|澳洲|澳大利亚)(?:版|市场|销售|交付)|国行|美版|欧版|(?:并非|不是|非|不属于)\s*日(?:本)?(?:出口版|版|规|市场)|(?:不确定|不清楚|不知(?:道)?|无法确认|没(?:有)?确认|未确认|未核对|还没核对|可能|假设)\s*(?:是(?:否|不是)?)?\s*日(?:本)?(?:出口版|版|规|市场)|\b(?:US|EU|Chinese|European|North American)\s+(?:edition|market)|(?:not|possibly)\s+(?:an?\s+)?Export\s*[—–-]\s*Japan\b|(?:不是|并非|未确认|还没核对)(?:本机)?随车(?:手册|说明书)/i.test(queryIdentity);
  const europeanEdition = equipmentMentioned(queryIdentity, /欧(?:洲(?:\s*[／/]?\s*(?:英文)?出口)?|盟)?版|欧洲(?:市场|机型)|\b(?:EU|European)\s*(?:(?:\/\s*)?Export\s+)?(?:edition|版)\b/i);
  const genericEnglishExportEdition = /(?<!北美)英文(?:通用)?出口版|\bEnglish\s+(?:general\s+)?export\s+edition\b/i.test(queryIdentity);
  const otherMarketEdition = (genericEnglishExportEdition && !europeanEdition) ||
    /(?:中国|国内|北美|美国|加拿大|俄罗斯|日本|澳洲|澳大利亚|新西兰)版|国行|美版|非欧(?:洲(?:\s*[／/]?\s*出口)?|盟)?版|(?:并非|不是|不是按|不属于|无法确认|不确定|未(?:确认|核对)|没(?:有)?(?:确认|核对)|可能|假设)\s*(?:(?:是否是|是不是|是否|是)\s*)?欧(?:洲(?:\s*[／/]?\s*出口)?|盟)?版|\b(?:North American|US|Chinese)\s+edition|\b(?:not|possibly)\s+(?:an?\s+)?(?:EU|European)\s*(?:(?:\/\s*)?Export\s+)?edition/i.test(queryIdentity);
  // Language is not a market. A Simplified Chinese export manual is
  // distinct from a China-market edition and from an English translation.
  const chineseManual = /(?:简体)?中文(?:通用)?(?:出口)?(?:随车)?(?:操作|使用|保养|维修)?(?:版|手册|说明书)|\bChinese[ -](?:language\s+manual|export\s+edition)\b/i.test(queryIdentity);
  const thirdLanguage = /(?:繁体中文|日文|日语|德文|法文|俄文|西班牙文|葡萄牙文)(?:出口)?(?:随车)?(?:操作|使用|保养|维修)?(?:版|手册|说明书)|\b(?:Japanese|German|French|Russian|Spanish|Portuguese)[ -]language\s+manual\b/i.test(queryIdentity);
  const nonEnglishManual = chineseManual || thirdLanguage;
  const incompatibleChineseExport = thirdLanguage || genericEnglishExportEdition ||
    /英文(?:版|手册|说明书)|英语版|\bEnglish[ -](?:language\s+manual|edition)\b|(?:不是|并非|不确定|未核对|未确认|可能|假设)\s*(?:是|是否是|是否)?\s*(?:随车手册|(?:简体)?中文(?:出口)?版|OM[A-Z]+\s*\d+|[A-Z]\d{1,2}版)/i.test(documentQuery);
  // The number and issue identify the supplied booklet. A Chinese translation
  // is available for more than one market, so reject conflicting declarations.
  const conflictingRegion = incompatibleChineseExport || europeanEdition || japaneseEdition ||
    /(?:欧盟|欧洲|日本|北美|美国|加拿大|俄罗斯|澳洲|澳大利亚|新西兰|南美|墨西哥|阿根廷)(?:版|市场|规格|交付)|美版|日版|欧版|\b(?:North American|US|AU|EU|Japanese|Australian)\s+(?:edition|market)\b/i.test(documentQuery);
  const incompatibleChinaEdition = conflictingRegion || /出口(?:机型|版|市场)|非国行|\bexport\b|(?:不确定|不是|并非|可能|未确认|没核对|不是按|不清楚|不属于|假设).{0,8}(?:中国|国内|国行|随车手册|OM[A-Z]+[0-9]+)/i.test(documentQuery);
  const incompatibleDtcExport = conflictingRegion || /国内(?:版|市场|机型)|中国(?:版|市场|机型)|国行|非出口|(?:不确定|不是|并非|可能|未确认|没核对|不清楚|不属于|假设).{0,8}出口/i.test(documentQuery);
  const confirmedExport = /出口(?:机型|版|市场)/.test(documentQuery) &&
    !/(?:不是|并非|不确定|未核对|未确认|可能|假设|不清楚|不属于|不知|没有|国内|国行|中国(?:版|市场)).{0,12}出口|出口.{0,12}(?:国内版|国内市场|中国版|国行|不确定|未确认)/.test(documentQuery);
  const australianMarket = /(?:澳大利亚|澳洲)(?:版|市场|规格)|澳版|\bAustralian\s+(?:edition|market)\b/i;
  const uncertainAustralianMarket = /(?:并非|不是|非|不属于|无法确认|不确定|未(?:确认|核对)|没(?:有)?(?:确认|核对)|可能|假设)\s*(?:(?:是否是|是不是|是否|是)\s*)?(?:(?:澳大利亚|澳洲)(?:版|市场|规格)|澳版)|\b(?:not|possibly)\s+(?:an?\s+)?Australian\s+(?:edition|market)\b/i;
  const conflictingAustralianMarket = /(?:中国|国内|欧洲|欧盟|日本|北美|美国|加拿大|俄罗斯|新西兰)(?:版|市场|交付)|国行|美版|日版|欧版|\b(?:Chinese|European|Japanese|North American|New Zealand)\s+(?:edition|market)\b/i;
  const australianEdition = equipmentMentioned(queryIdentity, australianMarket) &&
    !uncertainAustralianMarket.test(queryIdentity) && !conflictingAustralianMarket.test(queryIdentity) && !nonEnglishManual;
  const jointMarket = /(?:澳大利亚|澳洲)\s*(?:及|和|与|、|[／/])\s*新西兰(?:版|市场|规格)|\bAustralia(?:n)?\s+(?:and|&)\s+New Zealand\s+(?:edition|market)\b/i;
  const jointMarketQuery = queryIdentity.replaceAll(new RegExp(jointMarket, 'gi'), '澳大利亚版');
  const australianNewZealandEdition = equipmentMentioned(queryIdentity, jointMarket) &&
    !uncertainAustralianMarket.test(jointMarketQuery) && !conflictingAustralianMarket.test(jointMarketQuery) && !nonEnglishManual;
  const unitedStatesMarket = /美国(?:版|市场|规格)|美(?:版|规)|\b(?:U\.?S\.?(?:A\.?)?|American)\s+(?:edition|market)\b/i;
  const uncertainUnitedStatesMarket = /(?:并非|不是|非|不属于|无法确认|不确定|未(?:确认|核对)|没(?:有)?(?:确认|核对)|可能|假设)\s*(?:(?:是|是否)\s*)?(?:美国(?:版|市场|规格)|美(?:版|规))|\b(?:not|possibly)\s+(?:an?\s+)?(?:U\.?S\.?(?:A\.?)?|American)\s+(?:edition|market)\b/i;
  const conflictingUnitedStatesMarket = /(?:中国|国内|欧洲|欧盟|日本|加拿大|俄罗斯|澳洲|澳大利亚|新西兰)(?:版|市场|交付)|国行|日版|欧版|澳版|\b(?:Chinese|European|Japanese|Canadian|Russian|Australian|New Zealand|North American)\s+(?:edition|market)\b/i;
  const unitedStatesEdition = equipmentMentioned(queryIdentity, unitedStatesMarket) &&
    !uncertainUnitedStatesMarket.test(queryIdentity) && !conflictingUnitedStatesMarket.test(queryIdentity) && !nonEnglishManual;
  const northAmericanMarket = /(?:北美(?:出口)?|美国|加拿大)(?:版|市场|规格)|美版|\b(?:North American|US|American|Canadian)\s+(?:edition|market|export)\b/i;
  const incompatibleNorthAmericanMarket = nonEnglishManual || genericEnglishExportEdition ||
    /(?:中国|国内|欧洲|欧盟|日本|澳洲|澳大利亚|新西兰|俄罗斯)(?:版|市场|交付)|国行|日版|欧版|澳版|\b(?:Chinese|European|Japanese|Australian|New Zealand|Russian)\s+(?:edition|market|export)\b/i.test(queryIdentity) ||
    /(?:并非|不是|非|不属于|无法确认|不确定|未(?:确认|核对)|没(?:有)?(?:确认|核对)|可能|假设)\s*(?:(?:是否是|是不是|是否|是)\s*)?(?:(?:北美(?:出口)?|美国|加拿大)(?:版|市场|规格)|美版)|\b(?:not|possibly)\s+(?:an?\s+)?(?:North American|US|American|Canadian)\s+(?:edition|market|export)\b/i.test(queryIdentity);
  const northAmericanEdition = equipmentMentioned(queryIdentity, northAmericanMarket);
  const regionalCandidates = (Object.keys(regionalManualLabels) as (keyof typeof regionalManualLabels)[])
    .filter(market => regionalManualLabels[market].test(queryIdentity));
  const regionalMarketWithoutConfirmation = /(?:并非|不是|未确认|没确认|尚未核对|不确定|可能|假设)\s*(?:是否是|是否|是不是|是)?\s*(?:阿根廷|墨西哥|南美)|\b(?:not|possibly|unsure about)\s+(?:(?:an?|the)\s+)?(?:Argentin|Mexic|South American)/i;
  const namedDifferentRegion = /(?:北美|美国|欧洲|欧盟|加拿大|日本|澳大利亚|澳洲|新西兰|俄罗斯|中国|国内)(?:版|市场|交付|规格)|国行|欧版|日版|澳版|\b(?:North American|US|European|Canadian|Japanese|Australian|New Zealand|Russian|Chinese)\s+(?:edition|market)\b/i;
  const regionalManualMarket = regionalCandidates.length > 1 || regionalMarketWithoutConfirmation.test(queryIdentity) ||
    namedDifferentRegion.test(queryIdentity) ? 'conflict' : regionalCandidates[0];
  const acName = /空调(?:系统)?|\bair[ -]condition(?:er|ing)\b/i;
  const airConditioning = controllerBook ? installed(acName) : equipmentMentioned(configurationText, acName);
  const airBrakeMention = /气刹|气制动|气压制动|断气刹|制动气压|刹车气压|制动储气筒|\bair brakes?\b/i.test(configurationText);
  // No pressure is a symptom on an equipped machine. Explicit absence of the hardware excludes the table.
  const noAirBrakes = /(?:未安装|未装|没安装|没装|没有安装|不带|未配(?:备)?|没配(?:备)?|没有配备)\s*(?:气刹|气制动|气压制动)|(?:没有|无)(?:气刹|气制动|气压制动)(?:系统)?(?=[，,、。；;？！?!\s]|$)|只(?:有|装有|配备)\s*(?:油刹|液压制动)|\b(?:without|not equipped with) air brakes?\b/i.test(configurationText);
  const airBrakes = airBrakeMention && !noAirBrakes;
  const directDrive = /\bDirect\s*Drive\b/i;
  const powrQuad = /\bPowrQuad\s*(?:Plus\b|\+)/i;
  const autoQuad = /\bAutoQuad\s*(?:Plus\b|\+)/i;
  const e19PowerShift = /\be[ -]?19\b(?:\s*PowerShift)?/i;
  const deereIvt = /\b(?:AutoPowr|IVT)\b|无级变速(?:箱|器)?/i;
  const deerePtq = /\b(?:PowrQuad|AutoQuad)\s*(?:Plus\b|\+)|\bCommandQuad\b/i;
  const deereF5 = brand === '约翰迪尔' && manualNumbers.includes('OMAR194992');
  const f5PowrQuad = /\bPowrQuad\b/i;
  const f5OtherQuad = /\b(?:AutoQuad|CommandQuad|PowrQuad\s*(?:Plus\b|\+))/i;
  const f5ClimaTrak = /\bClima\s*Trak\b/i;
  const f5Tls = /三连杆(?:式)?悬[架挂]|\bTLS\b/i;
  const f5Brakes = /前(?:轮|桥)?制动器|前(?:轮|桥)?刹车|\bfront brakes?\b/i;
  const f5Valve = /选装(?:的)?(?:选择控制阀|SCV)控制单元|选装(?:的)?选择控制阀|\boptional SCV\b/i;
  const deereRearPto = /后(?:部|置)?(?:动力输出(?:轴)?|PTO)|\brear\s+PTO\b/i;
  const deereStarFire = /\bStarFire\b/i;
  const deerePowerShift = /\bPowerShift\b|全动力换挡变速箱/i;
  // OMAR232114 chapter 40 covers only PowrQuad Plus and AutoQuad Plus.
  const omar232114 = manualNumbers.includes('OMAR232114');
  const incompatibleQuad = omar232114 && (/\bCommandQuad\b/i.test(configurationText) ||
    deereIvt.test(configurationText) || deerePowerShift.test(configurationText));
  const dtcQuad = controllerBook && !deereIvt.test(configurationText) && !deerePowerShift.test(configurationText) &&
    !/\b(?:CommandQuad|e23|e19)\b|手动换[挡档]|动力换[挡档]/i.test(configurationText);
  const deereActiveSeat = /\bActive[ -]?Seat\b|主动座椅/i;
  const deereJdLink = /\bJD\s*Link\b|JDLink远程信息系统/i;
  const deereAutoTrac = /\bAuto\s*Trac\b|自动转向(?:系统)?/i;
  const premiumFrontHitch = /增强型前(?:部|置)?悬挂|\bPremium Front Hitch\b/i;
  const deniedOption = (option: RegExp) => new RegExp('(?:不是|并非|不属于|未确认|不确定)\\s*(?:' + option.source + ')', 'i').test(configurationText);
  const deereNineSpeed = /\b9\s*F\s*[×x]\s*3\s*R\b|(?:前进\s*9\s*[挡档]\s*[、,，／/]?\s*倒车\s*3\s*[挡档]|9\s*前\s*3\s*后)/i;
  const deereEighteenSpeed = /\b18\s*F\s*[×x]\s*6\s*R\b|(?:前进\s*18\s*[挡档]\s*[、,，／/]?\s*倒车\s*6\s*[挡档]|18\s*前\s*6\s*后)/i;
  const travelEngineSpeeds = [...configurationText.matchAll(/发动机(?:转速)?\s*(?:为|是|在)?\s*(\d{4})\s*(?:转(?:\s*[/／]\s*分)?|rpm\b|r\s*[/／]\s*min\b)/gi)]
    .map(match => match[1]);
  const deereL4TravelTable = manualNumbers.includes('OMSJ16422') &&
    travelEngineSpeeds.length > 0 && travelEngineSpeeds.every(speed => speed === '2200');
  // OMTR150096 uses the same reverse labels for two different transmissions.
  // The query may ask for the printed estimate without repeating its assumptions.
  // Never apply that estimate to a different stated speed or rolling radius.
  const j5 = manualNumbers.includes('OMRE579770');
  const j5Speed = j5 && models.length === 1 ? groundSpeedConfiguration(configurationText) : undefined;
  const j5Flange = /法兰(?:式)?(?:车桥|后桥|轴)/;
  const j5Tls = /\bTLS\b|三连杆悬挂/i;
  const j5LightingB = /B\s*版(?:照明|灯光)|(?:照明|灯光)\s*B\s*版/i;
  const j5Mfwd = /\bMFWD\b|机械前轮驱动/i;
  const weightAxle = /\b(1150|1300)\s*(?:MFWD|机械前轮驱动)/i;
  const specifiedAxle = j5 && models.length === 1 && !driveConfigurations.includes('2WD') &&
    !/不确定|未确认|未知|并非|不是|不清楚|可能是|还是|或|未配备|未安装|没有|不带|\b2wd\b/i.test(configurationText);
  const axleSeries = configurationText.match(/\b(?:1150|1300)\b/g) ?? [];
  const weightMfwd = specifiedAxle && axleSeries.length === 1 && !j5Tls.test(configurationText) &&
    equipmentMentioned(configurationText, weightAxle) && !deniedOption(weightAxle) && !deniedOption(j5Mfwd);
  const k5 = manualNumbers.includes('OMTR150096');
  const k5Table = k5 && equipmentMentioned(configurationText, /\bPowr\s*Reverser\b/i) &&
    !deniedOption(/\bPowr\s*Reverser\b/i) && !deereIvt.test(configurationText) &&
    !/\b(?:HST|PowrQuad|AutoQuad|PowerShift)\b/i.test(configurationText) &&
    [...configurationText.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:转(?:\s*[/／]\s*分)?|rpm\b|r\s*[/／]\s*min\b)/gi)]
      .every(([, speed]) => Number(speed) === 2100) &&
    [...configurationText.matchAll(/(?:滚动半径|滚行半径|ISO\s*RR|rolling radius)\s*(?:为|是|[=:：])?\s*(\d+(?:\.\d+)?)\s*(mm|毫米|米|m\b|英寸|in\b)?/gi)]
      .every(([, radius, unit]) => Number(radius) === (/^(?:米|m)$/i.test(unit) ? 0.65 : /^(?:英寸|in)$/i.test(unit) ? 25.6 : 650));
  const k5Twelve = /(?<!\d)12\s*(?:F\s*)?[/／×x]\s*12R?(?!\d)/i;
  const k5TwentyFour = /(?<!\d)24\s*(?:F\s*)?[/／×x]\s*12R?(?!\d)/i;
  const k5Creeper = /爬行[挡档]|超低速[挡档]|\bcreeper\b/i;
  const k5CreepGear = /(?<![a-z0-9])(?:Hi|Lo)?\s*Cr[1-4]R?(?![a-z0-9])/i;
  const k5Creep = k5Table && (k5Creeper.test(configurationText) || k5CreepGear.test(configurationText)) &&
    !/(?:常规|普通|标准)[挡档]/.test(configurationText) && !deniedOption(k5Creeper) &&
    (!k5Creeper.test(configurationText) || equipmentMentioned(configurationText, k5Creeper));
  const k5Standard = k5Table && !k5Creeper.test(configurationText) && !k5CreepGear.test(configurationText);
  const k5Transmission = (expected: RegExp, other: RegExp) => k5Table &&
    equipmentMentioned(configurationText, expected) && !deniedOption(expected) && !other.test(configurationText);
  const deereG8Hst = /\bHST\b|静液压(?:变速箱|传动)/i;
  const deereG8Prt = /\b(?:PRT|PowrReverser)\b/i;
  const deereG8Handbook = manualNumbers.includes('OMLVU34111');
  const deereG8Cab = /\bcab\b|驾驶室/i;
  const deereG8Oos = /\bOOS\b|开放式(?:操作台|驾驶台)|开放驾驶平台|敞开式驾驶台/i;
  const k5Cab = k5 && configurations.includes('CAB') && !deereG8Oos.test(configurationText) &&
    !deniedOption(deereG8Cab) && !/\bROPS\b/i.test(configurationText);
  const k5Oos = k5 && equipmentMentioned(configurationText, deereG8Oos) &&
    !configurations.includes('CAB') && !deniedOption(deereG8Oos);
  const k5Tires = k5 ? [...configurationText.matchAll(
    /(?<![\d.])(?:\d{1,2}\.\d(?:\/\d{2})?[-R]\d{2}|\d{3}\/\d{2}\/?R\d{2})(?![\d.])/gi)].map(match => match[0]) : [];
  // These dimensions start at the rear axle centreline and assume standard tires.
  const k5StandardTires = k5 && !/(?:非|不是|没有|不用|改装|改用|加宽|更换了|不确定是否|并非|未确认)(?:原厂|标配|标准|原配)?(?:轮胎|胎)/.test(configurationText) &&
    (/(?:标准|标配|原配)(?:轮胎|胎)/.test(configurationText) ||
      k5Tires.includes('9.5-16') && k5Tires.includes('14.9-24')) &&
    k5Tires.every(tire => tire === '9.5-16' || tire === '14.9-24');
  // The restricted front-axle mass row is not the general 4WD axle rating.
  const k5FrontLoad = k5 && !driveConfigurations.includes('2WD') && k5Tires.length > 0 && k5Tires.every(tire => tire === '10.5/80-18') &&
    !/(?:不是|并非|不确定|不清楚|超过|大于|低于|高于|否定|未确认)/.test(configurationText) &&
    /最大轮距\s*(?:为|是)?\s*1200\s*(?:毫米|mm)/i.test(configurationText) &&
    /(?<![\d.])8\s*(?:公里\s*[/／]\s*小时|km\s*[/／]\s*h|kmph)/i.test(configurationText) &&
    [...configurationText.matchAll(/([\d.]+)\s*(毫米|mm|公里\s*[/／]\s*小时|km\s*[/／]\s*h|kmph)/gi)]
      .every(([, value, unit]) => value === (/^(?:毫米|mm)$/i.test(unit) ? '1200' : '8'));
  const deereInstalledAccessory = (option: RegExp) => brand === '约翰迪尔' &&
    equipmentMentioned(configurationText, option) && !deniedOption(option) &&
    new RegExp('(?:已确认(?:配备|装有)?|已(?:经)?(?:安装|装有|配备|选装)|实机(?:带有|装有|配有)|\\bequipped with)\\s*(?:' + option.source + ')', 'i').test(configurationText);
  const kubotaMechanical = /机械(?:换挡|换档|传动|变速(?:器|箱)?|档|挡|两驱|四驱)|\bgear[ -](?:drive|transmission)\b/i;
  const kubotaHydrostatic = /静液压(?:变速|传动)|\bHST\b|\bhydrostatic(?: transmission)?\b/i;
  const openPlatform = /(?:有脚踏板的)?踏板平台|脚踏平台|台阶式(?:开放)?平台|(?:开放|敞开)平台|\bopen[ -]platform\b/i;
  const uncertainOpenPlatform = new RegExp(
    '(?:不确定|不清楚|未确认|待确认|无法确认|未核对|尚未核实|可能|假设|是否|有无)[^，,。！？?；;]{0,12}(?:' +
    openPlatform.source + '|(?:没有|没装|未装|不带|无)(?:封闭式)?驾驶室)', 'i');
  const cabStructure = /(?:带|配有|装有|有)\s*(?:封闭式)?驾驶室|驾驶室(?:型|版|款)|\bcab(?:[ -]equipped|[ -]model)\b/i;
  const uncertainCab = /(?:不确定|不清楚|未确认|待确认|无法确认|未核对|尚未核实)\s*(?:是否|是不是|有无)?\s*(?:实车|实机)?\s*(?:是|带|配有|装有|有)?\s*(?:封闭式)?驾驶室/i;
  const dryAirFilter = /干式(?:的)?(?:空气滤清器|空气滤芯|空滤|滤芯|主滤芯)|\bdry(?:-type)? air filter\b/i;
  const oilBathAirFilter = /油浴(?:式)?(?:的)?(?:空气滤清器|空气滤芯|空滤|滤芯)|\boil[ -]bath air filter\b/i;
  const uncertainAirFilter = /(?:未确认|没有确认|未核对|不确定|不清楚|假设|可能|需要确认)\s*(?:是否是|是不是|是否|是)?\s*(?:干式|油浴)|\b(?:possibly|uncertain if|not sure if)\b.{0,25}\b(?:dry|oil[ -]bath) air filter/i;
  const matchingAirFilter = (selected: RegExp, other: RegExp) => brand === '麦赛福格森' &&
    !uncertainAirFilter.test(configurationText) && !other.test(configurationText) &&
    equipmentMentioned(configurationText, selected) && !deniedOption(selected);
  const singleClutch = /单(?:级|片)?(?:\s*(?:305|330)\s*(?:mm|毫米))?(?:主)?离合(?:器)?|\bsingle clutch\b/i;
  const dualClutch = /双(?:级|片)?(?:\s*(?:305|330)\s*(?:mm|毫米))?(?:主)?离合(?:器)?|\bdual clutch\b/i;
  const clutch305 = /(?<!\d)(?:305\s*(?:mm|毫米)|12\s*(?:in\b|英寸|寸))/i;
  const clutch330 = /(?<!\d)(?:330\s*(?:mm|毫米)|13\s*(?:in\b|英寸|寸))/i;
  const uncertainClutch = /(?:未确认|无法确认|不确定|不清楚|可能|假设)\s*(?:是否是|是不是|是|是否)?\s*(?:单双|单级|双级|单离合|双离合|305|330|12\s*(?:英寸|寸)|13\s*(?:英寸|寸))/.test(configurationText);
  const clutchScope = (selected: RegExp, other: RegExp) => brand === '麦赛福格森' &&
    !uncertainClutch && !other.test(configurationText) && equipmentMentioned(configurationText, selected) &&
    !deniedOption(selected);
  const sizedClutch = /离合|分离指|分离杠杆|\bclutch\b/i.test(configurationText);
  const twelveSpeed = /(?:十二|(?<!\d)12)\s*(?:挡|档|速)|\b12[ -]?speed\b/i;
  const eightSpeed = /(?:八|(?<!\d)8)\s*(?:挡|档|速)|\b8[ -]?speed\b/i;
  const alternateSpeed = /(?:八|十六|(?<!\d)(?:8|16))\s*(?:挡|档|速)|\b(?:8|16)[ -]?speed\b/i;
  const uncertainTransmission = /(?:未确认|无法确认|不确定|不清楚|可能|假设)\s*(?:是否是|是不是|是|是否)?\s*(?:十二|12)\s*(?:挡|档|速)/.test(configurationText);
  const nonSynchronized = /非同步|无同步器|\b(?:non[- ]?synchroni[sz]ed|unsynchroni[sz]ed)\b/i;
  const synchronized = /(?:八|(?<!\d)8)\s*[挡档速]\s*(?:机械)?同步|(?<!非|无|不)同步(?:式|型)?(?:器|变速(?:箱|器)?|传动)|\bZF\b/i;
  const uncertainMkI = /(?:未确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,12}(?:非同步|无同步器|八挡|8\s*(?:挡|档|速)|同步|ZF)/i.test(configurationText);
  const mkiEightSpeed = brand === '麦赛福格森' && equipmentMentioned(configurationText, eightSpeed) &&
    equipmentMentioned(configurationText, nonSynchronized) && !deniedOption(nonSynchronized) &&
    !uncertainMkI && !twelveSpeed.test(configurationText) && !synchronized.test(configurationText);
  const zfMkiEightSpeed = brand === '麦赛福格森' &&
    (equipmentMentioned(configurationText, eightSpeed) || equipmentMentioned(configurationText, /\bZF\s+MK\s*I\b/i)) &&
    equipmentMentioned(configurationText, synchronized) && !deniedOption(synchronized) &&
    !uncertainMkI && !twelveSpeed.test(configurationText) && !nonSynchronized.test(configurationText);
  const sixSpeedShuttle = /(?:(?:六|(?<!\d)6)\s*[挡档速]|(?<!\d)6\s*[×x]\s*6)\s*(?:的|带)?\s*机械(?:换向|梭式换向)|\b6[ -]?speed mechanical shuttle\b/i;
  const uncertainShuttle = /(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,12}机械(?:换向|梭式换向)/i;
  const mkii = /\bMK[ -]*(?:II|2)\b/i;
  const multiPower = /\bMulti[ \-‐‑–]?Power\b|多级动力换挡/i;
  const uncertainMultiPower = /(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设|不带|没有|未装|不配)[^，。！？]{0,12}(?:\bMulti[ \-‐‑–]?Power\b|多级动力换挡)/i;
  const l2501 = brand === '久保田' && models.some(model => archiveModelKey(model) === 'l2501');
  const standardRearAxle = /\bA\s*型后桥|后桥(?:是|为)\s*A\s*型|普通(?:型)?后桥|标准(?:型)?后桥|后桥(?:是|为)(?:普通|标准)(?:型)?|\bstandard[ -]rear[ -]axle\b/i;
  const heavyRearAxle = /\bB\s*型后桥|后桥(?:是|为)\s*B\s*型|加(?:强|重)(?:型)?后桥|重载(?:型)?后桥|后桥(?:是|为)(?:加强|加重|重载)(?:型)?|\bheavy[ -]duty[ -]rear[ -]axle\b/i;
  const uncertainRearAxle = /(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,14}(?:后桥|\brear[ -]axle\b)/i;
  const rearAxleOption = (option: RegExp, other: RegExp, catalogModels: RegExp) =>
    brand === '麦赛福格森' && !uncertainRearAxle.test(configurationText) && !other.test(configurationText) &&
    !deniedOption(option) && (equipmentMentioned(configurationText, option) ||
      models.length === 1 && catalogModels.test(archiveModelKey(models[0])));
  const j5AirTrailer = /(?:拖车|挂车)(?:的)?气(?:压)?制动|气(?:压)?制动挂车|\bair trailer brakes?\b/i;
  const mfHydraulicTrailerBrake = /(?:液压(?:拖车|挂车)|(?:拖车|挂车)(?:的)?液压)(?:制动|刹车)|(?:拖车|挂车)(?:的)?制动分配阀|\b(?:hydraulic trailer brake|trailer brake valve)\b/i;
  const uncertainMfTrailerBrake = /(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,12}(?:拖车|挂车|\btrailer brake)/i;
  const liftAssistCylinder = /(?:液压)?辅助提升(?:油)?缸|(?:液压)?提升助力(?:油)?缸|\blift[ -]assist (?:hydraulic )?cylinder\b/i;
  const uncertainLiftAssist = new RegExp(
    '(?:未确认|没确认|没有确认|无法确认|不确定|不清楚|可能|假设|有无|是否|(?:没有|未)(?:装有|配有|带有)|\\b(?:possibly|uncertain if|not sure if)\\b)[^，,。！？?.；;]{0,16}(?:' +
    liftAssistCylinder.source + ')', 'i');
  const confirmedLiftAssist = new RegExp(
    '(?:装有|配有|配备|带有|实装|已安装|原装|\\bequipped with (?:a |the )?)(?:原厂|原装|该)?\\s*(?:' +
    liftAssistCylinder.source + ')', 'i');
  const mfBrakeSerial = explicitMachineSerial(documentQuery, 'V\\d{5}');
  const concentricBrake = /同心式(?:制动)?|\bTL(?:398|399|400|401|408)\b/i;
  const tangentialBrake = /切向式(?:制动)?|\bTL(?:108[23457]|110[567]|1114|1162|947\/1)\b/i;
  const uncertainMfBrakes = /(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,12}(?:同心式|切向式|制动型式|刹车型式)/i;
  const mfBrakeOption = (name: RegExp, other: RegExp, serialMatches: boolean) =>
    brand === '麦赛福格森' && !uncertainMfBrakes.test(configurationText) && !other.test(configurationText) &&
    !deniedOption(name) && (mfBrakeSerial ? serialMatches : equipmentMentioned(configurationText, name));
  const singleSpeedPto = /单(?:速|转速)\s*(?:(?:机械|独立)式?\s*)?(?:动力输出(?:轴)?|PTO)|\b(?:TL421|TL505|9A-\d+)\b|\bsingle[- ]speed PTO\b/i;
  const twoSpeedPto = /(?:双|两)(?:速|转速)\s*(?:(?:机械|独立)式?\s*)?(?:动力输出(?:轴)?|PTO)|\b(?:TL422|TL511|TL512|TL513|TL514|TL515|TL516|TL517|TL518|TL520|9B-\d+)\b|\btwo[- ]speed PTO\b/i;
  const groundSpeedPto = /(?:地速(?:式|型)?|随(?:行驶速度|车速)(?:成比例)?)(?:的)?\s*(?:动力输出|PTO)|\bground[- ]speed (?:PTO|power take[- ]off)\b/i;
  const singleGroundSpeedPto = new RegExp('单(?:速|转速)(?:\\s*540\\s*(?:r/min|rpm|转/分)?)?\\s*(?:' +
    groundSpeedPto.source + ')', 'i');
  const uncertainPtoSpeed = /(?:不确定|未确认|没确认|不清楚|可能|假设)[^，。！？]{0,14}(?:动力输出|PTO|单速|双速|两速)/i;
  const mfPtoScope = (selected: RegExp, other: RegExp) => brand === '麦赛福格森' &&
    !uncertainPtoSpeed.test(configurationText) && !other.test(configurationText) &&
    equipmentMentioned(configurationText, selected) && !deniedOption(selected);
  const mfSingleSpeedPto = mfPtoScope(singleSpeedPto, twoSpeedPto) ||
    mfPtoScope(singleGroundSpeedPto, twoSpeedPto);
  const mfTwoSpeedPto = mfPtoScope(twoSpeedPto, singleSpeedPto) && !singleGroundSpeedPto.test(configurationText);
  const mechanicalPto = /机械式?\s*(?:动力输出|PTO)|\bTL511\b|\b9B-06\b/i;
  const independentPto = /(?<!非)独立式?\s*(?:动力输出|PTO)|\bIPTO\b|\bTL52[0-8]\b|\b9B-07\b|\b9C-\d+\b/i;
  const uncertainPtoMechanism = /(?:不确定|未确认|没确认|不清楚|可能|假设)[^，。！？]{0,14}(?:机械式?|独立式?|IPTO|传动形式)/i;
  const mfTwoSpeedMechanism = (selected: RegExp, other: RegExp) => mfTwoSpeedPto &&
    !uncertainPtoMechanism.test(configurationText) && !other.test(configurationText) &&
    equipmentMentioned(configurationText, selected) && !deniedOption(selected);
  const mfIndependentPto = brand === '麦赛福格森' && !uncertainPtoMechanism.test(configurationText) &&
    !mechanicalPto.test(configurationText) && equipmentMentioned(configurationText, independentPto) &&
    !deniedOption(independentPto);
  const standardFlowPump = /标准流量(?:液压)?泵|\bstandard[ -]flow(?: hydraulic)? pump\b/i;
  const highFlowPump = /(?:大|高)流量(?:液压)?泵|\bhigh[ -]flow(?: hydraulic)? pump\b/i;
  const combinedFlow = /合流|合并流量|组合流量|\bcombined flow\b/i;
  const uncertainAuxiliaryFlow = /(?:未确认|没确认|没有确认|无法确认|不确定|不清楚|可能|假设|是否)[^，,。！？?；;]{0,18}(?:(?:标准|大|高)流量(?:液压)?泵|合流|合并流量|组合流量)|\b(?:possibly|uncertain if|not sure if)\b[^,.!?;]{0,36}(?:standard[ -]flow|high[ -]flow|combined flow)/i;
  const matchingCombinedFlow = (pump: RegExp, other: RegExp) =>
    brand === '麦赛福格森' && equipmentMentioned(configurationText, combinedFlow) &&
    equipmentMentioned(configurationText, pump) && !other.test(configurationText) &&
    !uncertainAuxiliaryFlow.test(configurationText) && !deniedOption(pump);
  const mfAuxiliaryEquipment = (option: RegExp) => {
    if (brand !== '麦赛福格森' || !equipmentMentioned(configurationText, option) || deniedOption(option)) return false;
    const confirmed = new RegExp('(?:装有|实装|安装了|配有|配备了?|确有)\\s*(?:' + option.source +
      ')|\\bequipped with\\s+(?:a |the )?(?:' + option.source + ')', 'i');
    const uncertain = new RegExp('(?:不确定|未确认|没有确认|没确认|无法确认|尚未核实|不清楚|是否|有无|可能|假设|并非|不是|计划|想装|没|无|未装)[^，,。！？?；;]{0,24}(?:' +
      option.source + ')|\\b(?:unknown|unsure|whether|possibly|not|without|no)\\b[^,.!?;]{0,35}(?:' + option.source + ')', 'i');
    return confirmed.test(configurationText) && !uncertain.test(configurationText);
  };
  const cessnaAuxiliaryPump = /(?:\bCessna\b|塞斯纳)\s*(?:牌\s*)?辅助(?:液压)?泵|\bCessna auxiliary (?:hydraulic )?pump\b/i;
  const boschAuxiliaryPump = /(?:\bBosch\b|博世)\s*(?:牌\s*)?辅助(?:液压)?泵|\bBosch auxiliary (?:hydraulic )?pump\b/i;
  const sundstrandAuxiliaryPump = /\bSundstrand\b\s*(?:牌\s*)?辅助(?:液压)?泵|\bSundstrand auxiliary (?:hydraulic )?pump\b/i;
  const auxiliaryPumpMakes = [cessnaAuxiliaryPump, boschAuxiliaryPump, sundstrandAuxiliaryPump];
  const mfAuxiliaryPump = (selected: RegExp) => mfAuxiliaryEquipment(selected) &&
    !auxiliaryPumpMakes.some(maker => maker !== selected && maker.test(configurationText));
  const hitchEnd = {
    interchangeable: /(?:可换|可更换|互换)(?:式)?球头(?:下拉杆|下端)?|\binterchangeable hitch balls?\b/i,
    fixed: /固定(?:式)?(?:球头|下端)(?:下拉杆)?|\bfixed hitch ends?\b/i,
    hook: /(?:挂钩端|钩式)下拉杆|\bhook[ -]end lower links?\b/i,
    pivot: /(?:摆动|枢转|回转)端下拉杆|\bpivoting lower link ends?\b/i,
    telescopic: /伸缩端下拉杆|\btelescopic lower link ends?\b/i,
  };
  const installedHitchEnd = (part: RegExp) => mfAuxiliaryEquipment(part) &&
    !Object.values(hitchEnd).some(other => other !== part && other.test(configurationText));
  const mfHitchInterchangeable = installedHitchEnd(hitchEnd.interchangeable);
  const mfHitchFixed = installedHitchEnd(hitchEnd.fixed);
  const mfHitchHook = installedHitchEnd(hitchEnd.hook);
  const mfHitchPivot = installedHitchEnd(hitchEnd.pivot);
  const mfHitchTelescopic = installedHitchEnd(hitchEnd.telescopic);
  const mfHitchLowProfile = /低矮车身|低轮廓车身|\blow[ -]profile tractor\b/i;
  const mfHitchStandardBody = /标准车身|标准型整机|\bstandard[ -]profile tractor\b/i;
  const mfHitchStandard = /标准悬挂|\bstandard hitch\b/i;
  const mfHitchHigh = /高载悬挂|高提升能力悬挂|\bhigh[ -]capacity hitch\b/i;
  const uncertainHitchType = /(?:未确认|不是|并非|不确定|是否|不清楚|可能|假设)[^，,。！？?；;]{0,16}(?:标准悬挂|高载悬挂|标准车身|低矮车身|低轮廓车身|辅助提升(?:油)?缸)|\b(?:unknown|unsure|whether|possibly)\b[^,.!?;]{0,26}(?:standard hitch|high[ -]capacity hitch|standard[ -]profile tractor|low[ -]profile tractor|lift[ -]assist cylinder)/i;
  const hitchTypeConfirmed = !uncertainHitchType.test(configurationText);
  const standardHitch = hitchTypeConfirmed && mfHitchStandard.test(configurationText) && !mfHitchHigh.test(configurationText);
  const highHitch = hitchTypeConfirmed && mfAuxiliaryEquipment(mfHitchHigh) && !mfHitchStandard.test(configurationText);
  const standardProfile = hitchTypeConfirmed && mfHitchStandardBody.test(configurationText) && !mfHitchLowProfile.test(configurationText);
  const lowProfile = hitchTypeConfirmed && mfHitchLowProfile.test(configurationText) && !mfHitchStandardBody.test(configurationText);
  const missingLiftAssist = new RegExp('(?:没有|无|未装|没装|不带)\\s*(?:' + liftAssistCylinder.source + ')', 'i');
  const oneLiftAssist = /一(?:个|支|只|根)(?:液压)?(?:辅助提升|提升助力)(?:油)?缸|\bsingle lift[ -]assist cylinder\b/i;
  const twoLiftAssist = /(?:两|二|2)(?:个|支|只|根)(?:液压)?(?:辅助提升|提升助力)(?:油)?缸|双辅助提升(?:油)?缸|\btwo lift[ -]assist cylinders\b/i;
  const noHitchAssist = hitchTypeConfirmed && missingLiftAssist.test(configurationText) && !oneLiftAssist.test(configurationText) && !twoLiftAssist.test(configurationText);
  const singleHitchAssist = mfAuxiliaryEquipment(oneLiftAssist) && !twoLiftAssist.test(configurationText) && !missingLiftAssist.test(configurationText);
  const doubleHitchAssist = mfAuxiliaryEquipment(twoLiftAssist) && !oneLiftAssist.test(configurationText) && !missingLiftAssist.test(configurationText);
  const drawbar = {
    swinging: /(?:(?:普通|加强|重载)型)?摆动牵引杆|\b(?:(?:heavy|standard)[ -]duty )?swinging drawbar\b/i,
    hook: /伸缩牵引杆(?:的)?挂钩|\btelescopic drawbar hook\b/i,
    clevis: /伸缩牵引杆(?:的)?叉耳|\btelescopic drawbar clevis\b/i,
    automatic: /(?:(?:普通|加强|重载)(?:作业)?型)?自动(?:牵引)?挂钩|\b(?:(?:heavy|standard)[ -]duty )?automatic pick[ -]up hitch\b/i,
  };
  const installedDrawbar = (part: RegExp) => mfAuxiliaryEquipment(part) &&
    !Object.values(drawbar).some(other => other !== part && other.test(configurationText));
  const mfGroundSpeed540Pto = mfSingleSpeedPto && !uncertainPtoMechanism.test(configurationText) &&
    !independentPto.test(configurationText) && !deniedOption(groundSpeedPto) &&
    equipmentMentioned(configurationText, groundSpeedPto);
  const mfMechanicalCover = !independentPto.test(configurationText) && (mfSingleSpeedPto ||
    mfTwoSpeedMechanism(mechanicalPto, independentPto) ||
    brand === '麦赛福格森' && /\bTL510\b/i.test(configurationText) && !uncertainPtoMechanism.test(configurationText));
  const twoWheelDrive = /\b2wd\b|两驱|二驱|两轮驱动|二轮驱动/i;
  const fourWheelDrive = /\b4wd\b|四驱|四轮驱动/i;
  const pressedFrontWheel = /冲压(?:式|成形)?(?:的)?(?:车轮)?轮盘|冲压轮辐盘|\bpressed (?:wheel )?disc\b/i;
  const flatFrontWheel = /平(?:式|型|面)?(?:的)?(?:车轮)?轮盘|平轮辐盘|\bflat (?:wheel )?disc\b/i;
  const standardRearWheel = /标准(?:式|型)?(?:的)?后(?:车)?轮|普通(?:式|型)?(?:的)?后(?:车)?轮|\bstandard rear wheels?\b/i;
  const pavtRearWheel = /\bPAVT\b/i;
  const uncertainWheel = /(?:不确定|未确认|没确认|无法确认|不清楚|可能|假设)[^，。！？]{0,14}(?:轮盘|前轮|后轮|轮辐盘|两驱|四驱|[24]WD|PAVT)/i;
  const mfWheelOption = (selected: RegExp, other: RegExp, text = configurationText) => brand === '麦赛福格森' &&
    !uncertainWheel.test(text) && !other.test(text) &&
    equipmentMentioned(text, selected) && !deniedOption(selected);
  const mfTwoWheelDrive = mfWheelOption(twoWheelDrive, fourWheelDrive);
  const mfFourWheelDrive = mfWheelOption(fourWheelDrive, twoWheelDrive);
  const withoutAuxiliaryHydraulics = /(?:无|没有(?:安装|配备|装|配)?|(?:未|没|不)(?:安装|配备|配有|装有|带有|配|装|带))\s*辅助液压|辅助液压(?:系统)?(?:已|已经)?(?:拆除|拆下)|\b(?:without|no|not equipped with)\s+auxiliary hydraulics?\b/i;
  const withAuxiliaryHydraulics = /(?:有|带|配|配置|配备|安装)\s*辅助液压|\bwith\s+auxiliary hydraulics?\b/i;
  // An immediate "no auxiliary hydraulics" qualifies the hydraulic equipment, not the driven axle.
  const steeringDriveText = configurationText.replaceAll(new RegExp(withoutAuxiliaryHydraulics, 'gi'), ' ');
  const auxiliaryPresent = withAuxiliaryHydraulics.test(steeringDriveText);
  const auxiliaryAbsent = withoutAuxiliaryHydraulics.test(configurationText);
  const auxiliaryUncertain = /(?:不确定|未确认|没确认|无法确认|不清楚|是否|有无|可能|假设|并非|不是|准备|计划|想)[^，,。！？?；;]{0,16}辅助液压|\b(?:unknown|unsure|whether|possibly)\b[^,.!?;]{0,40}\bauxiliary hydraulics?\b/i;
  const mfAuxiliarySteering = mfWheelOption(fourWheelDrive, twoWheelDrive, steeringDriveText) &&
    !auxiliaryUncertain.test(configurationText) &&
    auxiliaryPresent !== auxiliaryAbsent;
  const combinedSteering = /转向泵\s*(?:与|和|及)\s*(?:储)?油箱\s*(?:一体|组合|集成)|\bcombined steering pump and (?:oil )?reservoir\b/i;
  const separateSteering = /转向泵\s*(?:与|和|及)\s*(?:储)?油箱\s*(?:分开|分体|分置)|转向(?:泵)?\s*(?:与|和|及)\s*辅助(?:泵|液压)?(?:的)?双泵|\b(?:separate steering pump and (?:oil )?reservoir|dual steering and auxiliary pumps)\b/i;
  const uncertainCombinedSteering = /(?:不确定|未确认|没确认|无法确认|尚未核实|不清楚|可能|假设|是否|并非|不是)[^，,。！？?；;]{0,22}转向泵\s*(?:与|和|及)\s*(?:储)?油箱|\b(?:unknown|unsure|whether|possibly|not)\b[^,.!?;]{0,35}\bcombined steering pump\b/i;
  const sundstrand = /\bSundstrand\b/i;
  const bendix = /\b(?:Bendix|Hydraquip)\b/i;
  const uncertainSteeringPump = /(?:不确定|未确认|没有确认|没确认|无法确认|尚未核实|不清楚|可能|假设|是否|并非|不是)[^，,。！？?；;]{0,24}\b(?:Sundstrand|Bendix|Hydraquip)\b|\b(?:possibly|whether|unsure|unknown|not)\b[^,.!?;]{0,35}\b(?:Sundstrand|Bendix|Hydraquip)\b/i;
  const steeringPumpMaker = (selected: RegExp, alternative: RegExp) => brand === '麦赛福格森' &&
    /转向(?:油)?泵|\b11A-1[456]\b|\bTL(?:1149|1151)\b|\bsteering pump\b/i.test(configurationText) &&
    !separateSteering.test(configurationText) && !uncertainSteeringPump.test(configurationText) &&
    equipmentMentioned(configurationText, selected) && !deniedOption(selected) && !alternative.test(configurationText);
  const autolock = /\bautolock\b/i;
  const hydralock = /\bhydralock\b|前桥液压差速锁/i;
  const standardFrontDifferential = /普通(?:型|式)?前(?:桥)?差速器|标准(?:型|式)?前(?:桥)?差速器|\bstandard front differential\b/i;
  const uncertainFrontDifferential = /(?:不确定|未确认|没确认|无法确认|不清楚|可能|假设)[^，。！？]{0,16}(?:差速器|差速锁|Autolock|Hydralock)/i;
  const mfHydralockSerial = explicitMachineSerial(documentQuery, 'N\\d{5}');
  const mfFrontDifferential = (selected: RegExp, other: RegExp) => mfFourWheelDrive &&
    !uncertainFrontDifferential.test(configurationText) && !standardFrontDifferential.test(configurationText) &&
    !other.test(configurationText) && equipmentMentioned(configurationText, selected) && !deniedOption(selected);
  const mfCab = brand === '麦赛福格森' && configurations.includes('CAB') && !configurations.includes('ROPS') &&
    equipmentMentioned(configurationText, cabStructure) && !deniedOption(cabStructure) &&
    !uncertainCab.test(configurationText) && !openPlatform.test(configurationText);
  const mfOpenPlatform = brand === '麦赛福格森' && !configurations.includes('CAB') &&
    !uncertainOpenPlatform.test(configurationText) &&
    !/(?:装有|带有|配有|实装)\s*(?:封闭式)?驾驶室/i.test(configurationText) &&
    (cabExcluded || equipmentMentioned(configurationText, openPlatform) && !deniedOption(openPlatform));
  // The fuse tables have their own harness serial break. A regional manual
  // or a document's printed serial range cannot establish the installed loom.
  const mfElectricalSerial = brand === '麦赛福格森' ? explicitMachineSerial(documentQuery, 'V\\d{5}') : undefined;
  const mfEarlyElectrical = Boolean(mfElectricalSerial && mfElectricalSerial <= 'V52267');
  const globalElectricalLoom = /(?:全球|国际)(?:版)?(?:配线|线束)|\b(?:worldwide|global) (?:wiring|loom|harness)\b/i;
  const northAmericanElectricalLoom = /北美(?:版)?(?:配线|线束)|\bNorth American (?:wiring|loom|harness)\b/i;
  const globalElectrical = mfAuxiliaryEquipment(globalElectricalLoom) && !northAmericanElectricalLoom.test(configurationText);
  const northAmericanElectrical = mfAuxiliaryEquipment(northAmericanElectricalLoom) && !globalElectricalLoom.test(configurationText);
  const threeCylinderElectricalEngine = /(?:三|3)\s*缸发动机|\b3[ -]cylinder engine\b/i;
  const fourCylinderElectricalEngine = /(?:四|4)\s*缸发动机|\b4[ -]cylinder engine\b/i;
  const sixCylinderElectricalEngine = /(?:六|6)\s*缸发动机|\b6[ -]cylinder engine\b/i;
  const electricalEngineVariants = [threeCylinderElectricalEngine, fourCylinderElectricalEngine, sixCylinderElectricalEngine];
  const installedElectricalEngine = (engine: RegExp) => mfAuxiliaryEquipment(engine) &&
    !electricalEngineVariants.some(other => other !== engine && other.test(configurationText));
  const mfThreeCylinder = installedElectricalEngine(threeCylinderElectricalEngine);
  const mfFourCylinder = installedElectricalEngine(fourCylinderElectricalEngine);
  const mfSixCylinder = installedElectricalEngine(sixCylinderElectricalEngine);
  const mfLateElectrical = Boolean(mfElectricalSerial && mfElectricalSerial >= 'V52268');
  const explicitEarlyLegend = /(?:早期|改型前)(?:的)?(?:(?:配线|线路|电路)图(?:图)?例|图例|线色|线码)|(?:图|Figure)\s*[6-8](?![0-9])|\bTL72[7-9]\b/i.test(documentQuery);
  const explicitLateLegend = /(?:后期|改型后)(?:的)?(?:(?:配线|线路|电路)图(?:图)?例|图例|线色|线码)|(?:图|Figure)\s*(?:9|1[0-2])(?![0-9])|\bTL11(?:17|18|19|20)\b/i.test(documentQuery);
  const mfEarlyWiringLegend = brand === '麦赛福格森' && (mfElectricalSerial ? mfEarlyElectrical : explicitEarlyLegend && !explicitLateLegend);
  const mfLateWiringLegend = brand === '麦赛福格森' && (mfElectricalSerial ? mfLateElectrical : explicitLateLegend && !explicitEarlyLegend);
  const mfInlineElectrical = globalElectrical || northAmericanElectrical && mfCab;
  const batteryCab = {
    black: /黑色(?:型)?驾驶室|\bblack cab\b/i,
    low: /(?:银色)?(?:低矮|低轮廓)(?:式|型)?驾驶室|\blow[ -]profile cab\b/i,
    hiline: /(?:高视野|HiLine)\s*驾驶室|\bhi[ -]?line cab\b/i,
  };
  const installedBatteryCab = (cab: RegExp) => !cabExcluded && !openPlatform.test(configurationText) &&
    mfAuxiliaryEquipment(cab) && !Object.values(batteryCab).some(other => other !== cab && other.test(configurationText));
  const mfBlackBatteryCab = installedBatteryCab(batteryCab.black);
  const mfLowBatteryCab = installedBatteryCab(batteryCab.low) && !northAmericanElectrical;
  const mfHilineBatteryCab = installedBatteryCab(batteryCab.hiline) && !northAmericanElectrical;
  const batteryCabSerial = brand === '麦赛福格森' ? explicitMachineSerial(documentQuery, 'N\\d{5}') : undefined;
  const climateUse = '(?:实车|实机|本机)(?:实际)?(?:用于|在|使用于|作业于)\\s*';
  const coldClimate = '(?:寒冷|低温)(?:气候|地区)';
  const temperateClimate = '(?:温和|温带)(?:气候|地区)';
  const actualClimate = (climate: string, incompatible: string) =>
    new RegExp('(?:^|[，,。；;])\\s*' + climateUse + climate).test(configurationText) &&
    !new RegExp(incompatible).test(configurationText);
  const mfColdClimate = actualClimate(coldClimate, temperateClimate);
  const mfTemperateClimate = actualClimate(temperateClimate, coldClimate);
  const optionSignals: [ServiceOption, boolean][] = [
    ['deere_1_family_beacon', deereInstalledAccessory(/旋转警示灯|旋转警灯|beacon light/i)],
    ['deere_1_family_cruise', deereInstalledAccessory(/巡航(?:控制)?|cruise control/i)],
    ['mf300_single_clutch', clutchScope(singleClutch, dualClutch)],
    ['mf300_dual_clutch', clutchScope(dualClutch, singleClutch)],
    ['mf300_clutch_305', sizedClutch && clutchScope(clutch305, clutch330)],
    ['mf300_clutch_330', sizedClutch && clutchScope(clutch330, clutch305)],
    ['mf300_single_clutch_305', clutchScope(singleClutch, dualClutch) && clutchScope(clutch305, clutch330)],
    ['mf300_mki_8_speed', mkiEightSpeed],
    ['mf300_mki_8_speed_dual_clutch', mkiEightSpeed && clutchScope(dualClutch, singleClutch)],
    ['mf300_zf_mki_8_speed', zfMkiEightSpeed],
    ['mf300_mki_8_speed_either', mkiEightSpeed || zfMkiEightSpeed],
    ['mf300_6_speed_mechanical_shuttle', brand === '麦赛福格森' &&
      equipmentMentioned(configurationText, sixSpeedShuttle) && !uncertainShuttle.test(configurationText) &&
      !deniedOption(sixSpeedShuttle) && !alternateSpeed.test(configurationText) && !twelveSpeed.test(configurationText)],
    ['mf300_mkii_12_speed', brand === '麦赛福格森' && equipmentMentioned(configurationText, twelveSpeed) &&
      equipmentMentioned(configurationText, mkii) && !uncertainTransmission && !alternateSpeed.test(configurationText) &&
      !sixSpeedShuttle.test(configurationText) && !multiPower.test(configurationText) && !deniedOption(mkii) &&
      !/(?:未确认|无法确认|不确定|不清楚|可能|假设)[^，。！？]{0,14}\bMK[ -]*(?:II|2)\b/i.test(configurationText)],
    ['mf300_mkii_12_multi_power', brand === '麦赛福格森' && equipmentMentioned(configurationText, twelveSpeed) &&
      equipmentMentioned(configurationText, multiPower) && !uncertainTransmission && !uncertainMultiPower.test(configurationText) &&
      !alternateSpeed.test(configurationText) && !sixSpeedShuttle.test(configurationText) &&
      !deniedOption(twelveSpeed) && !deniedOption(multiPower) && !/\b7D-\d+\b/i.test(configurationText)],
    ['mf300_12_speed', brand === '麦赛福格森' && equipmentMentioned(configurationText, twelveSpeed) &&
      !uncertainTransmission && !alternateSpeed.test(configurationText) && !deniedOption(twelveSpeed)],
    ['mf300_rear_axle_standard', rearAxleOption(standardRearAxle, heavyRearAxle, /^mf(?:350|355|360|365|375|383)$/)],
    ['mf300_rear_axle_heavy', rearAxleOption(heavyRearAxle, standardRearAxle, /^mf(?:398|399)$/)],
    ['mf300_front_wheel_2wd', mfTwoWheelDrive],
    ['mf300_front_wheel_4wd', mfFourWheelDrive],
    ['mf300_steering_without_auxiliary_hydraulics', mfAuxiliarySteering && auxiliaryAbsent],
    ['mf300_steering_with_auxiliary_hydraulics', mfAuxiliarySteering && auxiliaryPresent],
    ['mf300_steering_combined_pump_reservoir', brand === '麦赛福格森' &&
      equipmentMentioned(configurationText, combinedSteering) && !deniedOption(combinedSteering) &&
      !separateSteering.test(configurationText) && !uncertainCombinedSteering.test(configurationText)],
    ['mf300_steering_sundstrand', steeringPumpMaker(sundstrand, bendix)],
    ['mf300_steering_bendix', steeringPumpMaker(bendix, sundstrand)],
    ['mf300_front_autolock', mfFrontDifferential(autolock, hydralock)],
    ['mf300_front_hydralock', mfFrontDifferential(hydralock, autolock) &&
      (!mfHydralockSerial || mfHydralockSerial >= 'N04464')],
    ['mf300_pressed_front_wheel_disc', mfTwoWheelDrive && mfWheelOption(pressedFrontWheel, flatFrontWheel)],
    ['mf300_flat_front_wheel_disc', mfTwoWheelDrive && mfWheelOption(flatFrontWheel, pressedFrontWheel)],
    ['mf300_standard_rear_wheels', mfWheelOption(standardRearWheel, pavtRearWheel)],
    ['mf300_pavt_rear_wheels', brand === '麦赛福格森' &&
      equipmentMentioned(configurationText, /\bPAVT\b/i) &&
      !/(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设|不带|没有|未装|不是|并非|非)[^，。！？]{0,10}\bPAVT\b/i.test(configurationText)],
    ['mf300_hydraulic_trailer_brake', brand === '麦赛福格森' && equipmentMentioned(configurationText, mfHydraulicTrailerBrake) &&
      !airBrakeMention && !uncertainMfTrailerBrake.test(configurationText) && !deniedOption(mfHydraulicTrailerBrake)],
    ['mf300_lift_assist_cylinder', brand === '麦赛福格森' && confirmedLiftAssist.test(configurationText) &&
      !uncertainLiftAssist.test(configurationText) && equipmentMentioned(configurationText, liftAssistCylinder) &&
      !deniedOption(liftAssistCylinder)],
    ['mf300_concentric_brakes', mfBrakeOption(concentricBrake, tangentialBrake, (mfBrakeSerial ?? '') <= 'V39465')],
    ['mf300_tangential_brakes', mfBrakeOption(tangentialBrake, concentricBrake, (mfBrakeSerial ?? '') >= 'V39466')],
    ['mf300_single_speed_pto', mfSingleSpeedPto],
    ['mf300_ground_speed_540_pto', mfGroundSpeed540Pto],
    ['mf300_auxiliary_standard_pump_combined_flow', mfSingleSpeedPto && matchingCombinedFlow(standardFlowPump, highFlowPump)],
    ['mf300_auxiliary_high_pump_combined_flow', mfTwoSpeedPto && matchingCombinedFlow(highFlowPump, standardFlowPump)],
    ['mf300_multi_power_solenoid', mfAuxiliaryEquipment(/(?:Multi[- ]?Power\s*电磁阀|\bMulti[- ]?Power solenoid\b)/i)],
    ['mf300_auxiliary_distributor_detent', mfAuxiliaryEquipment(/(?:带(?:定位)?锁止的?(?:辅助液压)?分配阀|\b(?:auxiliary )?distributor with detent\b)/i)],
    ['mf300_auxiliary_cold_start_valve', mfAuxiliaryEquipment(/(?:外置(?:式)?辅助(?:液压)?泵?冷[启起]动阀|辅助(?:液压)?泵?外置(?:式)?冷[启起]动阀|\bexternal auxiliary (?:pump )?cold[ -]start valve\b)/i) && !/(?:内置|集成)(?:式)?(?:辅助(?:液压)?泵?)?冷[启起]动阀|\binternal auxiliary (?:pump )?cold[ -]start valve\b/i.test(configurationText)],
    ['mf300_auxiliary_cessna_pump', mfAuxiliaryPump(cessnaAuxiliaryPump)],
    ['mf300_auxiliary_bosch_pump', mfAuxiliaryPump(boschAuxiliaryPump)],
    ['mf300_auxiliary_sundstrand_pump', mfAuxiliaryPump(sundstrandAuxiliaryPump)],
    ['mf300_auxiliary_combined_flow', mfAuxiliaryEquipment(/(?:(?:辅助(?:液压)?)?合流(?:回路|液压回路|配置|系统)|\bauxiliary combined flow system\b)/i)],
    ['mf300_hitch_interchangeable_no_assist', mfHitchInterchangeable && noHitchAssist],
    ['mf300_hitch_interchangeable_one_assist', mfHitchInterchangeable && singleHitchAssist],
    ['mf300_hitch_fixed_or_hook_no_assist', (mfHitchFixed || mfHitchHook) && noHitchAssist],
    ['mf300_hitch_fixed_or_hook_one_assist', (mfHitchFixed || mfHitchHook) && singleHitchAssist],
    ['mf300_hitch_hook_two_assist', mfHitchHook && highHitch && doubleHitchAssist],
    ['mf300_hitch_interchangeable_standard', mfHitchInterchangeable && standardProfile && standardHitch],
    ['mf300_hitch_fixed_standard', mfHitchFixed && standardProfile && standardHitch],
    ['mf300_hitch_hook_standard', mfHitchHook && standardProfile && standardHitch],
    ['mf300_hitch_pivot_end', mfHitchPivot],
    ['mf300_hitch_pivot_standard', mfHitchPivot && standardProfile],
    ['mf300_hitch_pivot_low', mfHitchPivot && lowProfile],
    ['mf300_hitch_telescopic_end', mfHitchTelescopic && standardProfile],
    ['mf300_hitch_fixed_high', mfHitchFixed && highHitch],
    ['mf300_hitch_hook_high', mfHitchHook && highHitch],
    ['mf300_drawbar_swinging', installedDrawbar(drawbar.swinging)],
    ['mf300_drawbar_telescopic_hook', installedDrawbar(drawbar.hook)],
    ['mf300_drawbar_telescopic_clevis', installedDrawbar(drawbar.clevis)],
    ['mf300_drawbar_auto_hook', installedDrawbar(drawbar.automatic)],
    ['mf300_open_drawbar_auto_hook', mfOpenPlatform && installedDrawbar(drawbar.automatic)],
    ['mf300_cab_tow_hook', mfCab && mfAuxiliaryEquipment(/牵引挂钩|\bdrawbar hook\b/i)],
    ['mf300_drawbar_swinging_heavy', mfAuxiliaryEquipment(/(?:加强|重载)型摆动牵引杆|\bheavy[ -]duty swinging drawbar\b/i) && !/普通(?:型)?摆动牵引杆/i.test(configurationText)],
    ['mf300_drawbar_auto_hook_normal', mfAuxiliaryEquipment(/普通(?:作业)?型自动(?:牵引)?挂钩|\bstandard[ -]duty automatic pick[ -]up hitch\b/i) && !/加强(?:作业)?型自动(?:牵引)?挂钩|重载(?:作业)?型自动(?:牵引)?挂钩/i.test(configurationText)],
    ['mf300_electrical_3_4_cylinder', mfThreeCylinder || mfFourCylinder],
    ['mf300_electrical_6_cylinder', mfSixCylinder],
    ['mf300_electrical_early', mfEarlyElectrical],
    ['mf300_electrical_early_cab', mfEarlyElectrical && mfCab],
    ['mf300_electrical_early_platform', mfEarlyElectrical && mfOpenPlatform],
    ['mf300_fuse_early_global', mfEarlyElectrical && globalElectrical],
    ['mf300_fuse_early_global_cab', mfEarlyElectrical && globalElectrical && mfCab],
    ['mf300_fuse_early_na', mfEarlyElectrical && northAmericanElectrical],
    ['mf300_electrical_3_cylinder', mfThreeCylinder],
    ['mf300_electrical_4_6_cylinder', mfFourCylinder || mfSixCylinder],
    ['mf300_electrical_global', globalElectrical],
    ['mf300_electrical_na', northAmericanElectrical],
    ['mf300_electrical_inline', mfInlineElectrical],
    ['mf300_fuse_late_main_common', mfLateElectrical && mfInlineElectrical],
    ['mf300_fuse_late_na_platform', mfLateElectrical && northAmericanElectrical && mfOpenPlatform],
    ['mf300_fuse_late_global_cab', mfLateElectrical && globalElectrical && mfCab],
    ['mf300_fuse_late_na_cab', mfLateElectrical && northAmericanElectrical && mfCab],
    ['mf300_battery_original_platform_or_black_cab', !northAmericanElectrical && (mfOpenPlatform ||
      Boolean(mfBlackBatteryCab && batteryCabSerial && batteryCabSerial <= 'N12069'))],
    ['mf300_battery_low_cold', mfLowBatteryCab && mfColdClimate],
    ['mf300_battery_low_silver_temperate', mfLowBatteryCab && mfTemperateClimate &&
      mfAuxiliaryEquipment(/银色(?:型)?(?:低矮|低轮廓)(?:式|型)?驾驶室|\bsilver low[ -]profile cab\b/i) &&
      Boolean(batteryCabSerial && batteryCabSerial >= 'N12070')],
    ['mf300_battery_hiline_temperate', mfHilineBatteryCab && mfTemperateClimate && Boolean(batteryCabSerial && batteryCabSerial >= 'N11006')],
    ['mf300_battery_low_temperate', mfLowBatteryCab && mfTemperateClimate],
    ['mf300_battery_low_temperate_or_cold', mfLowBatteryCab && (mfTemperateClimate || mfColdClimate)],
    ['mf300_battery_hiline_temperate_or_cold', mfHilineBatteryCab && (mfTemperateClimate || mfColdClimate)],
    ['mf300_fuse_early_na_cab', mfEarlyElectrical && northAmericanElectrical && mfCab],
    ['mf300_wiring_legend_early', mfEarlyWiringLegend],
    ['mf300_wiring_legend_late', mfLateWiringLegend],
    ['mf300_two_speed_pto', mfTwoSpeedPto],
    ['mf300_either_speed_pto', mfSingleSpeedPto || mfTwoSpeedPto ||
      brand === '麦赛福格森' && /\bTL506\b/i.test(configurationText) && !uncertainPtoSpeed.test(configurationText)],
    ['mf300_two_speed_mechanical_pto', mfTwoSpeedMechanism(mechanicalPto, independentPto)],
    ['mf300_two_speed_independent_pto', mfTwoSpeedMechanism(independentPto, mechanicalPto)],
    ['mf300_independent_pto', mfIndependentPto],
    ['mf300_single_speed_independent_pto', mfIndependentPto && mfSingleSpeedPto],
    ['mf300_mechanical_pto_cover', mfMechanicalCover],
    ['mf300_dry_air_filter', matchingAirFilter(dryAirFilter, oilBathAirFilter)],
    ['mf300_oil_bath_air_filter', matchingAirFilter(oilBathAirFilter, dryAirFilter)],
    ['mf300_cab', mfCab],
    ['mf300_heated_cab', mfCab && mfAuxiliaryEquipment(/暖风(?:系统|装置|设备)?|\bcab heater\b/i)],
    ['open_platform', mfOpenPlatform],
    ['kubota_wsm_gear', l2501 && equipmentMentioned(configurationText, kubotaMechanical) && !deniedOption(kubotaMechanical) && !kubotaHydrostatic.test(configurationText)],
    ['kubota_wsm_hst', l2501 && equipmentMentioned(configurationText, kubotaHydrostatic) && !deniedOption(kubotaHydrostatic) && !kubotaMechanical.test(configurationText)],
    ['direct_drive', equipmentMentioned(configurationText, directDrive) && !autoQuad.test(configurationText) && !deniedOption(directDrive)],
    ['powrquad_plus', omar232114 && !incompatibleQuad && !autoQuad.test(configurationText) &&
      equipmentMentioned(configurationText, powrQuad) && !directDrive.test(configurationText) && !deniedOption(powrQuad)],
    ['autoquad_plus', !incompatibleQuad && !(omar232114 && powrQuad.test(configurationText)) &&
      equipmentMentioned(configurationText, autoQuad) && !directDrive.test(configurationText) && !deniedOption(autoQuad)],
    ['deere_j5_speed_cq', j5Speed?.kind === 'cq'],
    ['deere_j5_speed_cq40', j5Speed?.kind === 'cq' && j5Speed.rating === '40'],
    ['deere_j5_speed_cq50', j5Speed?.kind === 'cq' && j5Speed.rating === '50'],
    ['deere_j5_speed_e23', j5Speed?.kind === 'e23'],
    ['deere_j5_speed_e2340', j5Speed?.kind === 'e23' && j5Speed.rating === '40'],
    ['deere_j5_speed_e2350', j5Speed?.kind === 'e23' && j5Speed.rating === '50'],
    ['deere_j5_speed_iv40', j5Speed?.kind === 'iv' && j5Speed.rating === '40'],
    ['deere_j5_speed_iv50', j5Speed?.kind === 'iv' && j5Speed.rating === '50'],
    ['deere_j5_speed_iv', j5Speed?.kind === 'iv'],
    ['deere_j5_air_trailer', equipmentMentioned(configurationText, j5AirTrailer) && !deniedOption(j5AirTrailer) &&
      !noAirBrakes && !mfHydraulicTrailerBrake.test(configurationText) &&
      !/(?:未确认|没确认|无法确认|不确定|不清楚|可能|假设|是否|不详|不明)/.test(configurationText)],
    // J5 75-10 and 180-4 disagree on some axle options. Require the
    // installed axle and accept only a combination supported by both.
    ['deere_j5_tread_rigid', weightMfwd &&
      (models[0] === '7210r' && axleSeries[0] === '1150' ||
        /^7(?:230|250|270|290|310)r$/.test(models[0]) && axleSeries[0] === '1300')],
    ['deere_j5_tread_tls_plus', specifiedAxle && !axleSeries.length && !j5Mfwd.test(configurationText) &&
      equipmentMentioned(configurationText, /\bTLS\s*(?:Plus\b|\+)/i) && !deniedOption(j5Tls)],
    ['deere_j5_weight_pair_mfwd', weightMfwd &&
      (models[0] === '7210r' && axleSeries[0] === '1150' || models[0] === '7230r' && axleSeries[0] === '1300')],
    ['deere_j5_weight_mfwd', weightMfwd && axleSeries[0] === '1300' && /^7(?:250|270|290|310)r$/.test(models[0])],
    ['deere_j5_weight_tls', specifiedAxle && !axleSeries.length && !j5Mfwd.test(configurationText) &&
      equipmentMentioned(configurationText, j5Tls) && !deniedOption(j5Tls)],
    ['deere_j5_flanged', j5 && equipmentMentioned(configurationText, j5Flange) &&
      !deniedOption(j5Flange) && !/非法兰|非(?:法兰式)?车桥|齿条式车桥/.test(configurationText)],
    ['deere_j5_light_mfwd', j5 && equipmentMentioned(configurationText, j5Mfwd) &&
      !driveConfigurations.includes('2WD') && !deniedOption(j5Mfwd) && !j5Tls.test(configurationText)],
    ['deere_j5_heavy_tls', j5 && equipmentMentioned(configurationText, j5Tls) && !deniedOption(j5Tls) &&
      !driveConfigurations.includes('2WD') && !j5Mfwd.test(configurationText)],
    ['deere_j5_mfwd', j5 && equipmentMentioned(configurationText, j5Mfwd) &&
      !driveConfigurations.includes('2WD') && !deniedOption(j5Mfwd)],
    ['deere_j5_lighting_b', j5 && equipmentMentioned(configurationText, j5LightingB) &&
      !deniedOption(j5LightingB) && !/[AC-Z]\s*版(?:照明|灯光)|(?:照明|灯光)\s*[AC-Z]\s*版/i.test(configurationText)],
    ['deere_k5_cab', k5Cab],
    ['deere_k5_oos', k5Oos],
    ['deere_k5_standard_tires', k5StandardTires],
    ['deere_k5_cab_dimensions', k5StandardTires && k5Cab],
    ['deere_k5_oos_dimensions', k5StandardTires && k5Oos],
    ['deere_k5_front_load', k5FrontLoad],
    ['deere_k5_mfwd', k5 && equipmentMentioned(configurationText, /\bMFWD\b|机械前轮驱动/i) &&
      !driveConfigurations.includes('2WD') && !deniedOption(/\bMFWD\b|机械前轮驱动/i)],
    ['deere_k5_12_12', k5Standard && k5Transmission(k5Twelve, k5TwentyFour)],
    ['deere_k5_12_12_creeper', k5Creep && k5Transmission(k5Twelve, k5TwentyFour)],
    ['deere_k5_24_12', k5Standard && k5Transmission(k5TwentyFour, k5Twelve)],
    ['deere_k5_24_12_creeper', k5Creep && k5Transmission(k5TwentyFour, k5Twelve)],
    ['deere_l4_9f_3r', deereL4TravelTable && equipmentMentioned(configurationText, deereNineSpeed) &&
      !deniedOption(deereNineSpeed) && !deereEighteenSpeed.test(configurationText)],
    ['deere_l4_18f_6r', deereL4TravelTable && equipmentMentioned(configurationText, deereEighteenSpeed) &&
      !deniedOption(deereEighteenSpeed) && !deereNineSpeed.test(configurationText)],
    ['deere_g8_hst', deereG8Handbook && equipmentMentioned(configurationText, deereG8Hst) &&
      !deniedOption(deereG8Hst) && !deereG8Prt.test(configurationText)],
    ['deere_g8_prt', deereG8Handbook && equipmentMentioned(configurationText, deereG8Prt) &&
      !deniedOption(deereG8Prt) && !deereG8Hst.test(configurationText)],
    ['deere_g8_cab', deereG8Handbook && configurations.includes('CAB') &&
      !deereG8Oos.test(configurationText) && !deniedOption(deereG8Cab)],
    ['deere_g8_oos', deereG8Handbook && equipmentMentioned(configurationText, deereG8Oos) &&
      !configurations.includes('CAB') && !deniedOption(deereG8Oos)],
    ['deere_powershift', brand === '约翰迪尔' &&
      (pairedChineseManual ? onChineseDiagnosticBook(/\bPowerShift\b|(?:全)?动力换[挡档]变速箱/i) &&
        !/手动换[档挡]变速箱|\b(?:e23|e[ -]?19|PowrQuad|AutoQuad|CommandQuad)\b/i.test(configurationText) :
        equipmentMentioned(configurationText, deerePowerShift) && !deniedOption(deerePowerShift)) &&
      !deereIvt.test(configurationText)],
    ['deere_l3_front_brakes', onChineseDiagnosticBook(/前(?:轮|桥)?制动器|前(?:轮|桥)?刹车|\bfront brakes?\b/i)],
    ['deere_l3_trailer_brakes', onChineseDiagnosticBook(/(?:挂车|拖车)(?:气压|气|液压)?制动(?:器|系统)?|\btrailer brakes?\b/i)],
    ['deere_l3_trailer_lights', onChineseDiagnosticBook(/(?:挂车|拖车)(?:照明|灯具|灯光|泛光灯|制动灯)|\btrailer lights?\b/i)],
    ['deere_l3_itec', onChineseDiagnosticBook(/\biTEC\b/i)],
    ['deere_l3_joystick', (pairedChineseManual || electronicController && manualNumbers[0] === 'OMAR283044') && installed(/单手柄控制|\bjoystick\b/i)],
    ['deere_l3_filter', onChineseDiagnosticBook(/排气滤清器|\bexhaust filter\b/i)],
    ['deere_l3_rtk', onChineseDiagnosticBook(/\bRTK\b/i) && onChineseDiagnosticBook(deereStarFire)],
    ['deere_l3_manual', onChineseDiagnosticBook(/手动换[档挡]变速箱|\bmanual transmission\b/i) && !deereIvt.test(configurationText) && !deerePowerShift.test(configurationText)],
    // A controller prefix printed before a number is not an equipment declaration.
    ['deere_sco', (manualNumbers[0] === 'OMAR291051' && pairedChineseManual ||
      (manualNumbers[0] === 'OMAR283044' || european7R) && electronicController) && installed(/辅助液压控制单元(?:\s*SCO\b)?/i)],
    ['deere_scu', (manualNumbers[0] === 'OMAR291051' && pairedChineseManual ||
      manualNumbers[0] === 'OMAR283044' && electronicController) && installed(/豪华液压控制单元(?:\s*SCU\b)?/i)],
    ['deere_autopowr', ((manualNumbers[0] === 'OMAR287624' && pairedChineseManual) || electronicController) && installed(/\bAutoPowr\b(?:\s*变速箱)?/i) &&
      !/(?:全)?动力换[挡档]变速箱|手动换[档挡]变速箱|\b(?:PowerShift|e23|e[ -]?19|PowrQuad|AutoQuad|CommandQuad)\b/i.test(configurationText)],
    ['deere_dtc_sco', controllerBook && installed(/选装(?:的)?选择控制阀控制单元\s*SCO\b/i)],
    ['deere_dtc_scu', controllerBook && installed(/选择控制阀控制单元\s*SCU\b/i)],
    ['deere_dtc_hydraulic', controllerBook && installed(/附加液压控制单元\s*SCO\b/i)],
    ['deere_dtc_roof', controllerBook && installed(/车顶照明控制单元/)],
    ['deere_omv_e23', european7R && installed(/\be23\b/i) && !deniedOption(/\be23\b/i) &&
      !deereIvt.test(configurationText) && !deerePtq.test(configurationText) && !deerePowerShift.test(configurationText)],
    ['deere_omv_commandquad', european7R && installed(/\bCommandQuad\b/i) && !deniedOption(/\bCommandQuad\b/i) &&
      !deereIvt.test(configurationText) && !/\b(?:e23|PowrQuad|AutoQuad|PowerShift)\b/i.test(configurationText)],
    ['deere_omv_powrquad', electronicController && installed(f5PowrQuad) && !deniedOption(f5PowrQuad) &&
      !f5OtherQuad.test(configurationText) && !deereIvt.test(configurationText) && !deerePowerShift.test(configurationText)],
    ['deere_omv_climatrak', electronicController && installed(/\bClimaTrak\b/i) && !deniedOption(/\bClimaTrak\b|空调/i)],
    ['deere_omv_eicv', electronicController && installed(/\bE[- ]?ICV\b/i) && !deniedOption(/\bE[- ]?ICV\b/i)],
    ['deere_omv_escv', electronicController && installed(/\bE[- ]?SCV\b/i) && !deniedOption(/\bE[- ]?SCV\b/i)],
    ['deere_dtc_cab_suspension', (controllerBook || electronicController) && installed(/驾驶室悬[架挂]/)],
    ['deere_dtc_air_brakes', controllerBook && installed(/气(?:压)?制动(?:系统)?|气刹/)],
    ['deere_dtc_power_quad', dtcQuad && installed(powrQuad) && !autoQuad.test(configurationText)],
    ['deere_dtc_auto_quad', dtcQuad && installed(powrQuad) !== installed(autoQuad) &&
      !(powrQuad.test(configurationText) && autoQuad.test(configurationText))],
    ['deere_l3_scv', (pairedChineseManual || european7R) && installed(/选择控制阀|\bSCV\b/i)],
    ['deere_l3_ims', onChineseDiagnosticBook(/农具管理系统|\bIMS\b/i)],
    ['deere_f5_powrquad', deereF5 && equipmentMentioned(configurationText, f5PowrQuad) &&
      !deniedOption(f5PowrQuad) && !f5OtherQuad.test(configurationText) && !deereIvt.test(configurationText) && !deerePowerShift.test(configurationText)],
    ['deere_f5_climatrak', deereF5 && equipmentMentioned(configurationText, f5ClimaTrak) && !deniedOption(f5ClimaTrak)],
    ['deere_f5_tls', deereF5 && equipmentMentioned(configurationText, f5Tls) && !deniedOption(f5Tls)],
    ['deere_f5_front_brakes', deereF5 && equipmentMentioned(configurationText, f5Brakes) && !deniedOption(f5Brakes)],
    ['deere_f5_optional_scv', deereF5 && equipmentMentioned(configurationText, f5Valve) && !deniedOption(f5Valve)],
    ['deere_ivt', (!european7R || !/\be23\b/i.test(configurationText)) && (!deereF5 || !f5PowrQuad.test(configurationText) && !f5OtherQuad.test(configurationText)) && brand === '约翰迪尔' && installed(deereIvt) &&
      !deniedOption(deereIvt) && !deerePowerShift.test(configurationText) && !deerePtq.test(configurationText)],
    ['deere_ptq', !incompatibleQuad && brand === '约翰迪尔' && installed(deerePtq) &&
      !deniedOption(deerePtq) && !deereIvt.test(configurationText) && !deerePowerShift.test(configurationText)],
    ['deere_rear_pto', brand === '约翰迪尔' && installed(deereRearPto) &&
      !deniedOption(deereRearPto)],
    ['deere_starfire', brand === '约翰迪尔' && installed(deereStarFire) &&
      !deniedOption(deereStarFire)],
    ['deere_active_seat', brand === '约翰迪尔' && installed(deereActiveSeat) &&
      !deniedOption(deereActiveSeat)],
    ['deere_autotrac', brand === '约翰迪尔' && installed(deereAutoTrac) &&
      !deniedOption(deereAutoTrac)],
    ['deere_jdlink', brand === '约翰迪尔' && installed(deereJdLink) &&
      !deniedOption(deereJdLink)],
    ['rated_50_kmh', equipmentMentioned(configurationText, /(?:额定|标称|最高车速|是)\s*50\s*(?:km\/h|公里\/小时)|50\s*(?:km\/h|公里\/小时)\s*(?:配置|版)|rated(?: speed)?\s*50\s*km\/h/i) &&
      !/(?:额定|标称|最高车速)\s*40\s*(?:km\/h|公里\/小时)/i.test(configurationText) && !deniedOption(/50\s*(?:km\/h|公里\/小时)/i)],
    ['e19_powershift', equipmentMentioned(configurationText, e19PowerShift) && !deniedOption(e19PowerShift) &&
      !/\b(?:AutoPowr|IVT)\b|无级变速/i.test(configurationText)],
    ['rear_hitch', installed(/后(?:部|置)?悬挂|\brear hitch\b/i) && !frontHitch],
    ['premium_front_hitch', equipmentMentioned(configurationText, premiumFrontHitch) && !deniedOption(premiumFrontHitch) &&
      !/只(?:配|装|有|带)(?:置|备)?后(?:部|置)?悬挂|没有前(?:部|置)?悬挂/i.test(configurationText)],
  ];
  const serviceOptions = optionSignals.filter(([, present]) => present).map(([option]) => option);
  if (j5 && models.length === 1) serviceOptions.push(...j5SpecificationOptions(configurationText, models[0]));
  return { ...(trial && { trial }), ...(customBuild && { customBuild }), brand, models, emissions, configurations, cabExcluded, ...(excludesFirstTierOil && { excludesFirstTierOil }), driveConfigurations, excludedPowershiftEditions: [...excludedPowershiftEditions], engineModels, engineSerial: readEngineSerial(documentQuery), engineBrand, engineFuels, frontLoader, frontPto, frontAxleSuspension, airConditioning, frontHitch, categoryThreeDrawbar, airBrakes, serviceOptions, machineSerial: explicitMachineSerial(manualNumbers.length ? documentQuery : queryIdentity), europeanEdition, otherMarketEdition, nonEnglishManual, incompatibleChineseExport, incompatibleChinaEdition, incompatibleDtcExport, confirmedExport, japaneseEdition, incompatibleJapaneseMarket, australianEdition, australianNewZealandEdition, unitedStatesEdition, northAmericanEdition, incompatibleNorthAmericanMarket, manualIssues, matchedOnboardManual, ...(regionalManualMarket && manualNumbers.length && { regionalManualMarket }), manualNumbers, ambiguous, identityConflict, tractorArchive, electric, genericKnowledge: tractorArchive && !identityConflict && !electric && !brand && models.length === 0 && emissions.length === 0 && !ambiguous,
    openArchive: tractorArchive && !identityConflict && !electric && !ambiguous && !brand && models.every((model) => model === '国三' || model === '国四') };
}

/** Matching is identity selection, not proof of market, configuration or version applicability. */
export function archiveApplicability(chunk: Omit<KnowledgeChunk, 'heading' | 'text'>, scope: ResolvedScope): 'matched' | 'pending' | undefined {
  if (scope.trial && !matchesTrialScope(chunk, scope.trial)) return undefined;
  const brand = canonicalBrand(chunk.brand);
  if (!scope.tractorArchive || scope.ambiguous || scope.identityConflict || (scope.brand && scope.brand !== brand)) return undefined;
  if (chunk.requiredManualIssue && (!scope.manualIssues?.length || scope.manualIssues.some(issue => issue !== chunk.requiredManualIssue))) return undefined;
  if (chunk.requiredEngineBrand && chunk.requiredEngineBrand !== scope.engineBrand) return undefined;
  if (chunk.requiredEngineFuel && scope.engineFuels?.length && !scope.engineFuels.includes(chunk.requiredEngineFuel)) return undefined;
  const market = chunk.requiredMarket;
  if (market === 'CN' && (!chunk.requiredManualNumber || !scope.manualNumbers?.includes(chunk.requiredManualNumber) ||
      scope.incompatibleChinaEdition || scope.customBuild)) return undefined;
  if (chunk.controllerRow && electronicCodeManual(chunk.requiredManualNumber) &&
      (scope.nonEnglishManual || scope.regionalManualMarket || scope.manualIssues?.length || scope.engineModels?.length)) return undefined;
  if (chunk.controllerRow && (scope.customBuild || scope.models.length !== 1 || scope.manualNumbers?.length !== 1 ||
      market === 'EXPORT' && scope.incompatibleDtcExport)) return undefined;
  if ((market === 'AR' || market === 'MX' || market === 'SA') &&
      (!chunk.requiredManualNumber || !scope.manualNumbers?.includes(chunk.requiredManualNumber) ||
        scope.nonEnglishManual || scope.regionalManualMarket && scope.regionalManualMarket !== market)) return undefined;
  if (market === 'EXPORT' && (!chunk.requiredManualNumber ||
      !scope.manualNumbers?.includes(chunk.requiredManualNumber) || scope.regionalManualMarket ||
      (chunk.version?.includes('简体中文出口版') ? scope.incompatibleChineseExport : scope.nonEnglishManual))) return undefined;
  if (chunk.requiredMarket === 'EU' && (scope.otherMarketEdition || !scope.europeanEdition && !(scope.matchedOnboardManual && scope.manualNumbers?.some(id => manualNumbersIn(chunk.version ?? '').includes(id))))) return undefined;
  if (market === 'AU' && !scope.australianEdition &&
      !(scope.australianNewZealandEdition && chunk.requiredManualNumber && scope.manualNumbers?.includes(chunk.requiredManualNumber) &&
        chunk.version?.includes('原印范围含新西兰'))) return undefined;
  if (chunk.requiredMarket === 'US' && !scope.unitedStatesEdition) return undefined;
  if (chunk.requiredMarket === 'NA' && (scope.incompatibleNorthAmericanMarket || !scope.northAmericanEdition &&
      !(scope.matchedOnboardManual && scope.manualNumbers?.some(id => manualNumbersIn(chunk.version ?? '').includes(id))))) return undefined;
  if (chunk.requiredMarket === 'JP' && (scope.incompatibleJapaneseMarket || !scope.japaneseEdition &&
      !(scope.matchedOnboardManual && scope.manualNumbers?.some(id => manualNumbersIn(chunk.version ?? '').includes(id))))) return undefined;
  if (chunk.requiredManualNumber && !scope.manualNumbers?.includes(chunk.requiredManualNumber)) return undefined;
  // One publication can have revised editions with different table values.
  const namedManuals = scope.manualNumbers;
  if (namedManuals?.length && scope.manualIssues?.length) {
    const publication = chunk.requiredManualNumber ??
      manualNumbersIn(chunk.version ?? '').find(number => namedManuals.includes(number));
    if (publication) {
      const pattern = new RegExp(`\\b${escapeRegex(publication)}\\s*[,，(（-]?\\s*(?:ISSUE\\s+|EDITION\\s+|版次\\s*)?(${manualRevisionToken})(?![A-Z0-9])`, 'i');
      const issue = chunk.version?.match(pattern)?.[1].toUpperCase();
      // Two 3010 editions in the reviewed crosswalk record a full date
      // instead of their printed issue code. Never reuse a date across books.
      const coverCode = publication === 'OMR28874' && issue === '01JAN1961' ? 'A1'
        : publication === 'OMR28875' && issue === '01SEP1960' ? 'I0' : undefined;
      if (issue && scope.manualIssues.some(requested => requested !== issue && requested !== coverCode)) return undefined;
    }
  }
  if (scope.manualNumbers?.length && !scope.manualNumbers.every(number => publicationIdsIn(chunk.version ?? '').includes(number))) return undefined;
  // An English export table verifies its publication, not a separately named national edition.
  if (chunk.spnFmiTable && chunk.scopeBoundary?.includes('英文出口版') && (scope.nonEnglishManual ||
      !scope.manualNumbers?.length && (scope.europeanEdition || scope.japaneseEdition || scope.otherMarketEdition))) return undefined;
  if (!scope.brand && (chunk.requiresBrand || scope.models.some(name => ambiguousNumericModels.has(name)))) return undefined;
  if (chunk.configuration === 'CAB' && scope.cabExcluded) return undefined;
  if (scope.excludesFirstTierOil && chunk.scopeBoundary?.includes('非排放认证与 Tier 1/Stage I 认证发动机')) return undefined;
  if (scope.electric && brand !== '鸿鹄' && brand !== '千寻位置') return undefined;
  const engine = chunk.engineModel?.toUpperCase();
  if (!engine && scope.engineModels?.length && chunk.entryId?.includes('-SRI-P') &&
      chunk.scopeBoundary?.includes('封面列 ')) return undefined;
  // A serial range or an engine family alone does not extend the
  // open-station charts to a cabbed tractor or an unverified build.
  if (chunk.entryId?.includes('-RIM-P') && clusterBook.test(chunk.requiredManualNumber ?? '') &&
      (scope.configurations.includes('CAB') || scope.customBuild || scope.nonEnglishManual)) return undefined;
  if (chunk.entryId?.includes('-RIM-P') && cabRimBook.test(chunk.requiredManualNumber ?? '') &&
      (scope.cabExcluded || scope.configurations.includes('ROPS') || scope.customBuild || scope.nonEnglishManual)) return undefined;
  if (!engine && (chunk.entryId?.includes('-SRI-P') || chunk.entryId?.includes('-RIM-P'))) {
    const engines = sriModelEngines(chunk);
    if (engines && (scope.models.length !== 1 || !engines[scope.models[0]]?.length ||
        new Set(scope.engineModels).size > 1 ||
        scope.engineModels?.some(name => !engines[scope.models[0]].includes(name)))) return undefined;
  }
  if (engine && scope.engineModels?.some(model => model !== engine)) return undefined;
  if (chunk.sourceId === 'SRC-JD-OMSU47928-I8-ASIA' || chunk.sourceId === 'SRC-JD-OMLVU28671-I5-EXPORT') {
    if (scope.customBuild || scope.models.length > 1 || scope.incompatibleChineseExport ||
        chunk.requiredMarket === 'EXPORT' && !scope.confirmedExport) return undefined;
  }
  if (scope.customBuild && (chunk.sourceId === 'SRC-YTO-ME30-35-RU' || chunk.sourceId === 'SRC-NORTRAC-YFXT40-50OMAN-EN')) return undefined;
  if (chunk.sourceId === 'SRC-YTO-ME30-35-RU') {
    // Page 8 lists engines by model pair. Page 10 lists two different
    // pumps for the first pair, so the actual engine must be known there.
    if (engine && !scope.engineModels?.includes(engine)) return undefined;
    // A printed heading can name both tractors. Only match a group when
    // the row specifies one engine, that engine fits every named machine
    // and the row's allowed-model check below covers the whole group.
    const supplied = scope.engineModels;
    if (supplied?.length && (!scope.models.length || (!engine && scope.models.length > 1) ||
        !scope.models.every(machine => matchingCompactEngine(machine, supplied)))) return undefined;
  }
  if (chunk.requiredEngineSerialRange && !engineSerialMatches(scope.engineSerial, chunk.requiredEngineSerialRange)) return undefined;
  if (chunk.configuration && scope.configurations.some((configuration) => configuration !== chunk.configuration)) return undefined;
  if (chunk.powershiftEdition && scope.excludedPowershiftEditions?.includes(chunk.powershiftEdition)) return undefined;
  if (chunk.driveConfiguration && scope.driveConfigurations.some((configuration) => configuration !== chunk.driveConfiguration)) return undefined;
  if (chunk.requiredServiceOption && !scope.serviceOptions?.includes(chunk.requiredServiceOption)) return undefined;
  if (chunk.requiredAttachment === 'front_loader' && !scope.frontLoader) return undefined;
  if (chunk.requiredAttachment === 'front_pto' && !scope.frontPto) return undefined;
  if (chunk.requiredAttachment === 'front_axle_suspension' && !scope.frontAxleSuspension) return undefined;
  if (chunk.requiredAttachment === 'front_hitch' && !scope.frontHitch) return undefined;
  if (chunk.requiredAttachment === 'category_iii_drawbar' && !scope.categoryThreeDrawbar) return undefined;
  if (chunk.requiredAttachment === 'air_conditioning' && !scope.airConditioning) return undefined;
  if (chunk.requiredBrakeSystem === 'air' && !scope.airBrakes) return undefined;
  const missingSerial = Boolean(chunk.minimumMachineSerial && !scope.machineSerial);
  // Some general reference cards permit a missing serial number. Do
  // not inherit that exception for a conditional axle-pressure reading.
  if (missingSerial && (!chunk.allowReferenceWithoutMachineSerial || chunk.entryId?.includes('-AXP-'))) return undefined;
  if (chunk.minimumMachineSerial && scope.machineSerial &&
    !serialIsInEdition(scope.machineSerial, chunk.minimumMachineSerial, chunk.maximumMachineSerial)) return undefined;
  const allowed = archiveModelKeys(chunk);
  const emissionStage = chunk.emissionStage ?? (chunk.emissionStageUnknown ? undefined
    : chunk.model === '国三拖拉机' ? '国三'
      : allowed.length > 0 && allowed.every((model) => model.endsWith('g4')) ? '国四' : undefined);
  if (scope.emissions.some((stage) => stage !== emissionStage)) return undefined;
  const models = scope.models.filter((model) => model !== '国三' && model !== '国四');
  // Open question (no brand/model): every archive entry is a pending candidate, never 'matched'.
  if (models.length === 0 && !scope.brand) return scope.openArchive ? 'pending' : undefined;
  if (models.length === 0) return !chunk.requiresExactModel && scope.brand === brand ? 'pending' : undefined;

  if (chunk.model === '具体系列待核实') return scope.brand === brand ? 'pending' : undefined;
  if (chunk.model === '国三拖拉机' && scope.brand !== brand) return undefined;
  if (!models.every((model) => allowed.includes(model))) return undefined;
  const missingDrive = chunk.requiresExplicitDrive && !scope.driveConfigurations.includes(chunk.driveConfiguration!);
  return !missingSerial && !missingDrive && models.some((model) => /\d/.test(model)) ? 'matched' : 'pending';
}
