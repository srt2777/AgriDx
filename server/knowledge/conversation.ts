import { spokenNameplate, starterFreeSpin } from './operator-language';
import { cellRequest } from './table-selection';
import { isSymptomDetailAnswer } from '../diagnosis/symptom-inquiry';
import { sixMSuffix } from '../diagnosis/six-m-service';
import { correctedCode, displayReading } from '../diagnosis/electric-report';
import { compactPumpInquiry } from './compact-pump';
import { changesMachine } from '../../shared/machine-change';
import { controllerDetailAnswer } from './controller-details';
import { isDeclaredModelKey, manualNumbersIn, queryWithoutIdentity, resolveScope, type RetrievalContext } from './scope';
import { fieldDanger, observationTopic, observeTurn, type FieldReport } from '../diagnosis/field-observations';
import { requestedFaultCodes } from './fault-codes';

export interface DiagnosticHistoryMessage {
  role: string;
  content: string;
}

export interface DiagnosticContext {
  /** Latest user text, for the answer to address the current turn. */
  currentQuery: string;
  fieldReport?: FieldReport;
  /** Do not reapply the previous vehicle form or its engine and codes. */
  switchedMachine?: true;
  /** First turn belonging to the current machine, when explicitly changed. */
  vehicleStart?: number;
  /** Actual earlier user report plus an identity-only or edition-only answer. */
  completedLookup?: string;
  unavailableLookupTurns?: number;
  symptomQuery: string;
  /** Stable first symptom in the active question, excluding follow-up feedback. */
  topicRoot: string;
  /** Current user-declared applicability constraints, not a model inference. */
  conditions: string[];
  /** Symptom plus user-declared identity and current applicability constraints. */
  query: string;
  scope: RetrievalContext;
  /** A user has denied an identity and has not supplied its replacement yet. */
  clarificationNeeded: boolean;
}

const MACHINE_TYPES: [RegExp, string][] = [
  // “联合收获机 / 收获机”与“联合收割机 / 收割机”同指一类机型，用户两种说法都用；
  // 只认“收割机”时，问联合收获机不会触发机型冲突（2026-11-07 实测）。
  [/联合收割机|联合收获机|收割机|收获机|\bcombine\b/i, '联合收割机'],
  [/插秧机|\btransplanter\b/i, '插秧机'],
  [/植保机|\bsprayer\b/i, '植保机'],
  [/播种机|\bseeder\b/i, '播种机'],
  [/无人农机|无人拖拉机|\bautonomous\b/i, '无人农机'],
  [/新能源农机|电动拖拉机|电动农机|\belectric\b|new-energy/i, '新能源农机'],
  [/拖拉机|\btractor\b/i, '拖拉机'],
];

function declaredMachineType(text: string): string | undefined {
  // Document references and an explicitly attached implement do not identify
  // the primary machine. Use the same implement exception as the scope gate.
  const attached = queryWithoutIdentity(text).replace(
    // 配套 / 配装也是挂接动词（与 scope.ts 的机具例外保持一致）。
    /(?:挂接|连接|牵引|配套|配装|\bPTO\s*接)\s*(?:的\s*)?(?:收割机|收获机|插秧机|植保机|播种机|无人机|combine|transplanter|sprayer)/gi,
    ' ',
  );
  // As in scope.ts, the implement noun need not sit directly after the hitch
  // verb (e.g. 机具连接例1…气吹式播种机); strip implement nouns after the
  // first remaining hitch verb, keeping a machine named before it.
  const hitchVerbAt = attached.search(/(?:挂接|连接|牵引|配套|配装|\bPTO\s*接)/i);
  const primary = hitchVerbAt < 0 ? attached
    : attached.slice(0, hitchVerbAt) + attached.slice(hitchVerbAt)
      .replace(/(?:收割机|收获机|插秧机|植保机|播种机|无人机|combine|transplanter|sprayer)/gi, ' ');
  return MACHINE_TYPES.find(([pattern]) => pattern.test(primary))?.[1];
}

/** Remove only selection constraints. They are reattached from the latest user declaration. */
function withoutSelection(text: string): string {
  return queryWithoutIdentity(text).replace(
    /\bcab\b|\brops\b|驾驶室|防翻滚架|防翻架|\b2wd\b|\b4wd\b|两轮驱动|二轮驱动|四轮驱动|两驱|二驱|四驱|联合收割机|联合收获机|收割机|收获机|插秧机|植保机|播种机|无人农机|无人拖拉机|新能源农机|电动拖拉机|电动农机|拖拉机|\b(?:tractor|combine|transplanter|sprayer|electric|autonomous)\b/gi,
    ' ',
  ).trim();
}

