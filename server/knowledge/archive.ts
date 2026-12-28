import { wheelLinks } from './electronic-width';
import { electronicCodeManual } from './controller-details';
import { validManualIssue } from './manual-issue';
import { hasFailedVerification, inconsistentManualQuantity, inconsistentManualTorque } from '../../shared/evidence-review';
import fs from 'node:fs';
import { isRimTreadEntry, rimPageParts } from './rim-tread';
import { parsePages } from './pages';
export { parsePages } from './pages';
import { archiveEntryFiles } from './archive-index.mjs';
import { hashArchiveParts, hashKnowledgeSnapshotInput } from './snapshot-sha';
import path from 'node:path';
import { archiveRecords, SERVICE_OPTIONS, type KnowledgeChunk } from './types';
import { configureIndexedModels, archiveModelKey, isEngineSerialRange, isManualMinimumSerial, manualNumbersIn, serialIsInEdition } from './scope';
import { isArchiveId } from './evidence';
import { documentedFaultCodes, documentedSpnFmiRows, isControllerCell } from './fault-codes';
import { trialSampleFor } from './trial-reports';

const ARCHIVE_ROOT = path.resolve(process.cwd(), '知识库/整理后的知识库');
const ENTRY_TYPES = ['维护/故障知识', '操作/维护知识', '安全操作', '系统安装/调试',
  '系统适用边界', '资料索引', '资料核验', '机型资料', '资料缺口'];
/** Optional role/risk schema (2026-10-21); absent means not yet tagged, never "none" or "low". */
export const ENTRY_ROLES = ['symptom', 'cause', 'check', 'action', 'retest'] as const;
export type EntryRole = typeof ENTRY_ROLES[number];
const ROLE_BASES = ['原文标记', '人工核对'];
const RISK_LEVELS = ['high', 'medium', 'low'];
const NON_DIAGNOSTIC_ENTRY_TYPES = ['系统适用边界', '资料索引', '资料核验', '机型资料', '资料缺口'];

interface EvidenceScope {
  source_id: string;
  same_row_codes?: string[];
  controller_row_codes?: string[];
  engine_model?: string;
  required_engine_serial_range?: KnowledgeChunk['requiredEngineSerialRange'];
  required_engine_brand?: '上柴' | '东方红';
  required_engine_fuel?: KnowledgeChunk['requiredEngineFuel'];
  emission_stage?: '国三' | '国四';
  models?: string[];
  configuration?: 'CAB' | 'ROPS';
  drive_configuration?: '2WD' | '4WD';
  require_explicit_drive_configuration?: boolean;
  required_service_option?: KnowledgeChunk['requiredServiceOption'];
  required_attachment?: KnowledgeChunk['requiredAttachment'];
  required_manual_number?: string;
  required_market?: KnowledgeChunk['requiredMarket'];
  required_manual_issue?: string;
  required_brake_system?: 'air';
}

interface EditionEvidence extends EvidenceScope {
  corroborates_web_source?: true;
  models: string[];
  locator: string;
  summary: string;
  scope_boundary: string;
}

export interface ArchiveEntry extends EvidenceScope {
  entry_id: string;
  /** The catalog may narrow a book's open-ended machine range for this fact only. */
  maximum_machine_serial?: string;
  trial_sample_number?: number;
  trial_event?: { hours: string; fault: string };
  brand: string;
  model: string;
  edition_evidence?: EditionEvidence[];
  title: string;
  knowledge_path: string;
  locator: string;
  status: string;
  scope_boundary?: string;
  use?: string;
  entry_type?: string;
  roles?: EntryRole[];
  role_basis?: '原文标记' | '人工核对';
  risk_level?: 'high' | 'medium' | 'low';
  risk_basis?: string;
}

/** Mirrors 校验索引.py check_roles structure; the validator also checks explicit Markdown markers. */
export function entryRoleSchemaError(entry: ArchiveEntry): string | undefined {
  const tagged = 'roles' in entry || 'role_basis' in entry || 'risk_level' in entry || 'risk_basis' in entry;
  if (!tagged) return undefined;
  if (NON_DIAGNOSTIC_ENTRY_TYPES.includes(entry.entry_type ?? '')) return '资料信息类条目不标注角色或风险等级';
  if (entry.roles !== undefined || entry.role_basis !== undefined) {
    const roles = entry.roles;
    if (!Array.isArray(roles) || !roles.length || new Set(roles).size !== roles.length ||
      roles.some((role, index) => !ENTRY_ROLES.includes(role) ||
        (index > 0 && ENTRY_ROLES.indexOf(role) < ENTRY_ROLES.indexOf(roles[index - 1])))) {
      return 'roles须为symptom/cause/check/action/retest的非空、无重复有序子集';
    }
    if (!ROLE_BASES.includes(entry.role_basis ?? '')) return 'roles须同时填写role_basis';
  }
  if (entry.risk_level !== undefined || entry.risk_basis !== undefined) {
    if (!RISK_LEVELS.includes(entry.risk_level ?? '')) return 'risk_level只能为high、medium或low';
    if (typeof entry.risk_basis !== 'string' || !entry.risk_basis.trim()) return 'risk_level须同时填写risk_basis';
  }
  return undefined;
}

const SIDECAR_FIELDS = new Set(['entry_id', 'roles', 'role_basis', 'risk_level', 'risk_basis']);
type RoleFields = Pick<ArchiveEntry, 'roles' | 'role_basis' | 'risk_level' | 'risk_basis'>;

/** entry-roles.jsonl (2026-10-22 sidecar): reviewed roles only; the AI review queue is never loaded. */
export function loadRoleSidecar(indexRoot: string): Map<string, RoleFields> {
  return parseRoleSidecar(readRoleSidecar(indexRoot));
}

function readRoleSidecar(indexRoot: string): string {
  const file = path.join(indexRoot, 'entry-roles.jsonl');
  try { return fs.readFileSync(file, 'utf8'); } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return '';
    throw error;
  }
}

function parseRoleSidecar(text: string): Map<string, RoleFields> {
  const result = new Map<string, RoleFields>();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const record: unknown = JSON.parse(line);
    if (!record || typeof record !== 'object') throw new Error('entry-roles.jsonl行必须是对象');
    const { entry_id: id, ...fields } = record as { entry_id?: unknown } & RoleFields;
    if (typeof id !== 'string' || !isArchiveId(id)) throw new Error('entry-roles.jsonl条目编号无效');
    if (Object.keys(record).some((key) => !SIDECAR_FIELDS.has(key))) throw new Error(`entry-roles.jsonl含未知字段：${id}`);
    if (result.has(id)) throw new Error(`entry-roles.jsonl条目编号重复：${id}`);
    result.set(id, fields);
  }
  return result;
}

export interface ArchiveSource {
  cites_trial_source_id?: string;
  cited_trial_model?: string;
  superseded_trial_numbers?: string[];
  trial_samples?: Record<string, string>;
  brand?: string;
  sub_brand?: string;
  product_line?: string;
  brand_label?: string;
  title?: string;
  title_status?: '已核对' | '待核实';
  model_ids?: string[];
  model?: string;
  document_type?: string;
  source_id: string;
  manual_sha256?: string;
  html_sha256?: string;
  manual_pdf_pages?: number;
  pdf_pages?: number;
  verified_pdf_pages?: Record<string, string>;
  verified_html_chapters?: Record<string, { url: string; sha256: string }>;
  path: string;
  url: string;
  version: string;
  scope_boundary: string;
  models?: string[];
  configuration?: 'CAB' | 'ROPS';
  drive_configuration?: '2WD' | '4WD';
  powershift_edition?: KnowledgeChunk['powershiftEdition'];
  model_drive_types?: Record<string, '2WD' | '4WD'>;
  minimum_machine_serial?: string;
  maximum_machine_serial?: string;
  required_market?: KnowledgeChunk['requiredMarket'];
  required_manual_issue?: string;
  allow_reference_without_machine_serial?: boolean;
  emission_stage?: '国三' | '国四';
  emission_stage_unknown?: boolean;
  require_explicit_brand?: boolean;
}