function identityOnly(text: string, model?: string): boolean {
  const selection = withoutSelection(text);
  const remainder = (model ? selection.replace(/^(?:我(?:的|这台)?)?车(?:子)?是/, '') : selection).replace(
    /尚未核对|尚未确认|待核对|待确认|未核对|未确认|暂时不知道|不清楚|未知|铭牌|发动机(?:型号)?|排放(?:标准|阶段)?|完整|信息|我的|我这台|这台|那台|这辆|那辆|品牌|牌子|型号|机型|系列|平台|欧豹|具体|就是|是|为|用的|换成|换一台|另外一台|另一台|不是|而是|不对|的|[\s，,。.!！?？:：;；/]/g,
    '',
  );
  // Unknown model families are not removed by the indexed identity tokenizer.
  // A recognized short model answer still completes the previous diagnosis.
  return !remainder || Boolean(model && remainder.toLowerCase().replace(/[\s\-_/()（）]/g, '') ===
    model.toLowerCase().replace(/[\s\-_/()（）]/g, ''));
}

// A model correction between the electric T70 and a diesel 6M must retire
// incompatible observations. A bare alarm, example or edition does not.
function correctedTractor(text: string, prior?: string) {
  if (!prior) return;
  const label = text.normalize('NFKC').trim().match(/^(?:我?(?:刚才)?(?:记错|看错|说错|报错)了?|更正|不是这[个台辆]车)[，,：: ]*(?:其实|实际|我说的|型号)?(?:是|为)?\s*((?:约翰迪尔\s*)?6M-?(?:1654|1854|2104)(?:\s*\(?G4\)?)?|(?:(?:国科)?鸿鹄\s*)?T-?70)[。!！]*$/i)?.[1];
  if (label && (/^t-?70$/i.test(prior) && /6M/i.test(label) ||
      /^6m-?\d{4}/i.test(prior) && /T-?70/i.test(label))) return label;
}

function correctionText(text: string): string {
  const pattern = /(?:不是|并非|不属于)([^，,；;。\n]*?)(?:[，,；;]\s*(?:而是|是|换成)|而是)\s*/g;
  let corrected = '';
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    let prefix = corrected + text.slice(cursor, match.index);
    const denied = resolveScope(match[1], {});
    const deniedType = declaredMachineType(match[1]);
    const deniedModel = modelFromText(match[1], true, false);
    if (denied.brand || deniedModel || deniedType) {
      // Preserve observations, but do not reintroduce a superseded identity
      // from an earlier clause in this same turn. Retain unrelated constraints.
      const previous = resolveScope(prefix, {});
      prefix = deniedType ? withoutSelection(prefix) : queryWithoutIdentity(prefix);
      prefix = [prefix,
        ...(!deniedType ? previous.emissions : []),
        ...(!denied.brand && !deniedType && previous.brand ? [previous.brand] : []),
        ...(!denied.brand && !deniedModel && !deniedType ? previous.models : []),
      ].filter(Boolean).join(' ');
    } else {
      // For symptom corrections keep the established replacement semantics;
      // the retired symptom must not survive simply because it was repeated.
      prefix = '';
    }
    corrected = prefix;
    cursor = match.index! + match[0].length;
  }
  return (corrected + text.slice(cursor)).trim() || text;
}

function modelFromText(text: string, hasBrand: boolean, hasModel: boolean): string | undefined {
  const bare = text.trim().replace(/[，,。！!？?；;]+$/g, '').trim();
  // A sidewall reading in a chart conversation must not replace the tractor.
  if (/^(?:VF|IF)?\s*\d{2,3}(?:\.\d+)?(?:\/\d{2,3})?(?:R|-)\d{2}(?:\.\d+)?(?:\s*-R[1-4])?$/i.test(bare)) return;
  const known = resolveScope(text, {}).models.filter((model) => model !== '国三' && model !== '国四');
  // Preserve the operator's original spelling for an unknown model in
  // a recognized family. It must remain distinct from the nearest machine.
  if (known.length === 1 && hasBrand && bare.toLowerCase() === known[0] &&
      /^[a-z]+\d[a-z0-9]*$/i.test(bare) && !isDeclaredModelKey(known[0])) return bare;
  if (known.length) return known.join('/');
  const explicit = text.match(/(?:型号|机型)\s*(?:是|为|[:：])?\s*([a-z0-9][a-z0-9.\-_ /()（）]*\d[a-z0-9.\-_ /()（）]*|\d+[a-z0-9.\-_ /()（）]*)/i)?.[1]?.trim();
  if (explicit) return explicit;
  // Short model answers are common after the user has supplied the brand.
  if (!manualNumbersIn(bare).length && !controllerReport(bare) && hasBrand && (!hasModel || /[a-z]/i.test(bare)) && !/^(?:SPN|FMI)\s*\d/i.test(bare) &&
      /^(?=.*\d)[a-z0-9][a-z0-9.\-_ /()（）]*$/i.test(bare)) return bare;
  return undefined;
}

/** Keep the controller and the original zero padding. A decimal measurement
 * or a series name is not a fault-code reply. */
export function controllerReport(value: string) {
  if (!/\d[.]\d/.test(value)) return;
  const codes = requestedFaultCodes(value, []);
  const code = codes[0];
  if (codes.length === 1 && code.controller && /^[A-Z]{2,6}\d?$/i.test(code.controller) &&
      /^\d{3,7}\.\d{1,2}$/.test(code.number)) return code;
}

/** An isolated display reading can be disambiguated before loading any
 * equipment-specific evidence. Reject compound questions or extra numbers. */
export function isBareControllerQuestion(text: string) {
  const value = text.replace(/[\s，,：:。？?!！]/g, '');
  const reading = value
    .replace(/^(?:另一个问题|再问一个|请问)?(?:我这个|我这|那个|这个|的)?/, '')
    .replace(/^(?:仪表(?:盘)?|显示屏|屏幕)?(?:上面|上头|上边|上)?(?:显示|说是|报警码|写着|写的|是|跳出|报出|报)(?:了)?(?:一?个)?/, '')
    .replace(/^(?:故障码|报码|报警码|码)(?:是|为)?/, '');
  return /^[a-z]{2,6}\d?\d{6}\.\d{2}(?:这(?:个码|个|串数字|组数字)?|故障码|码)?(?:表示|是)?(?:什么|啥)?(?:意思|含义|码|故障|问题|怎么回事)?(?:呢|啊|吗|呀)?$/i.test(reading);
}

// A user can read the cover in several short turns. A standalone "F5"
// qualifies only the already reported publication, never an unrelated model.
function coverFragment(text: string, previous: string) {
  if (!manualNumbersIn(previous).length) return;
  const answer = text.normalize('NFKC').trim().replace(/[。！!]+$/, '');
  const issue = /^(?:印次|版次|版本)?\s*(?:是|为|:)?\s*([a-z]\d)\s*版?$/i.exec(answer);
  if (issue) return '版次 ' + issue[1].toUpperCase();
  if (/^(?:是|标的是)?(?:简体中文|简中|英文|中文|北美|欧洲|澳大利亚|出口|日本|中国|随车)(?:出口)?(?:版|机型|手册|说明书)?$/.test(answer)) return answer;
}

// No device name, symptom or publication is inferred from an absent detail.
function unavailableDetail(text: string) {
  return /^(?:我|我这|手头|暂时|现在|也|还|真|没法|目前)*(?:手册|型号|机型|说明书|印次|版本|整机序列号|序列号|配置|编号)?(?:没有|没有带|没带|找不到|不知道|不晓得|不清楚|不确定|说不准|记不清|没看清|看不清|没留意|没注意|说不上来|不在手边|不在身边|没法看|没)(?:手册|型号|机型|说明书|印次|版本|整机序列号|序列号|配置|编号|带手册|带说明书)?(?:啊|了|呢|呀)?[。！!？?]*$/.test(text.trim());
}

function editionAnswer(text: string) {
  if (manualNumbersIn(text).length !== 1) return false;
  const rest = text.normalize('NFKC').replace(/\bOM[A-Z]+[ -]?\d+[A-Z]?\b/ig, '')
    .replace(/简体中文|简中|中文|英文|英语|英语版|出口|中国版|国内版|北美|欧洲|手册|操作|说明书|随车|编号|版本|印次|版|补充|就是|上面|写着|是|的|[\s.,。:：]/g, '');
  return /^(?:[A-Z]\d)?$/i.test(rest);
}