function validateElectronicCitation(source: ArchiveSource, locator: string | undefined, text: string, id: string): void {
  const chapter = locator && source.verified_html_chapters?.[locator];
  const links = [...text.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
  if (!chapter || !links.includes(chapter.url)) throw new Error(`电子手册章节或原文链接未登记：${id}/${source.source_id}`);
}

function requireStrings(value: unknown, fields: string[], label: string): void {
  if (!value || typeof value !== 'object' || fields.some((field) =>
    typeof (value as Record<string, unknown>)[field] !== 'string' ||
    !(value as Record<string, string>)[field].trim(),
  )) throw new Error(`知识索引字段缺失：${label}`);
}

export function parseArchiveSections(text: string) {
  const sections = new Map<string, { heading: string; text: string }>();
  // A lazy wildcard plus a lookahead tests for a heading at every character
  // of the body. Scan for the next marker once, keeping empty sections,
  // malformed trailing markers and duplicate detection byte-compatible.
  const normalized = text.includes('\r\n') ? text.replace(/\r\n/g, '\n') : text;
  const header = /^##\s+([^\r\n]+)\n/gm;
  const boundary = /^##\s+/gm;
  let match: RegExpExecArray | null;
  while ((match = header.exec(normalized))) {
    const heading = match[1].trim();
    const bar = heading.indexOf('｜');
    const key = (bar === -1 ? heading : heading.slice(0, bar)).trim();
    if (sections.has(key)) throw new Error('知识章节重复：' + key);
    const start = header.lastIndex;
    boundary.lastIndex = start;
    const end = boundary.exec(normalized)?.index ?? normalized.length;
    sections.set(key, { heading, text: normalized.slice(start, end).trim() });
    header.lastIndex = end;
  }
  return sections;
}

// Publication metadata is shared by many cells. Limit parsed numbers
// to the lifetime of the source, including on reload or failed validation.
const sourceNumbers = new WeakMap<ArchiveSource, { version: string; ids: readonly string[]; issues: ReadonlySet<string> }>();
function sourceInfo(source: ArchiveSource) {
  const previous = sourceNumbers.get(source);
  if (previous && previous.version === source.version) return previous;
  const ids = manualNumbersIn(source.version);
  const issues = new Set(source.version.split(/[^A-Z0-9]+/i).filter(validManualIssue));
  const info = { version: source.version, ids, issues };
  sourceNumbers.set(source, info);
  return info;
}

function sourceManuals(source: ArchiveSource) {
  return sourceInfo(source).ids;
}

function validateEvidenceScope(entry: EvidenceScope, source: ArchiveSource, id: string): void {
  if (entry.required_engine_brand !== undefined && (!['上柴', '东方红'].includes(entry.required_engine_brand) || !entry.models?.length)) throw new Error('发动机厂家限定须注明精确整机型号：' + id);
  if (entry.engine_model !== undefined && (typeof entry.engine_model !== 'string' || !entry.engine_model.trim())) throw new Error(`知识条目发动机型号无效：${id}`);
  if (entry.required_engine_serial_range !== undefined && (!isEngineSerialRange(entry.required_engine_serial_range) ||
      !entry.engine_model || !entry.models?.length || !entry.required_manual_number)) {
    throw new Error(`发动机序列号范围须有明确发动机、整机型号和分册：${id}`);
  }
  if (entry.emission_stage !== undefined && !['国三', '国四'].includes(entry.emission_stage)) {
    throw new Error(`知识条目排放阶段无效：${id}`);
  }
  if (entry.models !== undefined && (!Array.isArray(entry.models) || !entry.models.length ||
    entry.models.some((model) => typeof model !== 'string' || !model.trim() || !source.models?.includes(model)) ||
    new Set(entry.models).size !== entry.models.length)) {
    throw new Error(`知识条目机型须为来源明确型号的非空子集：${id}`);
  }
  if (entry.configuration !== undefined && (!['CAB', 'ROPS'].includes(entry.configuration) ||
    (source.configuration !== undefined && entry.configuration !== source.configuration))) {
    throw new Error(`知识条目配置无效或与来源冲突：${id}`);
  }
  if (entry.required_service_option !== undefined && (!SERVICE_OPTIONS.includes(entry.required_service_option) || !entry.models?.length)) {
    throw new Error(`手册配置条件须有明确选装项及精确型号：${id}`);
  }
  if (entry.required_attachment !== undefined && (!['front_loader', 'front_pto', 'front_axle_suspension', 'air_conditioning', 'front_hitch', 'category_iii_drawbar'].includes(entry.required_attachment) || !entry.models?.length)) {
    throw new Error(`知识条目附件须有明确类型和适用机型：${id}`);
  }
  if (entry.required_brake_system !== undefined && (entry.required_brake_system !== 'air' || !entry.models?.length)) {
    throw new Error(`制动系统限定条目须有明确类型及适用机型：${id}`);
  }
  if (entry.require_explicit_drive_configuration !== undefined &&
      (typeof entry.require_explicit_drive_configuration !== 'boolean' || entry.require_explicit_drive_configuration && !entry.drive_configuration)) {
    throw new Error(`需实车确认的驱动型式须明确登记：${id}`);
  }
  if (entry.drive_configuration !== undefined && (!['2WD', '4WD'].includes(entry.drive_configuration) ||
    (source.drive_configuration !== undefined && entry.drive_configuration !== source.drive_configuration) ||
    (entry.models ?? source.models ?? []).some(model => source.model_drive_types?.[model] &&
      source.model_drive_types[model] !== entry.drive_configuration))) {
    throw new Error(`知识条目驱动配置无效或与来源冲突：${id}`);
  }

  if (entry.emission_stage && source.emission_stage && entry.emission_stage !== source.emission_stage) {
    throw new Error(`知识条目排放阶段与来源冲突：${id}`);
  }
  if (entry.required_engine_fuel !== undefined && !['diesel', 'gasoline', 'lpg'].includes(entry.required_engine_fuel)) {
    throw new Error(`发动机燃料限定无效：${id}`);
  }
  if (entry.required_manual_issue !== undefined && (!sourceInfo(source).issues.has(entry.required_manual_issue) ||
      source.required_manual_issue !== undefined && entry.required_manual_issue !== source.required_manual_issue)) {
    throw new Error('条目指定版次与来源不符：' + id);
  }
  if (entry.required_market !== undefined && (!['AU', 'EU', 'JP', 'NA', 'US', 'AR', 'MX', 'SA', 'EXPORT', 'CN'].includes(entry.required_market) ||
      !entry.models?.length || !entry.required_manual_number || source.required_market && source.required_market !== entry.required_market)) {
    throw new Error(`条目市场限定须注明精确机型、手册编号并符合来源范围：${id}`);
  }
  if (entry.required_manual_number !== undefined && !sourceManuals(source).includes(entry.required_manual_number)) {
    throw new Error(`分册必须确认的手册编号须与来源版本一致：${id}`);
  }
}

/** An online controller cell has a chapter revision and table position
 * instead of a PDF page. Validate the registered original, including the
 * segment suffix, before assigning the same direct-lookup semantics. */
function verifiedControllerChapter(entry: ArchiveEntry, source: ArchiveSource, codes: unknown, point: string | undefined) {
  const book = entry.required_manual_number;
  const chapter = source.verified_html_chapters?.[entry.locator];
  if (!chapter || !book || !electronicCodeManual(book) || source.source_id !== 'SRC-JD-' + book + '-19-OMVIEW' ||
      source.url !== 'https://manuals.deere.com/omview/' + book + '_19' || source.brand !== '约翰迪尔' ||
      source.manual_pdf_pages !== undefined || source.pdf_pages !== undefined || entry.required_manual_issue ||
      entry.required_market || source.required_market || source.required_manual_issue || source.allow_reference_without_machine_serial ||
      !/^KB-JD-OM(?:AL|AR|RE)\d{6}-OMV-DC-/.test(entry.entry_id) || !isControllerCell(codes) ||
      !point) return false;
  if (book === 'OMRE340554') {
    const row = /^电子手册第 170 节，([A-Z0-9]+),([A-Z0-9]+)-19-(\d{8})，表 1，第 ([1-9]\d*) 行$/.exec(entry.locator);
    if (!row || codes.length !== 1 || !/^[A-Z]{2}[A-Z1] \d{6}\.\d{2}$/.test(codes[0])) return false;
    return source.minimum_machine_serial === '080001' &&
      entry.entry_id === 'KB-JD-' + book + '-OMV-DC-' + row[1] + '-' + row[2] + '-S' + row[3] + '-T1-R' + row[4] &&
      chapter.url === source.url + '/' + row[1] + ',' + row[2] + '_19_' + row[3] + '.html' &&
      point.endsWith('仅解释本册原表，不凭报码确诊。');
  }
  if (!codes.every(code => /^[A-Z]{3} \d{6}\.\d{2}$/.test(code))) return false;
  if (book.startsWith('OMAL')) {
    if (codes.length !== 1 || !entry.entry_id.startsWith('KB-JD-OMAL') ||
        !/”。(?:原表灯色为(?:红色|黄色|蓝色)|灯色栏为横线，未注明颜色)。/.test(point)) return false;
  } else if (!entry.entry_id.startsWith('KB-JD-' + book + '-OMV-DC-') ||
      !point.endsWith('仅解释本册原表，不凭报码确诊。')) return false;
  const position = /^电子手册第 [1-9]\d* 节，([A-Z0-9]+),([A-Z0-9]+) -19-(\d{2}[A-Z]{3}\d{2})-([1-9]\d*)\/([1-9]\d*)，网页 ([1-9]\d*)，表 [1-9]\d*，第 [1-9]\d* 行$/.exec(entry.locator);
  return !!position && Number(position[4]) <= Number(position[5]) &&
    chapter.url === source.url + '/' + position[1] + '_' + position[2] + '_19_' + position[3] + '_' + position[6] + '.htm';
}

function evidenceChunk(entry: ArchiveEntry, source: ArchiveSource, heading: string, text: string, inheritedScope?: string,
  pagesOf: typeof parsePages = parsePages): KnowledgeChunk {
  if (entry.maximum_machine_serial !== undefined &&
      (!source.minimum_machine_serial || !isManualMinimumSerial(entry.maximum_machine_serial) ||
       !serialIsInEdition(entry.maximum_machine_serial, source.minimum_machine_serial, source.maximum_machine_serial))) {
    throw new Error(`知识条目终止整机序列号超出来源范围：${entry.entry_id}`);
  }
  let faultCodes = documentedFaultCodes(text);
  if (/-OMV-(?:WD|TC|FS)-/.test(entry.entry_id)) {
    const links = wheelLinks(text);
    const chapters = source.verified_html_chapters;
    if (!entry.models?.length || !chapters || links.length !== entry.models.length ||
        new Set(links.map(link => link.model)).size !== links.length ||
        links.some(({ model, locator, sourceUrl }) => !entry.models?.includes(model) ||
          !locator.endsWith('（' + model + '）') || chapters[locator]?.url !== sourceUrl)) {
      throw new Error('轮胎、挡泥板或轮辋分表的机型或原厂章节未核对：' + entry.entry_id);
    }
  }
  const pages = pagesOf(entry.locator);
  const rows = documentedSpnFmiRows(text);
  if (rows.length) {
    if (faultCodes.length || entry.same_row_codes || !entry.models?.length || !pages?.printed ||
        !pages.pdf || !source.verified_pdf_pages?.[pages.pdf]) {
      throw new Error('SPN/FMI 原表须有精确机型、单一已核物理页及印刷页：' + entry.entry_id);
    }
    faultCodes = rows.map(row => row.code);
  }
  if (entry.controller_row_codes !== undefined) {
    const codes = entry.controller_row_codes;
    const points = text.split('\n').filter(line => line.startsWith('- 手册要点：'));
    const labels = text.split('\n').filter(line => /^[-*]\s+(?:诊断)?故障码[：:]/.test(line));
    const digital = verifiedControllerChapter(entry, source, codes, points[0]);
    if (!isControllerCell(codes) || entry.same_row_codes !== undefined || rows.length ||
        entry.entry_type !== '维护/故障知识' || !entry.models?.length || !entry.required_manual_number ||
        (!digital && (!entry.required_manual_issue || entry.required_manual_issue !== source.required_manual_issue ||
        !source.minimum_machine_serial || source.allow_reference_without_machine_serial ||
        !source.required_market || !['CN', 'EXPORT'].includes(source.required_market) ||
        !source.manual_pdf_pages || !pages?.printed || !pages.pdf || !source.verified_pdf_pages?.[pages.pdf] ||
        !/^PDF物理第[1-9]\d*页，印刷第\d+-\d+页$/.test(entry.locator))) ||
        labels.length !== 1 || labels[0] !== '- 故障码：' + codes.join('、') ||
        points.length !== 1 || !points[0].startsWith('- 手册要点：' + (codes.length === 1 ? codes[0] : '本栏各码') + ' 对应“') ||
        faultCodes.length !== codes.length || faultCodes.some((code, i) => code !== codes[i])) {
      throw new Error('控制器码栏须逐码对应同一原表行、版次和已核页码或电子章节：' + entry.entry_id);
    }
  }
  if (entry.same_row_codes !== undefined) {
    const codes = entry.same_row_codes;
    const point = text.split('\n').find(line => line.startsWith('- 手册要点：'));
    const hasCode = (code: string) => point?.split(code).some((left, i, parts) =>
      i < parts.length - 1 && !/[a-z0-9_.-]$/i.test(left) && !/^[a-z0-9_.-]/i.test(parts[i + 1]));
    if (!Array.isArray(codes) || !entry.models?.length || !codes.length || codes.length > 2 ||
        codes.some(code => typeof code !== 'string' || !/^(?:[A-Z][A-Z0-9]{1,7} \d{1,7}\.\d{1,2}|P[A-F0-9]{4})$/.test(code) || !hasCode(code)) ||
        codes.filter(code => code.includes('.')).length !== 1 || !pages?.printed ||
        faultCodes.some(code => !codes.includes(code))) throw new Error('同一原表行须列出已核完整报码、机型及页码：' + entry.entry_id);
    faultCodes = [...codes];
  }
  return {
    source: entry.knowledge_path.replace(/\\/g, '/'),
    heading,
    text,
    entryId: entry.entry_id,
    sourceId: source.source_id,
    trialSample: trialSampleFor(source, entry.trial_sample_number, text, entry.trial_event),
    indexedReference: Object.freeze({ entryId: entry.entry_id, sourceId: source.source_id }),
    // 条目保留历史品牌标签以维持既有批次字节基线；检索与目录统一使用来源主品牌。
    brand: source.brand ?? entry.brand,
    model: entry.model,
    models: entry.models ? [...entry.models] : source.models ? [...source.models] : undefined,
    requiresExactModel: entry.models !== undefined,
    engineModel: entry.engine_model,
    requiredEngineSerialRange: entry.required_engine_serial_range ? Object.freeze({ ...entry.required_engine_serial_range }) : undefined,
    requiredEngineBrand: entry.required_engine_brand,
    requiredEngineFuel: entry.required_engine_fuel,
    configuration: entry.configuration ?? source.configuration,
    powershiftEdition: source.powershift_edition,
    driveConfiguration: entry.drive_configuration ?? source.drive_configuration,
    requiresExplicitDrive: entry.require_explicit_drive_configuration,
    requiredAttachment: entry.required_attachment,
    requiredBrakeSystem: entry.required_brake_system,
    requiredManualNumber: entry.required_manual_number,
    requiredServiceOption: entry.required_service_option,
    minimumMachineSerial: source.minimum_machine_serial,
    maximumMachineSerial: entry.maximum_machine_serial ?? source.maximum_machine_serial,
    requiredMarket: entry.required_market ?? source.required_market,
    requiredManualIssue: entry.required_manual_issue ?? source.required_manual_issue,
    allowReferenceWithoutMachineSerial: source.allow_reference_without_machine_serial,
    emissionStage: entry.emission_stage ?? source.emission_stage,
    emissionStageUnknown: source.emission_stage_unknown,
    requiresBrand: source.require_explicit_brand,
    // The registry keeps the manual root. A citation opens the chapter
    // whose link and locator were validated for this exact edition.
    sourceUrl: source.verified_html_chapters?.[entry.locator]?.url ?? source.url,
    originalPath: source.path,
    locator: entry.locator,
    version: source.version,
    scopeBoundary: [source.scope_boundary, inheritedScope, entry.scope_boundary, entry.use].filter(Boolean).join('\n'),
    // Keep historical approval records and the original text intact.
    // Fail closed on large paired-unit discrepancies in the reviewed set.
    status: entry.knowledge_path.includes('/20261203-第二批/') &&
        !hasFailedVerification(entry.status) && (inconsistentManualTorque(text) || inconsistentManualQuantity(text))
      ? '手册双单位核验失败。已暂停作为作答依据，须查阅原厂更正或适用原件。' : entry.status,
    entryType: entry.entry_type,
    sourceTitle: source.title,
    sourceDocumentType: source.document_type,
    ...(faultCodes.length ? { faultCodes } : {}),
    ...(entry.same_row_codes || entry.controller_row_codes ? { singleFaultRow: true as const } : {}),
    ...(entry.controller_row_codes ? { controllerRow: true as const } : {}),
    ...(rows.length ? { spnFmiTable: true as const } : {}),
    ...(faultCodes.length && /^- 报码释义：[A-Z][A-Z0-9]+[ \t]+\d+\.\d+/m.test(text) ? { controllerCodeTable: true as const } : {}),
    pages,
    ...(entry.roles ? { roles: [...entry.roles], roleBasis: entry.role_basis } : {}),
    ...(entry.risk_level ? { riskLevel: entry.risk_level, riskBasis: entry.risk_basis } : {}),
  };
}

const EDITION_FIELDS = new Set(['source_id', 'models', 'locator', 'summary', 'scope_boundary', 'configuration',
  'drive_configuration', 'require_explicit_drive_configuration', 'engine_model', 'required_engine_serial_range', 'required_engine_brand', 'required_engine_fuel', 'emission_stage',
  'required_attachment', 'required_brake_system', 'required_service_option', 'required_manual_number', 'required_manual_issue', 'required_market', 'same_row_codes', 'controller_row_codes', 'corroborates_web_source']);

const checkedRimPages = new WeakMap<ArchiveSource, Map<string, string[]>>();
// A shared rim reading can be on different pages for different models.
// One page may be a data row for one model and a footnote for another.
function rimPages(view: { locator: string; models?: string[] }, source: ArchiveSource, id: string) {
  // Checked page lists repeat across a whole table. The source object
  // belongs to one archive read, so another edition or reload never reuses
  // its proofs. Preserve model order and every character of the locator.
  let entries = checkedRimPages.get(source);
  const key = JSON.stringify([view.models, view.locator]);
  const prior = entries?.get(key);
  if (prior) return prior;
  const byModel = new Map(view.models?.map(model => [model, new Set<string>()]));
  const pages = new Set<string>();
  const invalid = () => new Error('轮辋表须逐机型核对物理页与印刷页：' + id + '/' + source.source_id);
  if (!byModel.size || !Number.isInteger(source.manual_pdf_pages)) throw invalid();
  for (const part of rimPageParts(view.locator)) {
    const row = /^PDF物理第([1-9]\d*)页，印刷第([A-Z0-9]+(?:-[A-Z0-9]+)*)页（([^（）]+)）$/.exec(part);
    if (!row || Number(row[1]) > source.manual_pdf_pages! ||
        !source.verified_pdf_pages?.[row[1]]?.replace(/\s/g, '').includes('印刷第' + row[2] + '页')) throw invalid();
    for (const model of row[3].split('、')) {
      const seen = byModel.get(model);
      if (!seen || seen.has(row[1])) throw invalid();
      seen.add(row[1]);
    }
    pages.add(row[1]);
  }
  if ([...byModel.values()].some(group => !group.size)) throw invalid();
  const result = [...pages];
  if (!entries) checkedRimPages.set(source, entries = new Map());
  entries.set(key, result);
  return result;
}

// Keep one parsed publication URL per source object, never its page
// references. Parse an updated URL again even when the object is reused.
const sourceLinks = new WeakMap<ArchiveSource, { url: string; root: string; pdf: boolean; href: string }>();
function sourceLink(source: ArchiveSource) {
  const prior = sourceLinks.get(source);
  if (prior?.url === source.url) return prior;
  const root = source.url.replace(/\/$/, '');
  const link = new URL(root);
  const pdf = /\.pdf$/i.test(link.pathname);
  link.hash = '';
  const current = { url: source.url, root, pdf, href: link.href };
  sourceLinks.set(source, current);
  return current;
}

function loadEditionEvidence(entry: ArchiveEntry, primary: ArchiveSource, sources: Map<string, ArchiveSource>,
  modelKey: (model: string) => string, heading: string, citations: string[], figureRows: string[], troubleshootingRows: string[], primaryText: string, primaryCodes: readonly string[],
  pagesOf: typeof parsePages): KnowledgeChunk[] {
  const editions = entry.edition_evidence;
  const primaryModels = entry.models ?? primary.models;
  if (!primaryModels?.length || !Array.isArray(editions) || !editions.length || editions.length !== citations.length) {
    throw new Error(`分册证据须有主册精确机型以及逐册一一对应的引用：${entry.entry_id}`);
  }
  const figures = new Map<string, string[]>();
  for (const line of figureRows) {
    const stop = line.indexOf('：');
    const [sid, selector, answer, extra] = line.slice(stop + 1).split('｜');
    const edition = editions.find(view => view.source_id === sid);
    let terms = selector;
    if (selector?.startsWith('同主表检索键')) {
      // Only reuse the selectors, never the main book's answer or limits.
      // Pin the full key, including every discrete index and load step.
      const rows = primaryText.split('\n').filter(row => /^- 图表(?:查值|边界)：/.test(row));
      const fields = rows.length === 1 ? rows[0].slice('- 图表查值：'.length).split('｜') : [];
      const models = entry.models;
      if (!line.startsWith('- 分册图表查值：') || !rows[0]?.startsWith('- 图表查值：') ||
          fields.length !== 2 || !fields[1] || !models || !entry.required_manual_number ||
          !edition?.required_manual_number || !primary.manual_pdf_pages || !sources.get(sid)?.manual_pdf_pages ||
          !Array.isArray(edition.models) || edition.models.some(model => !models.includes(model)) ||
          selector !== '同主表检索键#' + hashKnowledgeSnapshotInput(fields[0])) {
        throw new Error('分册检索键须匹配唯一主表的完整查值条件和机型：' + entry.entry_id + '/' + sid);
      }
      terms = fields[0];
    }
    if (!edition || !terms || !answer || extra !== undefined || !edition.summary.includes(answer) ||
        terms.split('＋').some(group => group.split('、').some(term => term.trim().length < 2))) {
      throw new Error(`分册图表答复须出自该分册已核正文：${entry.entry_id}/${sid}`);
    }
    const rows = figures.get(sid) ?? [];
    const lookup = line.slice(0, stop + 1).replace('- 分册', '- ') + terms + '｜' + answer;
    if (rows.includes(lookup)) throw new Error(`分册图表查值重复：${entry.entry_id}/${sid}`);
    rows.push(lookup);
    figures.set(sid, rows);
  }
  const troubleshooting = new Map<string, string[]>();
  for (const line of troubleshootingRows) {
    const [sid, ...values] = line.slice('- 分册故障表：'.length).split('｜');
    if (entry.entry_type !== '维护/故障知识' || troubleshooting.has(sid) ||
        !editions.some(edition => edition.source_id === sid) || values.length !== 5 ||
        values.some(value => !value.trim())) {
      throw new Error(`分册故障表须注明已核分册、现象、问法、原表原因、检查及处理：${entry.entry_id}/${sid}`);
    }
    const labels = ['故障现象', '检索同义问法', '原表可能原因', '检查步骤', '原文处理方向'];
    troubleshooting.set(sid, labels.map((label, index) => `- ${label}：${values[index]}`));
  }
  const sourceIds = new Set([entry.source_id]);
  // Most cells have a single second edition. Compare immutable manual
  // references directly without building a new Set for every model.
  const modelEditions = new Map<string, readonly string[]>();
  const originalNumbers = sourceManuals(primary);
  for (const model of primaryModels) modelEditions.set(modelKey(model), originalNumbers);
  return editions.map(edition => {
    requireStrings(edition, ['source_id', 'summary', 'scope_boundary', 'locator'], entry.entry_id);
    const source = sources.get(edition.source_id);
    if (!source?.brand || source.brand !== primary.brand || sourceIds.has(edition.source_id) ||
        Object.keys(edition).some(key => !EDITION_FIELDS.has(key)) || !Array.isArray(edition.models) || !edition.models.length) {
      throw new Error(`分册证据来源、机型或字段无效：${entry.entry_id}/${edition.source_id}`);
    }
    validateEvidenceScope(edition, source, entry.entry_id);
    if (entry.controller_row_codes !== undefined || edition.controller_row_codes !== undefined) {
      if (!isControllerCell(edition.controller_row_codes) ||
          JSON.stringify(edition.controller_row_codes) !== JSON.stringify(entry.controller_row_codes) ||
          !primaryText.split('\n').includes('- 手册要点：' + edition.summary)) {
        throw new Error('分册控制器码栏、显示项和说明必须逐项与已核主行一致：' + entry.entry_id);
      }
    }
    const webSupplement = edition.corroborates_web_source === true;
    if (edition.corroborates_web_source !== undefined) {
      const primaryKeys = new Set(primaryModels.map(archiveModelKey));
      const sourceKeys = new Set(source.models?.map(archiveModelKey));
      const webKeys = new Set(primary.models?.map(archiveModelKey));
      const hash = /^[a-f0-9]{64}$/;
      if (!webSupplement || editions.length !== 1 || edition.required_manual_number || primary.manual_pdf_pages ||
          !hash.test(primary.html_sha256 ?? '') || !hash.test(source.manual_sha256 ?? '') || !source.manual_pdf_pages ||
          /\.pdf$/i.test(new URL(primary.url).pathname) || !/\.pdf$/i.test(new URL(source.url).pathname) ||
          edition.models.length !== primaryKeys.size || edition.models.length !== sourceKeys.size || edition.models.length !== webKeys.size ||
          edition.models.some(model => !primaryKeys.has(archiveModelKey(model)) || !sourceKeys.has(archiveModelKey(model)) || !webKeys.has(archiveModelKey(model)))) {
        throw new Error(`厂家网页补充纸本证据须核实原网页、原PDF及完全相同的机型：${entry.entry_id}/${edition.source_id}`);
      }
    }
    for (const model of edition.models) {
      const key = modelKey(model);
      const previous = modelEditions.get(key);
      const numbers = sourceManuals(source);
      if (previous && !webSupplement && (!edition.required_manual_number || !previous.length || numbers.some(number => previous.includes(number)))) {
        throw new Error(`同型号的补充分册须以独立手册编号区分：${entry.entry_id}/${model}`);
      }
      modelEditions.set(key, previous?.length ? previous.concat(numbers) : numbers);
    }
    sourceIds.add(edition.source_id);
    // Enumerate physical and printed pages in matching order. Every page must have a recorded review.
    const pageList = edition.locator.match(/^PDF物理第([1-9]\d*(?:、[1-9]\d*)*)页，印刷第([A-Z0-9]+(?:-[A-Z0-9]+)*(?:、[A-Z0-9]+(?:-[A-Z0-9]+)*)*)页$/);
    const unprinted = edition.locator.match(/^PDF物理第([1-9]\d*(?:、[1-9]\d*)*)页，原件未印页码$/);
    const tagged = isRimTreadEntry(entry.entry_id) ? rimPages(edition, source, entry.entry_id) : undefined;
    const pages = tagged ?? (pageList ?? unprinted)?.[1].split('、') ?? [];
    const count = source.manual_pdf_pages ?? source.pdf_pages;
    if (!source.verified_html_chapters && (!pages.length || !Number.isInteger(count) ||
        (pageList && pages.length !== pageList[2].split('、').length) || new Set(pages).size !== pages.length ||
        pages.some(page => Number(page) > count! || !source.verified_pdf_pages?.[page]?.trim()))) {
      throw new Error(`分册物理页或印刷页缺失、越界或未登记核对：${entry.entry_id}/${edition.source_id}`);
    }
    const prefix = `- 分册依据：${edition.source_id}｜${edition.locator}`;
    const citation = citations.find(line => line === prefix || line.startsWith(prefix + '｜'));
    if (!citation) throw new Error(`知识卡缺少对应的分册依据及准确页码：${entry.entry_id}/${edition.source_id}`);
    if (source.verified_html_chapters) validateElectronicCitation(source, edition.locator, citation, entry.entry_id);
    const { root, pdf, href } = sourceLink(source);
    const links = [...citation.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
    if (links.some(url => pdf ? !pages.some(page => url === href + '#page=' + page)
      : url !== root && !url.startsWith(root + '/')) || (pdf && !links.length) ||
        (webSupplement && pages.some(page => !links.includes(href + '#page=' + page)))) {
      throw new Error(`分册章节链接不属于所引手册：${entry.entry_id}/${edition.source_id}`);
    }
    const projection: ArchiveEntry = { ...edition, entry_id: entry.entry_id, title: entry.title, brand: source.brand,
      model: edition.models.join(' / '), knowledge_path: entry.knowledge_path, entry_type: entry.entry_type, status: source.verified_html_chapters ? '已对照网页正文。' : '引用选页已核对。' };
    let editionFigures = figures.get(edition.source_id) ?? [];
    // A book can reuse one exact lookup only after independent page,
    // model, issue, and answer verification. Its evidence stays separate.
    const sameCell = citation === prefix + '｜同表同值';
    if (citation.includes('｜同表同值')) {
      const main = primaryText.split('\n').filter(line => /^- 图表(?:查值|边界)：/.test(line));
      const fields = main[0]?.slice('- 图表查值：'.length).split('｜');
      if (!sameCell || entry.entry_type !== '机型资料' || !entry.required_manual_number || !edition.required_manual_number ||
          !primary.manual_pdf_pages || !source.manual_pdf_pages || !(pageList || tagged) || editionFigures.length ||
          !entry.models || edition.models.some(model => !primaryModels.includes(model)) ||
          main.length !== 1 || !main[0].startsWith('- 图表查值：') || fields.length !== 2 ||
          fields[1] !== edition.summary || fields[0].split('＋').some(group => group.split('、').some(term => term.trim().length < 2))) {
        throw new Error('同表同值须逐册核对唯一图表、机型、完整读数及条件：' + entry.entry_id + '/' + edition.source_id);
      }
      editionFigures = main;
    }
    // Checked comparisons use the code for documentary lookup across the cited rows.
    const boundaryLabel = '- 图表边界：';
    const comparisonCodes = entry.entry_type === '资料核验' && pages.length > 1
      ? primaryCodes.filter(code => editionFigures.some(line => line.startsWith(boundaryLabel) &&
        line.slice(boundaryLabel.length).split('｜', 1)[0].split(/[＋、]/).includes(code)))
      : [];
    const text = [`- 手册要点：${edition.summary}`, ...editionFigures,
      ...(edition.controller_row_codes ? ['- 故障码：' + edition.controller_row_codes.join('、')] : []),
      ...(comparisonCodes.length ? [`- 故障码：${comparisonCodes.join('、')}`] : []),
      ...(troubleshooting.get(edition.source_id) ?? []), `- 适用范围：${edition.scope_boundary}`,
      (sameCell ? prefix : citation).replace('- 分册依据：', '- 依据 ')].join('\n');
    const view = evidenceChunk(projection, source, heading, text, undefined, pagesOf);
    if (webSupplement) view.corroboratesWebSource = true;
    return view;
  });
}

// Preserve the UTF-8 replacement and BOM semantics of readArchiveEntryParts.
// Retain valid raw bytes so unchanged reloads can hash the disk input directly.
// Changed data is always parsed from the very same read as its digest.
const validUtf8 = typeof process !== 'undefined' ? process.getBuiltinModule?.('node:buffer')?.isUtf8 : undefined;

// A reload rechecks almost 2 GB of files. Give readFileSync a bounded,
// per-pass buffer for successive large regular files. Small files and
// unbounded inputs keep their own storage. Older Node versions ignore the
// allocator option and still return an independent buffer.
function snapshotBuffer() {
  let slab: Buffer | undefined;
  return (bytes: number) => {
    const unit = 1024 * 1024;
    if (bytes < 65536 || bytes > 36 * unit) return Buffer.allocUnsafeSlow(bytes);
    if (!slab || slab.length < bytes) slab = Buffer.allocUnsafeSlow(Math.ceil(bytes / unit) * unit);
    return slab;
  };
}

function readCardBytes(file: string, buffer?: ReturnType<typeof snapshotBuffer>): string | Buffer {
  const bytes = buffer ? fs.readFileSync(file, { buffer }) : fs.readFileSync(file);
  return typeof bytes === 'string' || validUtf8?.(bytes) ? bytes : bytes.toString('utf8');
}

function* snapshotPartStream(directory: string, singlePartPerFile = false) {
  // Standalone readers expose these bytes after validation. The snapshot
  // reader consumes one shard at a time and retains only compressed data.
  const buffer = !singlePartPerFile && zstd?.zstdCompressSync ? snapshotBuffer() : undefined;
  const files = archiveEntryFiles(directory);
  for (const [i, file] of files.entries()) {
    const raw = readCardBytes(path.join(directory, file), buffer);
    const separator = raw.length > 0 && i + 1 < files.length &&
      (typeof raw === 'string' ? !raw.endsWith('\n') : raw[raw.length - 1] !== 10);
    if (separator && singlePartPerFile) yield raw.toString() + '\n';
    else {
      yield raw;
      if (separator) yield '\n';
    }
  }
}

function archiveInputs<T extends Iterable<string | Buffer | SnapshotShard>>(archiveRoot: string, readParts: (directory: string) => T) {
  const index = path.join(archiveRoot, '农用拖拉机知识库');
  return {
    sourcesText: fs.readFileSync(path.join(index, 'sources.json'), 'utf8'),
    rolesText: readRoleSidecar(index),
    parts: readParts(index),
  };
}

function documentReader(archiveRoot: string, buffer?: ReturnType<typeof snapshotBuffer>) {
  // On Windows, ask the OS to resolve the whole path instead of stat-ing
  // each ancestor in JS. Check both the logical and resolved containment.
  const real = typeof process !== 'undefined' && process.platform === 'win32'
    ? fs.realpathSync.native ?? fs.realpathSync : fs.realpathSync;
  const realArchiveRoot = real(archiveRoot);
  return (file: string, id: string) => {
    const relative = path.relative(archiveRoot, file);
    const realRelative = path.relative(realArchiveRoot, real(file));
    if ([relative, realRelative].some((rel) => rel.startsWith(`..${path.sep}`) || rel === '..' || path.isAbsolute(rel)) || !file.endsWith('.md')) {
      throw new Error(`知识文档必须位于整理后的知识库内：${id}`);
    }
    return readCardBytes(file, buffer);
  };
}

/** Independent scans for audits and exports. Use the same parser and
 * source, role, model and duplicate checks as loadArchive. A later record
 * can invalidate the scan, so publish results only after this returns.
 * Does not replace the active retrieval vocabulary or retain raw files. */
export function scanArchive(consume: (row: KnowledgeChunk, sourceModel: string | undefined) => void, archiveRoot = ARCHIVE_ROOT) {
  const inputs = archiveInputs(archiveRoot, directory => snapshotPartStream(directory));
  const result = validateArchive(inputs, documentReader(archiveRoot, validUtf8 ? snapshotBuffer() : undefined), undefined, consume);
  return { sources: result.sources, fileCount: result.fileCount };
}

/** Standalone readers still get independent records, including the original
 * index text on demand. Snapshot consumers never need to join every part. */
export function loadArchive(archiveRoot = ARCHIVE_ROOT, options: { configureModels?: boolean } = {}) {
  // Keep the original bytes until an export actually requests the text.
  // Validation decodes a shard at a time. No second read of a mutable file.
  const inputs = archiveInputs(archiveRoot, directory => Array.from(snapshotPartStream(directory, true)));
  let decoded: string[] | undefined;
  // Handoff readers may need a second pass, but a concatenated index can
  // exceed V8's string limit. Iterate the validated bytes even if another
  // caller materializes the legacy entryParts getter between two yields.
  function* iterateEntryParts() {
    for (let i = 0; i < (decoded ?? inputs.parts).length; i++) {
      yield (decoded ?? inputs.parts)[i].toString();
    }
  }
  function entryParts() {
    if (!decoded) {
      decoded = Array.from(iterateEntryParts());
      inputs.parts.length = 0;
    }
    return decoded;
  }
  const result = validateArchive(inputs, documentReader(archiveRoot));
  if (options.configureModels !== false) configureIndexedModels(archiveRecords(result.chunks), result.sources);
  return { ...result, iterateEntryParts, indexTexts: {
    'sources.json': inputs.sourcesText,
    get 'entries.jsonl'() { return entryParts().join(''); },
  }, get entryParts() { return entryParts(); } };
}

interface VerifiedDocument {
  id: string;
  digest: string;
  // All primary and alternate sources used anywhere in this file.
  dependencies: Map<string, string>;
}
// The logical order lives in chunks. Check each full shard and every
// card and source dependency before reusing a range of frozen records.
interface ArchiveRange { digest: string; start: number; end: number; files: Set<string> }
interface SnapshotArchive extends ReturnType<typeof validateArchive> {
  indexDigests: { 'sources.json': string; 'entries.jsonl': string };
  rolesDigest: string;
  sourceDataDigest: string;
  ranges: readonly ArchiveRange[];
  documents: Map<string, VerifiedDocument>;
  cwd: string;
}

// On a reload, an unchanged index still has to be read byte-for-byte.
// A changed card or source may subsequently require some of those original
// rows. Keep a lossless shard until then, not the entire raw index. Do not
// reread a changing path. The browser and small/string inputs need no codec.
interface SnapshotShard {
  digest: string;
  raw: string | Buffer;
  packed?: boolean;
}
const retainedShards = new WeakMap<ArchiveRange, SnapshotShard>();
const zstd = typeof process === 'undefined' ? undefined : process.getBuiltinModule?.('node:zlib');

function* retainShards(parts: Iterable<string | Buffer>, result: SnapshotShard[], previous?: SnapshotArchive) {
  for (const part of parts) {
    const digest = hashKnowledgeSnapshotInput(part);
    const old = previous?.ranges[result.length];
    if (typeof part !== 'string' && part.length >= 65536 && zstd?.zstdCompressSync) {
      const cached = old && retainedShards.get(old);
      if (cached?.digest === digest) result.push(cached);
      else {
        const raw = zstd.zstdCompressSync(part, { params: { [zstd.constants.ZSTD_c_compressionLevel]: 1 } });
        const record = { digest, raw, packed: true };
        if (old?.digest === digest) retainedShards.set(old, record);
        result.push(record);
      }
    } else {
      // A large input may have shrunk between fstat and read. A short
      // return can still be a view into a reusable slab.
      const raw = typeof part === 'string' || !zstd?.zstdCompressSync ? part : Buffer.from(part);
      result.push({ digest, raw });
    }
    yield part;
  }
}

function readShard(shard: SnapshotShard) {
  if (!shard.packed) return shard.raw;
  const bytes = zstd!.zstdDecompressSync(shard.raw);
  if (hashKnowledgeSnapshotInput(bytes) !== shard.digest) throw new Error('重载知识分片校验失败');
  return bytes;
}

/** The caller owns the previous, successfully published generation. Compare
 * bytes of all its inputs, including unversioned sidecars and bodies. Paths
 * are checked again before every read, even if the content is identical.
 * On a changed body, validate the exact bytes just read, never a second read. */
export function readSnapshotArchive(previous?: SnapshotArchive): SnapshotArchive {
  // A cold server can hash, validate and release each index shard before
  // reading the next. Reloads still compare every byte to the published
  // generation first. The preview has no built-in hash and uses its own
  // exact, portable digest. Never open an input twice for the same read.
  const coldHash = !previous && typeof process !== 'undefined'
    ? process.getBuiltinModule?.('node:crypto')?.createHash('sha256') : undefined;
  const ranges: ArchiveRange[] = [];
  function* coldParts(directory: string) {
    for (const part of snapshotPartStream(directory)) {
      coldHash!.update(part);
      ranges.push({ digest: hashKnowledgeSnapshotInput(part), start: 0, end: 0, files: new Set() });
      yield part;
    }
  }
  const inputs = archiveInputs(ARCHIVE_ROOT, directory => coldHash ? coldParts(directory) : snapshotPartStream(directory));
  const retained: SnapshotShard[] = [];
  const indexDigests = {
    'sources.json': hashKnowledgeSnapshotInput(inputs.sourcesText),
    'entries.jsonl': coldHash ? '' : hashArchiveParts(retainShards(inputs.parts, retained, previous)),
  };
  // For parsed JSON/JSONL only, CRLF and LF are the same separator.
  // Newlines inside a valid JSON string are escaped, so these replacements
  // cannot change a source, role, condition or locator. Keep indexDigests
  // byte-exact for graph identity and still check every card on every reload.
  const rolesDigest = hashKnowledgeSnapshotInput(inputs.rolesText.replace(/\r\n/g, '\n'));
  const sourceDataDigest = inputs.sourcesText.includes('\r\n')
    ? hashKnowledgeSnapshotInput(inputs.sourcesText.replace(/\r\n/g, '\n')) : indexDigests['sources.json'];
  const read = documentReader(ARCHIVE_ROOT, validUtf8 ? snapshotBuffer() : undefined);
  const cwd = process.cwd();
  const bodies = new Map<string, string | Buffer>();
  const documents = new Map<string, VerifiedDocument>();
  const prior = previous && cwd === previous.cwd && rolesDigest === previous.rolesDigest &&
    Object.isFrozen(previous.chunks) ? previous : undefined;
  const sameIndex = prior && indexDigests['entries.jsonl'] === prior.indexDigests['entries.jsonl'];
  const matches: (ArchiveRange | undefined)[] = [];
  if (prior) {
    const sameSources = sourceDataDigest === prior.sourceDataDigest;
    const currentSources = new Map<string, string>();
    if (!sameSources) {
      const items: unknown = JSON.parse(inputs.sourcesText);
      if (Array.isArray(items)) for (const source of items) {
        if (source && typeof source.source_id === 'string') {
          currentSources.set(source.source_id, hashKnowledgeSnapshotInput(JSON.stringify(source)));
        }
      }
    }
    const retain = new Map<string, VerifiedDocument>();
    if (sameIndex) {
      for (const [file, document] of prior.documents) retain.set(file, document);
    } else {
      // A card may span several shards. Always revalidate it in full when
      // a changed shard mentions it. Do not read removed files purely on
      // behalf of the preceding generation.
      const priorRanges = new Map(prior.ranges.map(range => [range.digest, range]));
      const changed = new Set<string>();
      const seen = new Set<string>();
      for (const part of retained) {
        const { digest } = part;
        const range = priorRanges.get(digest);
        ranges.push({ digest, start: 0, end: 0, files: new Set() });
        matches.push(range);
        if (range) {
          for (let i = range.start; i < range.end; i++) {
            const relative = prior.chunks[i].source;
            if (seen.has(relative)) continue;
            seen.add(relative);
            const file = path.resolve(cwd, relative);
            const document = prior.documents.get(file);
            if (document) retain.set(file, document);
          }
        } else {
          for (const line of readShard(part).toString().split('\n')) {
            if (!line.trim()) continue;
            const value: unknown = JSON.parse(line);
            if (value && typeof value === 'object' && 'knowledge_path' in value &&
                typeof value.knowledge_path === 'string') changed.add(path.resolve(cwd, value.knowledge_path));
          }
        }
      }
      for (const file of changed) retain.delete(file);
    }
    for (const [file, previousDocument] of retain) {
      const body = read(file, previousDocument.id);
      const stable = sameSources || (previousDocument.dependencies.size > 0 &&
        [...previousDocument.dependencies].every(([id, hash]) => currentSources.get(id) === hash));
      if (stable && hashKnowledgeSnapshotInput(body) === previousDocument.digest) documents.set(file, previousDocument);
      // Only changed bodies outlive this read. Preserve their exact
      // validated bytes before the same slab is filled by the next card.
      else bodies.set(file, typeof body === 'string' ? body : Buffer.from(body));
    }
    if (sameIndex && sameSources && !bodies.size) {
      return indexDigests['sources.json'] === prior.indexDigests['sources.json']
        ? prior : { ...prior, indexDigests };
    }
  }
  if (!coldHash && !ranges.length) for (const { digest } of retained) {
    // Equal concatenated bytes do not imply equal shard boundaries.
    const samePart = prior?.ranges[ranges.length];
    matches.push(samePart?.digest === digest ? samePart : undefined);
    ranges.push({ digest, start: 0, end: 0, files: new Set() });
  }
  for (const [i, range] of ranges.entries()) {
    if (retained[i].packed) retainedShards.set(range, retained[i]);
  }
  const data = validateArchive({ ...inputs, parts: coldHash ? inputs.parts : retained }, (file, id) => {
    const body = bodies.get(file) ?? read(file, id);
    bodies.delete(file);
    documents.set(file, { id, digest: hashKnowledgeSnapshotInput(body), dependencies: new Map() });
    return body;
  }, { prior, ranges, matches, documents, sameIndex });
  if (coldHash) indexDigests['entries.jsonl'] = coldHash.digest('hex');
  return { ...data, fileCount: documents.size, indexDigests, rolesDigest, sourceDataDigest, ranges, documents, cwd };
}

interface SnapshotRows {
  ranges: ArchiveRange[];
  matches: (ArchiveRange | undefined)[];
  prior?: SnapshotArchive;
  sameIndex?: boolean;
  documents: ReadonlyMap<string, VerifiedDocument>;
}

// A large manual repeats the same model lists and applicability text for
// thousands of rows. Intern immutable strings within the current read only.
// A standalone caller owns each mutable array, even for identical models.
function archiveStrings(frozen: boolean) {
  const strings = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let lastModels: string[] | undefined;
  function intern(value: string) {
    const seen = strings.get(value);
    if (seen !== undefined) return seen;
    strings.set(value, value);
    return value;
  }
  function share(row: KnowledgeChunk) {
    row.source = intern(row.source);
    if (row.model) row.model = intern(row.model);
    if (row.entryType) row.entryType = intern(row.entryType);
    if (row.requiredManualNumber) row.requiredManualNumber = intern(row.requiredManualNumber);
    if (row.requiredManualIssue) row.requiredManualIssue = intern(row.requiredManualIssue);
    if (row.status) row.status = intern(row.status);
    if (row.scopeBoundary) row.scopeBoundary = intern(row.scopeBoundary);
    if (frozen && row.models) {
      // Consecutive cells of a table commonly share every model. Compare
      // the full ordered list, including aliases, before reusing it.
      if (lastModels && lastModels.length === row.models.length &&
          row.models.every((model, i) => model === lastModels![i])) {
        row.models = lastModels;
        return;
      }
      const key = JSON.stringify(row.models);
      const previous = lists.get(key);
      if (previous) row.models = previous;
      else {
        Object.freeze(row.models);
        lists.set(key, row.models);
      }
      lastModels = row.models;
    }
  }
  return share;
}

// On a body-only reload the logical JSONL digest was already checked.
// Find nonblank rows in that same input. Defer UTF-8 decoding until the
// owning card actually needs validation. Line breaks are ASCII in UTF-8.
// A cold load still benefits from decoding and splitting whole parts.
function* unchangedIndexLines(part: Buffer): Generator<string | Buffer> {
  let start = 0;
  while (start < part.length) {
    const lf = part.indexOf(10, start);
    const end = lf < 0 ? part.length : lf && part[lf - 1] === 13 ? lf - 1 : lf;
    if (end > start) {
      if (part[start] === 123) yield part.subarray(start, end);
      else yield part.toString('utf8', start, end);
    }
    if (lf < 0) break;
    start = lf + 1;
  }
}

/** Only indexed entry sections are loaded; raw manuals, READMEs and pending lists are excluded. */
function validateArchive({ sourcesText, rolesText, parts }: ReturnType<typeof archiveInputs>, read: ReturnType<typeof documentReader>,
  snapshot?: SnapshotRows, consume?: (row: KnowledgeChunk, sourceModel: string | undefined) => void) {
  const sources: unknown = JSON.parse(sourcesText);
  if (!Array.isArray(sources)) throw new Error('sources.json 必须是数组');
  const sourceMap = new Map<string, ArchiveSource>();
  for (const value of sources) {
    requireStrings(value, ['source_id', 'path', 'url', 'version', 'scope_boundary'], 'sources.json');
    const source = value as ArchiveSource;
    if (!isArchiveId(source.source_id)) throw new Error(`来源编号无效：${source.source_id}`);
    if (source.models !== undefined && (!Array.isArray(source.models) || !source.models.length ||
      source.models.some((model) => typeof model !== 'string' || !model.trim()))) {
      throw new Error(`知识来源机型列表无效：${source.source_id}`);
    }
    if (source.verified_html_chapters !== undefined) {
      const chapters = source.verified_html_chapters;
      const root = source.url.replace(/\/$/, '');
      if (!chapters || typeof chapters !== 'object' || Array.isArray(chapters) || !Object.keys(chapters).length ||
        source.manual_pdf_pages !== undefined || source.pdf_pages !== undefined || !/^https:\/\//.test(root) || /\.pdf$/i.test(new URL(root).pathname) ||
        Object.entries(chapters).some(([locator, chapter]) => !locator.trim() || !chapter ||
          typeof chapter.url !== 'string' || !chapter.url.startsWith(root + '/') || !/^[a-f0-9]{64}$/.test(chapter.sha256))) {
        throw new Error(`电子手册章节登记无效：${source.source_id}`);
      }
    }
    if (source.emission_stage !== undefined && !['国三', '国四'].includes(source.emission_stage)) {
      throw new Error(`知识来源排放阶段无效：${source.source_id}`);
    }
    if (source.required_manual_issue !== undefined && !sourceInfo(source).issues.has(source.required_manual_issue)) throw new Error('手册版次与来源不符：' + source.source_id);
    if (source.required_market !== undefined) {
      const market = source.required_market;
      const exportLabel = source.version.includes('简体中文出口版') ? '简体中文出口版' : '英文出口版';
      const regionalLabel = market === 'AR' ? '阿根廷版' : market === 'MX' ? '墨西哥及出口版' : market === 'SA' ? '南美洲版' : market === 'EXPORT' ? exportLabel : market === 'CN' ? '中国版' : undefined;
      const identifiable = regionalLabel ? source.version.includes(regionalLabel) && sourceManuals(source).some(id => /^OM[A-Z]+\d+$/.test(id)) :
        market === 'AU' ? /澳大利亚版/.test(source.version) :
        market === 'NA' ? /北美(?:出口)?版/.test(source.version) && sourceManuals(source).some(id => /^OM[A-Z]+\d+$/.test(id)) :
        market === 'US' ? /美国版/.test(source.version) && (/\b(?:TC|6F)\d{3}-\d{4}-\d\b/.test(source.version) ||
          source.brand === '久保田' && /\b(?:(?:3[BCNS])\d{3}-\d{4}-\d|32821-1957-8)\b/.test(source.version) ||
          source.brand === 'LS' && /\b52121611\/19\b/.test(source.version) &&
          source.models?.every(model => model === 'MT122' || model === 'MT125')) :
        sourceManuals(source).some(id =>
          market === 'EU' ? /^OM[A-Z]+\d+$/.test(id) : market === 'JP' &&
            (/^3J\d{3}-\d{4}-\d$/.test(id) || source.brand === '约翰迪尔' &&
              /日本出口版/.test(source.version) && /^OM[A-Z]+\d+$/.test(id)));
      if (!source.models?.length || !identifiable) {
        throw new Error('市场限定须登记机型与可识别的手册版次：' + source.source_id);
      }
    }
    if (source.require_explicit_brand !== undefined && (typeof source.require_explicit_brand !== 'boolean' ||
      source.require_explicit_brand && !source.brand?.trim())) {
      throw new Error(`require_explicit_brand 须为布尔值且来源有明确品牌：${source.source_id}`);
    }
    if (source.emission_stage_unknown !== undefined && (typeof source.emission_stage_unknown !== 'boolean' ||
      source.emission_stage_unknown && source.emission_stage !== undefined)) {
      throw new Error(`知识来源未知排放标记无效或与明确阶段冲突：${source.source_id}`);
    }
    if (source.configuration !== undefined && !['CAB', 'ROPS'].includes(source.configuration)) {
      throw new Error(`知识来源配置无效：${source.source_id}`);
    }
    if (source.powershift_edition !== undefined && !['full', 'partial'].includes(source.powershift_edition)) {
      throw new Error(`知识来源动力换挡版本无效：${source.source_id}`);
    }
    if (source.drive_configuration !== undefined && !['2WD', '4WD'].includes(source.drive_configuration)) {
      throw new Error(`知识来源驱动配置无效：${source.source_id}`);
    }
    if (source.model_drive_types !== undefined && (!source.model_drive_types || typeof source.model_drive_types !== 'object' ||
      Array.isArray(source.model_drive_types) || !Object.keys(source.model_drive_types).length ||
      Object.entries(source.model_drive_types).some(([model, drive]) => !source.brand?.trim() || !source.models?.includes(model) ||
        !['2WD', '4WD'].includes(drive) || (source.drive_configuration && source.drive_configuration !== drive)))) {
      throw new Error(`来源驱动型式表与登记型号不符：${source.source_id}`);
    }
    if (source.allow_reference_without_machine_serial !== undefined &&
        (typeof source.allow_reference_without_machine_serial !== 'boolean' || !source.minimum_machine_serial)) {
      throw new Error(`缺少整机序列号时的资料引用设置无效：${source.source_id}`);
    }
    if (source.minimum_machine_serial !== undefined &&
        (!isManualMinimumSerial(source.minimum_machine_serial) || !source.models?.length)) {
      throw new Error(`知识来源整机序列号范围无效：${source.source_id}`);
    }
    if (source.maximum_machine_serial !== undefined &&
        (!source.minimum_machine_serial || !isManualMinimumSerial(source.maximum_machine_serial) ||
         !serialIsInEdition(source.maximum_machine_serial, source.minimum_machine_serial))) {
      throw new Error(`知识来源终止整机序列号无效：${source.source_id}`);
    }
    if (sourceMap.has(source.source_id)) throw new Error(`来源编号重复：${source.source_id}`);
    sourceMap.set(source.source_id, source);
  }

  const sourceDigests = new Map<string, string>();
  if (snapshot) for (const [id, source] of sourceMap) {
    sourceDigests.set(id, hashKnowledgeSnapshotInput(JSON.stringify(source)));
  }
  const modelKeys = new Map<string, string>();
  function modelKey(name: string) {
    let key = modelKeys.get(name);
    if (key === undefined) {
      key = archiveModelKey(name);
      modelKeys.set(name, key);
    }
    return key;
  }
  const sidecar = parseRoleSidecar(rolesText);
  const documents = new Map<string, { sections: ReturnType<typeof parseArchiveSections>; inheritedScope?: string }>();
  const chunks: KnowledgeChunk[] = [];
  const ids = new Set<string>();
  const share = archiveStrings(!!snapshot);
  // Most adjacent cells come from the same page. Never cache a mutable caller's result.
  const pageCache = new Map<string, ReturnType<typeof parsePages>>();
  const pagesOf = (locator: string) => {
    if (!pageCache.has(locator)) {
      const parsed = parsePages(locator);
      if (pageCache.size >= 8192) pageCache.clear();
      pageCache.set(locator, parsed && Object.freeze(parsed));
    }
    const parsed = pageCache.get(locator);
    return snapshot || !parsed ? parsed : { ...parsed };
  };
  let partIndex = -1;
  const paths = new Map<string, string>();
  const cwd = process.cwd();
  function resolveCard(relative: string) {
    let absolute = paths.get(relative);
    if (absolute === undefined) {
      absolute = path.resolve(cwd, relative);
      paths.set(relative, absolute);
    }
    return absolute;
  }
  for (const item of parts) {
    partIndex++;
    // A reload owns its buffer list after the digest and range checks.
    // Standalone exports keep all raw parts for indexTexts and entryParts.
    if (snapshot && Array.isArray(parts)) parts[partIndex] = '';
    const range = snapshot?.ranges[partIndex];
    if (range) range.start = chunks.length;
    const match = snapshot?.matches[partIndex];
    // A body-only edit normally affects a small minority of shards. The
    // digest fixes row order, and retained document identity attests to
    // every byte, source dependency, sidecar and path check above.
    const priorArchive = snapshot?.prior;
    if (match && range && snapshot && priorArchive &&
        [...match.files].every(file => snapshot.documents.has(file) &&
          snapshot.documents.get(file) === priorArchive.documents.get(file))) {
      for (let i = match.start; i < match.end; i++) {
        const row = priorArchive.chunks[i];
        if (ids.has(row.entryId!)) throw new Error('知识条目编号重复：' + row.entryId);
        ids.add(row.entryId!);
        chunks.push(row);
      }
      range.files = match.files;
      range.end = chunks.length;
      continue;
    }
    const part = typeof item === 'string' || !('raw' in item) ? item : readShard(item);
    let offset = snapshot?.sameIndex ? chunks.length : match?.start;
    for (const raw of offset !== undefined && typeof part !== 'string'
      ? unchangedIndexLines(part) : part.toString().split('\n')) {
      if (typeof raw === 'string' && !raw.trim()) continue;
      const prior = offset === undefined ? undefined : snapshot?.prior?.chunks[offset++];
      if (prior && snapshot?.prior) {
        const file = resolveCard(prior.source);
        range?.files.add(file);
        if (snapshot.documents.has(file) && snapshot.documents.get(file) === snapshot.prior.documents.get(file)) {
          if (ids.has(prior.entryId!)) throw new Error('知识条目编号重复：' + prior.entryId);
          ids.add(prior.entryId!);
          chunks.push(prior);
          continue;
        }
      }
      const line = raw.toString();
      const value: unknown = JSON.parse(line);
      requireStrings(value, ['entry_id', 'source_id', 'brand', 'model', 'title', 'knowledge_path', 'locator', 'status', 'entry_type'], 'entries.jsonl');
      const entry = value as ArchiveEntry;
      const tagged = sidecar.get((entry as { entry_id?: string }).entry_id ?? '');
      if (tagged) {
        const clash = Object.keys(tagged).filter((key) => key in entry);
        if (clash.length) throw new Error(`entry-roles.jsonl与entries.jsonl重复填写：${entry.entry_id}`);
        Object.assign(entry, tagged);
      }
      if (!isArchiveId(entry.entry_id) || !isArchiveId(entry.source_id)) throw new Error(`知识条目编号无效：${entry.entry_id}`);
      if (!ENTRY_TYPES.includes(entry.entry_type!)) throw new Error(`知识条目类别无效：${entry.entry_id}`);
      const roleError = entryRoleSchemaError(entry);
      if (roleError) throw new Error(`知识条目角色/风险字段无效：${entry.entry_id}：${roleError}`);
      if (ids.has(entry.entry_id)) throw new Error(`知识条目编号重复：${entry.entry_id}`);
      ids.add(entry.entry_id);
      const source = sourceMap.get(entry.source_id);
      if (!source) throw new Error(`知识条目来源不存在：${entry.entry_id}`);
      if (source.brand !== undefined && entry.brand !== source.brand && entry.brand !== source.brand_label) {
        throw new Error(`知识条目品牌须与来源主品牌或原标签一致：${entry.entry_id}`);
      }

      validateEvidenceScope(entry, source, entry.entry_id);
      if (isRimTreadEntry(entry.entry_id)) rimPages(entry, source, entry.entry_id);
      const file = resolveCard(entry.knowledge_path);
      range?.files.add(file);
      let document = documents.get(file);
      if (!document) {
        const sections = parseArchiveSections(read(file, entry.entry_id).toString());
        // Every indexed section of this file uses the same checked path and introduction.
        const inheritedScope = sections.get('来源与适用范围')?.text.split('\n')
          .filter((line) => /^- (仅适用|型号：|适用：|资料性质：|整理日期：)/.test(line)).join('\n');
        document = { sections, inheritedScope };
        documents.set(file, document);
      }
      const section = document.sections.get(entry.entry_id);
      if (!section?.text) throw new Error(`索引对应的知识章节缺失：${entry.entry_id}`);
      document.sections.delete(entry.entry_id);
      if (snapshot) {
        const document = snapshot.documents.get(file)!;
        document.dependencies.set(entry.source_id, sourceDigests.get(entry.source_id)!);
        if (Array.isArray(entry.edition_evidence)) for (const view of entry.edition_evidence) {
          const digest = sourceDigests.get(view?.source_id);
          if (digest) document.dependencies.set(view.source_id, digest);
        }
      }
      const citations: string[] = [];
      const figures: string[] = [];
      const troubleshooting: string[] = [];
      let primaryText = section.text;
      if (entry.edition_evidence !== undefined || primaryText.includes('- 分册')) {
        const mainLines: string[] = [];
        for (const line of primaryText.split('\n')) {
          if (line.startsWith('- 分册依据：')) citations.push(line);
          else if (/^- 分册图表(?:查值|边界)：/.test(line)) figures.push(line);
          else if (line.startsWith('- 分册故障表：')) troubleshooting.push(line);
          else mainLines.push(line);
        }
        if (citations.length || figures.length || troubleshooting.length) primaryText = mainLines.join('\n').trim();
      }
      if (source.verified_html_chapters) validateElectronicCitation(source, entry.locator, primaryText, entry.entry_id);
      // When the main and edition bodies have been separated, keeping a
      // sliced heading alone can otherwise pin the entire original book.
      // Rebuild only on exact equality, retaining any nonstandard heading.
      const canonical = primaryText === section.text ? undefined : entry.entry_id + '｜' + entry.title;
      const heading = canonical === section.heading ? canonical : section.heading;
      const primary = evidenceChunk(entry, source, heading, primaryText, document.inheritedScope, pagesOf);
      if (entry.edition_evidence !== undefined || citations.length || figures.length || troubleshooting.length) {
        primary.editionEvidence = loadEditionEvidence(entry, source, sourceMap, modelKey, heading, citations, figures, troubleshooting, primaryText,
          primary.faultCodes ?? [], pagesOf);
      }
      share(primary);
      primary.editionEvidence?.forEach(share);
      if (consume) consume(primary, source.model);
      else chunks.push(primary);
    }
    if (range) range.end = chunks.length;
  }
  for (const id of sidecar.keys()) if (!ids.has(id)) throw new Error(`entry-roles.jsonl引用的条目不存在：${id}`);
  return { chunks, fileCount: documents.size, sources: [...sourceMap.values()] };
}