/** A field-only user reply can complete one earlier user report on the same machine. */
function completedPrintedReport(previous: string, answer: string) {
  const field = /^(?:补充[，,:：]?\s*)?(SPN|FMI)\s*(?:是|为|[:：=#])?\s*(\d{1,7})[。.!！]?$/i.exec(answer);
  if (!field || field[1].toUpperCase() === 'FMI' && field[2].length > 2) return;
  const prior = requestedFaultCodes(previous, []);
  if (prior.length !== 1 || !prior[0].incomplete || !/^(?:SPN|FMI) /.test(prior[0].number)) return;
  const [label, digits] = prior[0].number.split(' ');
  if (label === field[1].toUpperCase() || label === 'FMI' && digits.length > 2) return;
  const code = label === 'SPN' ? `SPN ${digits} FMI ${field[2]}` : `SPN ${field[2]} FMI ${digits}`;
  return { code, topic: previous.replace(/(?<![a-z0-9_.-])(?:SPN|FMI)\s*[:：=#]?\s*\d{1,7}(?![.\da-z_])/i, code) };
}

type IdentityField = 'machineType' | 'brand' | 'model';

/** Denials invalidate a declaration; they are never positive equipment names. */
function removeDeniedIdentities(text: string, scope: RetrievalContext): { text: string; denied: Set<IdentityField> } {
  const denied = new Set<IdentityField>();
  const clean = text.replace(/(?:不是|并非|不属于)\s*([^，,。；;!?！？\n]*)/g, (whole, fragment: string) => {
    const identity = resolveScope(fragment, {});
    const model = modelFromText(fragment, Boolean(scope.brand || scope.model), false);
    const machineType = declaredMachineType(fragment);
    const brandDenied = Boolean(identity.brand || /(?:品牌|牌子)/.test(fragment) ||
      (scope.brand && fragment.trim().toLowerCase() === scope.brand.toLowerCase()));
    const typeDenied = Boolean(machineType ||
      (scope.machineType && fragment.trim().toLowerCase() === scope.machineType.toLowerCase()));
    if (brandDenied) denied.add('brand');
    if (model) denied.add('model');
    if (typeDenied) denied.add('machineType');
    return brandDenied || model || typeDenied ? '' : whole;
  });
  // Without an object, do not guess which proposed identity the user denied.
  if (/^(?:不是|不是的|不对|不对的)[。！!？?]*$/.test(text.trim())) {
    denied.add('brand');
    denied.add('model');
    denied.add('machineType');
    return { text: '', denied };
  }
  return { text: clean, denied };
}

function isContinuation(text: string): boolean {
  const clean = text.trim();
  return clean.length <= 100 && (
    /^(?:我|这个|这车|现在|那我|就|再|能|还|可不可以|能不能){0,4}(?:开一会|开回|开到|挪一下|再开|继续开|继续用|继续干|试一下|再试)/.test(clean) ||
    /^(?:那|还|也|只|只有|仅|但是|不过|现在|刚才|更正|纠正|之前说错|取消诊断|停止诊断|结束诊断|暂停诊断|先暂停|暂时暂停|故障已解决|问题已解决|已修好|补充|继续|恢复诊断|下一步|已经|已检查|检查结果|测量结果|怎么|为什么|需要|应该|能不能|可以|是否|多久|多长|多少|什么油|有什么|怎么办|会不会|是的|对|不是|请问|具体)/.test(clean) ||
    /已(?:经)?(?:检查|测量|更换|排除)|检查.*(?:正常|异常|完成)|换过|测过/.test(clean) ||
    /空载|负载|带负荷|怠速|加油门|热车|冷车|挂挡|行驶时|作业时|启动时|起动时|报警|故障码/.test(clean) ||
    /^(?:正常|异常|不正常|没问题|有问题|未检查|没检查|不确定|不太清楚|不清楚|不知道|我暂时想不起来|暂时想不起来|想不起来|可能正常也可能异常|检查过了|检查过|已检查)[。！!]*$/.test(clean) ||
    /^(?:电瓶|蓄电池|电池|冷却液泄漏|冷却液渗漏|散热器|起动机|启动机)(?:的)?(?:检查|检查结果)?(?:正常|异常|不正常|没问题|有问题|未检查|没检查|不确定)[。！!]*$/.test(clean)
  );
}

/**
 * Build retrieval context from user declarations, never from assistant suggestions.
 * Complete new questions replace old symptoms; short identity/operating-condition
 * answers retain the diagnostic question. A machine change clears old constraints.
 */
export function resolveDiagnosticContext(
  history: readonly DiagnosticHistoryMessage[],
  explicitScope: RetrievalContext = {},
  hints?: { isFeedback: (text: string) => boolean; isNewTopic: (text: string, root: string) => boolean },
): DiagnosticContext {
  // Legacy API already limits its input. Persistent sessions supply the full,
  // bounded user transcript so early symptoms and corrections remain available.
  const users = history.filter((message) => message.role === 'user');
  // Keep the exact first-turn chart question intact. A gear (e.g. B1)
  // or a tyre size isn't a second machine. Retain every explicit form
  // field so conflicting identities still fail the ordinary scope check.
  if (history.length === 1 && users.length === 1 && !hints) {
    const query = users[0].content.trim();
    const request = cellRequest(query);
    if (request) return {
      currentQuery: query, symptomQuery: query, topicRoot: query, query,
      conditions: [], clarificationNeeded: false,
      scope: { ...explicitScope, brand: explicitScope.brand?.trim() || request.brand,
        model: explicitScope.model?.trim() || request.model },
    };
  }
  const scope: RetrievalContext = {};
  let symptoms: string[] = [];
  let emissions: string[] = [];
  let configurations: string[] = [];
  let drives: string[] = [];
  let ambiguousIdentity = '';
  const pendingIdentity = new Set<IdentityField>();
  // An unbound chat may keep sending the old vehicle form after a switch.
  // Retain only declarations the user gave about the replacement vehicle.
  let switchedMachine = false;
  let vehicleStart: number | undefined;
  let currentDeclaration = '';
  let displayCode: string | undefined;
  let pendingCode = false;

  let fieldReport: FieldReport | undefined;
  let completedLookup: string | undefined;
  let unavailableLookupTurns = 0;
  let details: { base: string; report?: string; serial?: string; option?: string; attachment?: string; full: string } | undefined;
  for (const [index, message] of history.entries()) {
    if (message.role !== 'user') continue;
    completedLookup = undefined;
    const previousUnknown = unavailableLookupTurns;
    unavailableLookupTurns = 0;
    const replacement = correctedTractor(message.content, scope.model ?? (switchedMachine ? undefined : explicitScope.model));
    const switchVehicle = !!replacement || changesMachine(message.content);
    if (switchVehicle) {
      switchedMachine = true;
      vehicleStart = index;
    }
    const statement = replacement ?? message.content.trim();
    // “不是 E01” retracts a code only when the operator already reported
    // that very code on this vehicle. Keep the user's raw words for triage.
    const displayText = statement.normalize('NFKC').replace(/\s+/g, '');
    const recode = !switchVehicle && correctedCode(displayCode, displayText);
    if (recode) displayCode = recode.code;
    // Keep the starter in an explicit correction. Removing the first
    // clause alone leaves "转了不着" with no subject.
    const correction = /^(?:我(?:这个|这台)?|这车)?(?:不是|并非)(?:马达|起动机|启动机)(?:没转|不转)[，,\s]*(?:而是|是)(?:能转|转了)(?:但|却|就是)?(?:没着|不着|打不着)(?:火)?[。.!！]?$/.test(statement);
    // An explicit “不是马达不转，是空转带不动发动机” must retain its
    // subject. Removing it turns the correction into apparent wheelspin.
    const corrected = recode ? (recode.code ? '更正故障码为' + recode.code : '原报码已撤回') :
      starterFreeSpin(statement) ? statement :
      correction ? '起动机能转但发动机没着火' : correctionText(spokenNameplate(statement));
    // A bare negative after the stop check is not a correction of the
    // machine identity. It cannot establish that either part has stopped.
    const previous = history[index - 1];
    const negativeStop = /^(?:不是|不是的)[。！!？?]*$/.test(statement) &&
      previous?.role === 'assistant' && previous.content.includes('从安全位置看，车和机具都已停稳了吗？');
    const declaration = removeDeniedIdentities(negativeStop ? '无法确认是否停稳' : corrected, switchedMachine ? scope : { ...explicitScope, ...scope });
    const text = declaration.text;
    const lastDeclaration = currentDeclaration;
    currentDeclaration = text;
    for (const field of declaration.denied) pendingIdentity.add(field);
    if (declaration.denied.has('brand') && scope.model) pendingIdentity.add('model');
    if (declaration.denied.has('brand') || declaration.denied.has('machineType')) {
      delete scope.brand;
      delete scope.model;
      ambiguousIdentity = '';
    } else if (declaration.denied.has('model')) delete scope.model;
    if (declaration.denied.has('machineType')) {
      delete scope.machineType;
      // Once the primary machine type is rejected, its selection constraints
      // cannot silently qualify the replacement machine on a later turn.
      emissions = [];
      configurations = [];
      drives = [];
    }
    const code = !switchVehicle && !pendingIdentity.size && symptoms.length === 1 ? controllerReport(symptoms[0]) : undefined;
    if (code) {
      const knownModel = scope.model || (switchedMachine ? undefined : explicitScope.model);
      const last = history[index - 1];
      const prompt = last?.role === 'assistant' ? last.content : undefined;
      // The symptom tokenizer intentionally removes the cover and serial.
      // When the full code and booklet were already in one user message,
      // bind the very next answer to that original declaration. A switch,
      // another code, a denial or a non-field answer must not inherit it.
      const original = manualNumbersIn(lastDeclaration).length === 1 && !manualNumbersIn(symptoms[0]).length
        ? controllerReport(lastDeclaration) : undefined;
      const reading = original && original.controller === code.controller && original.number === code.number
        ? lastDeclaration : symptoms[0];
      // Chat option buttons send the same short answer with a UI prefix.
      // Strip it only for the pending code's literal field parsers.
      const detail = text.replace(/^补充[：:]\s*/, '');
      // Only replace a cover supplied in its own earlier turn. Keep the
      // operator's original reading and confirmed serial on the same machine.
      // The replacement must be a publication only, with an explicit correction.
      const cover = detail.replace(/^(?:我)?(?:重新看了(?:一下)?|重新核对了|看错了|说错了|更正一下|更正)[，,\s：:]*/, '');
      if (knownModel && details?.report && details.full === reading && cover !== detail && editionAnswer(cover)) {
        details.base = [details.report, cover].join(' ');
        delete details.option;
        delete details.attachment;
        details.full = [details.base, details.serial].filter(Boolean).join('。');
        symptoms[0] = completedLookup = details.full;
        currentDeclaration = '';
        continue;
      }
      const followup = knownModel && manualNumbersIn(reading).length === 1
        ? controllerDetailAnswer(detail, code.controller + ' ' + code.number, prompt) : undefined;
      if (followup) {
        if (!details || details.full !== reading) details = { base: reading, full: reading };
        details[followup.field] = followup.value;
        details.full = [details.base, details.serial, details.option, details.attachment].filter(Boolean).join('。');
        symptoms[0] = completedLookup = details.full;
        currentDeclaration = '';
        if (followup.declined) unavailableLookupTurns = previousUnknown + 1;
        continue;
      }
      if (unavailableDetail(detail)) {
        unavailableLookupTurns = previousUnknown + 1;
        if (details && details.full === reading) {
          if (/序列号/.test(text)) delete details.serial;
          else {
            delete details.option;
            delete details.attachment;
          }
          details.full = [details.base, details.serial, details.option, details.attachment].filter(Boolean).join('。');
          symptoms[0] = details.full;
        }
        completedLookup = symptoms[0];
        continue;
      }
      const fragment = knownModel && coverFragment(detail, reading);
      if (fragment) {
        completedLookup = [reading, fragment].join(' ');
        if (details?.full === reading) {
          details.base = [details.base, fragment].join(' ');
          details.full = completedLookup;
        }
        symptoms[0] = completedLookup;
        currentDeclaration = '';
        continue;
      }
    }
    details = undefined;
    const detected = resolveScope(text, {});
    const brand = detected.brand ?? text.match(/(?:品牌|牌子)\s*(?:是|为|[:：])\s*([^\s，,。；;]{1,30})/)?.[1];
    // In a chart follow-up a bare gear or cover date also matches our
    // unindexed-model fallback. Keep only unambiguous replies to the last
    // chart prompt. A correction or a different machine still takes priority.
    const last = history[index - 1];
    const chartValue = !switchVehicle && scope.model && last?.role === 'assistant' &&
      last.content.includes('挡位车速') &&
      /^(?:[A-F]R?[1-8]|\d{2}[A-Z]{3}(?:20)?\d{2}|SRI\s*\d{3,4}(?:\s*mm)?|(?:30|40|50)\s*km\/h)[。！!?？]*$/i.test(text.normalize('NFKC').trim());
    const machine = scope.model ?? (switchedMachine ? undefined : explicitScope.model);
    // This is an answer to the immediately preceding nameplate question,
    // not a second machine. Recheck the original request, not just the
    // assistant text, and leave corrections or danger on the normal path.
    const suffix = !switchVehicle && !pendingIdentity.size && (!explicitScope.model || switchedMachine) &&
      last?.role === 'assistant' && sixMSuffix(history.slice(Math.max(0, index - 4), index + 1), scope);
    if (suffix) {
      scope.model = suffix;
      continue;
    }
    const pumpValue = !switchVehicle && !pendingIdentity.size && last?.role === 'assistant' &&
      last.content.includes('发动机铭牌') && machine && /^ME30[04]$/i.test(machine) &&
      compactPumpInquiry(history.slice(Math.max(index - 2, 0), index + 1), machine.toUpperCase());
    if (pumpValue && 'reply' in pumpValue) {
      // An explicit “JD390 还是 ZN390T 不知道” supplies no new identity.
      // The strict follow-up parser already excluded symptoms and corrections.
      currentDeclaration = '';
      continue;
    }
    const tableDetail = !switchVehicle && !pendingIdentity.size && isSymptomDetailAnswer(history.slice(0, index + 1), machine);
    if (tableDetail) {
      // The intake consumes this literal response from history and labels it
      // before retrieval. Leaving a second, unlabelled “610000” in the
      // symptom text can otherwise create a spurious identity conflict.
      currentDeclaration = '';
      continue;
    }
    // An edition answer to the 6M dimension question isn't a new model.
    const printAnswer = !switchVehicle && /^6M-?2104(?:\(?G4\)?)?$/i.test(machine ?? '') &&
      last?.role === 'assistant' && last.content.includes('随车手册封面是哪一版') &&
      /^(?:G4|H1)[。！!?？]*$/i.test(text.normalize('NFKC').trim());
    if (printAnswer) {
      // Don't concatenate the bare cover fragment to the selected model.
      currentDeclaration = '手册版次 ' + text;
      continue;
    }
    const model = chartValue || pumpValue ? undefined : modelFromText(text, Boolean(brand || scope.brand), Boolean(scope.model));
    const machineType = declaredMachineType(text);
    const replacedMachine = switchVehicle || /换成/.test(message.content) ||
      Boolean(machineType && scope.machineType && machineType !== scope.machineType);
    const changed = Boolean(
      (brand && scope.brand && brand !== scope.brand) ||
      (model && scope.model && model !== scope.model) ||
      (machineType && scope.machineType && machineType !== scope.machineType) ||
      replacedMachine,
    );
    if (changed) {
      if (replacedMachine || (brand && brand !== scope.brand)) {
        delete scope.brand;
        delete scope.model;
      } else if (model) delete scope.model;
      // A corrected brand/model may describe the same machine. Previously
      // declared emissions/configuration remain constraints until corrected
      // themselves or the user explicitly switches to a different machine.
      if (replacedMachine) {
        if (!machineType) delete scope.machineType;
        emissions = [];
        configurations = [];
        drives = [];
      }
    }
    if (detected.ambiguous) {
      delete scope.brand;
      delete scope.model;
      ambiguousIdentity = text;
    } else if (brand || model) ambiguousIdentity = '';
    if (brand) {
      if (scope.brand && scope.brand !== brand) delete scope.model;
      scope.brand = brand;
      pendingIdentity.delete('brand');
    }
    if (model) {
      scope.model = model;
      pendingIdentity.delete('model');
    }
    if (machineType) {
      scope.machineType = machineType;
      pendingIdentity.delete('machineType');
    }
    if (detected.emissions.length) emissions = detected.emissions;
    if (detected.configurations.length) configurations = detected.configurations;
    if (detected.driveConfigurations.length) drives = detected.driveConfigurations;

    if (changed || pendingIdentity.size || detected.ambiguous) {
      displayCode = undefined;
      pendingCode = false;
    }
    if (!recode && (scope.brand ?? explicitScope.brand) === '鸿鹄' &&
        /^t-?70$/i.test(scope.model ?? (switchedMachine ? '' : explicitScope.model ?? ''))) {
      const reading = displayReading(displayText, pendingCode);
      if (reading) {
        displayCode = reading.code;
        pendingCode = true;
      }
    }
    const body = withoutSelection(text);
    const identity = !body || identityOnly(text, model);
    // A selector-only “换成 X” can request the same lookup for a different
    // model. Transfer just the search topic, never the previous observations,
    // serial, codes, configuration or hazard to the other machine.
    if (replacedMachine) {
      const sameLookup = identity && /换成/.test(message.content) && !switchVehicle;
      const codeOrManual = symptoms.some(value => requestedFaultCodes(value, []).length ||
        /故障码|报码|报警码|手册|说明书|序列号|\b(?:SPN|FMI|DTC)\b/i.test(value));
      if (!sameLookup || fieldDanger(fieldReport) || codeOrManual) symptoms = [];
      else if (fieldReport) symptoms = [observationTopic(fieldReport)].filter(Boolean);
    }
    if (changed || pendingIdentity.size) fieldReport = undefined;
    const prior = fieldReport;
    // A short answer to an observation question (including “不清楚”) is
    // distinct from a device selector. Only an ordinal needs a matching prompt.
    if (!identity || prior && /不清楚/.test(body)) {
      const last = history[index - 1];
      // Removing the word “拖拉机” can turn “手扶拖拉机” into a verb
      // or erase the only equipment cue in an unlabelled-machine report.
      const observation = !scope.model && !scope.brand && /手扶|小厂|手搓|自己攒|小型拖拉机|小拖拉机|拼装|单缸|没(?:有)?铭牌|拖拉机起不来|(?:在|到|进)拖拉机(?:下|底)/.test(text) ? text : body;
      fieldReport = observeTurn(prior, observation, last?.role === 'assistant' ? last.content : undefined);
      if (prior && !fieldReport && /规格|胎压|保养周期|手册|说明书|[Kk][Bb]-|\d{3,7}\.\d{1,2}/.test(body)) symptoms = [];
      if (prior && fieldReport && (prior.family !== fieldReport.family ||
          /说错|更正|不是.{0,14}[，,]是|换个问题|另一个问题/.test(message.content))) symptoms = [];
    }
    // Do not carry a reading across machines, a second code, an unrelated
    // question, or a withdrawn identity. No assistant suggestion is eligible.
    if (!changed && !pendingIdentity.size && symptoms.length === 1 && controllerReport(symptoms[0]) &&
        (identity || editionAnswer(text))) {
      completedLookup = [symptoms[0], text].join(' ');
      // A bare cover like “OMAR291051 A9” is removed by the identity
      // tokenizer. Keep it for the next turn even without the word 手册.
      if (editionAnswer(text)) {
        if (!manualNumbersIn(symptoms[0]).length && isBareControllerQuestion(symptoms[0])) {
          details = { report: symptoms[0], base: completedLookup, full: completedLookup };
        }
        symptoms[0] = completedLookup;
        currentDeclaration = '';
      }
      continue;
    }
    if (identity) continue;
    const report = !changed && !pendingIdentity.size && symptoms.length === 1 && completedPrintedReport(symptoms[0], body);
    if (report) {
      symptoms = [report.topic];
      currentDeclaration = report.code;
      continue;
    }
    if (symptoms.length && !hints?.isNewTopic(text, symptoms[0]) && (isContinuation(body) || hints?.isFeedback(text))) symptoms = [symptoms[0], ...(symptoms.length > 1 ? symptoms.slice(-1) : []), body];
    else symptoms = [body];
  }

  // Keep the active user declaration before applying request fields. The scope
  // gate must see both identities to reject conflicting fields; removing user
  // identities from the symptom text must never bypass that check.
  const declaredScope = { ...scope };
  const explicitBrand = switchedMachine ? undefined : resolveScope('', explicitScope).brand;
  if (explicitBrand && explicitBrand !== scope.brand && !explicitScope.model?.trim() &&
    !pendingIdentity.has('brand') && !pendingIdentity.has('machineType')) {
    delete scope.model;
  }
  for (const field of ['machineType', 'brand', 'model'] as const) {
    // Stale form values cannot restore an identity the user just denied.
    if (pendingIdentity.has(field) || (field !== 'machineType' && pendingIdentity.has('machineType')) ||
      (field === 'model' && pendingIdentity.has('brand'))) continue;
    if (!switchedMachine && explicitScope[field]?.trim()) scope[field] = explicitScope[field]!.trim();
  }
  const currentQuery = users.at(-1)?.content.trim() ?? '';
  // The current declaration below retains its exact publication and serial. The
  // stripped duplicate would place the serial next to 手册 and make it look quoted.
  const currentManualBody = manualNumbersIn(currentDeclaration).length &&
    /序列号|整机(?:号|编号)|\bPIN\b/i.test(currentDeclaration) ? withoutSelection(currentDeclaration) : undefined;
  return {
    currentQuery,
    ...(fieldReport ? { fieldReport } : {}),
    ...(switchedMachine && { switchedMachine: true as const, vehicleStart }),
    ...(completedLookup ? { completedLookup } : {}),
    ...(unavailableLookupTurns ? { unavailableLookupTurns } : {}),
    topicRoot: symptoms[0] ?? '',
    conditions: [...emissions, ...configurations, ...drives],
    symptomQuery: symptoms.join(' ').replace(/请区分本地资料依据和模型补充分析[。.]?/g, '').trim(),
    query: [
      scope.brand, scope.model, scope.machineType,
      declaredScope.brand, declaredScope.model, declaredScope.machineType,
      ambiguousIdentity, ...emissions, ...configurations, ...drives,
      ...symptoms.filter(symptom => symptom !== currentManualBody),
      // Preserve same-turn conflicts and unknown identities in their original
      // spelling. Retired machines remain excluded; explicit corrections use
      // only the corrected declaration.
      currentDeclaration,
    ].filter(Boolean).join(' '),
    scope,
    clarificationNeeded: pendingIdentity.size > 0,
  };
}
