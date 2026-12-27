import { sriEngineDescription, sriModelEngines } from './sri-engines';
import { manualRevisionToken } from './manual-issue';
import { archiveModelKey } from './scope';
import type { KnowledgeChunk } from './types';

// A speed class, a printed SRI column and one direction-specific row.
const transmissions = {
  syncroplus: 'sy', powrreverser: 'pr', powrquad: 'pw', powrquadplus: 'pq', autoquadplus: 'aq', autoquadplusecoshift: 'ae',
  commandquad: 'cm', commandquadecoshift: 'cs', commandquadplus: 'cq', commandquadplusecoshift: 'ce', directdrive: 'dd',
} as const;
export const sriTransmissionPattern = /\b(?:(?:(?:powrquad|commandquad)(?:\s*(?:plus|\+))?|autoquad\s*(?:plus|\+))(?:\s*eco\s*shift)?|syncro\s*plus|powr\s*reverser|direct\s*drive)(?![a-z0-9+])/gi;
export function sriTransmission(name: string): string | undefined {
  const key = name.toLowerCase().replace(/\s/g, '').replace('+', 'plus');
  return Object.hasOwn(transmissions, key) ? transmissions[key as keyof typeof transmissions] : undefined;
}

const publication = new RegExp(String.raw`\b(?:omal\s*\d{6}|ometn\s*(?:78776|78900))(?:\s*(?:(?:issue|版次|版本)\s*)?${manualRevisionToken})?\b`, 'gi');

export function sriSpeedSubjects(text: string): ReadonlySet<string> {
  const empty = new Set<string>();
  if (!/\bSRI\s*[:：=]?\s*\d/i.test(text) || !/车速|地面速度|行驶速度|挡速|表速|跑多快|时速/.test(text)) return empty;
  let q = text.normalize('NFKC').toLowerCase()
    .replace(publication, ' ');
  const read = (re: RegExp, value: (m: RegExpExecArray) => string | undefined, absent?: string) => {
    const all = new Set([...q.matchAll(re)].map(value));
    q = q.replace(re, ' ');
    return all.size === 1 ? [...all][0] : all.size ? undefined : absent;
  };
  const kind = read(sriTransmissionPattern, m => sriTransmission(m[0]));
  const rate = read(/(?<![\d.])(30|40|50)\s*(?:km\s*\/\s*h\b|公里(?:每|\/)小时|千米(?:每|\/)小时)/g, m => m[1]);
  const syncro = kind === 'sy';
  const count = syncro ? read(/(?<![\d./])12\s*\/\s*4(?![\d./])/g, () => '12') :
    read(/(?<![\d./])(16|20|24)\s*\/\s*\1(?![\d./])/g, m => m[1]);
  const factory = read(/(?:出厂(?:时)?(未配|不带|带|配有|配)|(后装|后加装|非出厂配备))爬行(?:挡|档|变速箱|传动)?/g,
    m => m[2] ? 'h' : /未配|不带/.test(m[1]) ? 'n' : 'w', 'x');
  const mode = read(/(?:常规|普通|标准|爬行)[挡档]/g, m => m[0].startsWith('爬行') ? 'c' : 's');
  const sri = read(/\bsri\s*[:=]?\s*(\d{3,4})(?![\d.])\s*(?:mm\b|毫米)?/g, m => m[1]);
  const row = syncro ? /(?<![a-z0-9.-])([a-d])\s*(?:范围|区段|段|区|组)?\s*(r|[1-3])\s*[档挡]/g
    : /(?<![a-z0-9.-])([a-f])\s*(?:范围|区段|段|区|组)?\s*(r?[1-8])\s*[档挡]/g;
  const gear = read(row, m => m[1] + m[2]);
  const direction = read(/前进|倒车|倒退|后退/g, m => m[0] === '前进' ? 'f' : 'r', 'x');
  if (!kind || !rate || !count || !factory || !mode || !sri || !gear || !direction ||
      direction !== 'x' && (direction === 'r') !== gear.includes('r') ||
      mode === 'c' && (factory === 'n' || syncro && gear.startsWith('d'))) return empty;
  // Reject extra values, uncertainty, actual observations, repair requests
  // and instructions. Do not turn an underspecified question into a reading.
  const rest = q.replace(/\b(?:john\s*deere|jd|6mh\s*155|6[rm]\s*0?\d{2,3}|6\d{3}(?:[mr][hc]?))\b/g, ' ')
    .replace(/约翰迪尔|迪尔|拖拉机|欧洲(?:\/出口)?版|欧版|北美(?:\/出口)?版|英文版|英语|英文|随车|操作|使用|说明书|手册|原表|查表|查一下|请查|请问|表列|表内|理论|地面速度|行驶速度|时速|车速|表速|挡速|跑多快|变速箱|传动|轮胎|读数|数值|对应|多少|什么|是多少|版本|版|为|是|的|在|时|[\s,，。?、:()]/g, '');
  if (rest) return empty;
  return new Set(['表速配置' + kind + rate + count + factory + mode, '表速胎径' + sri, '表速挡位' + gear]);
}

// Use every transmission explicitly named in the same table heading.
export function sriSpeedIndexKeys(groups?: readonly (readonly string[])[]) {
  if (groups?.length !== 3 || !groups[0]?.length || !groups[0].every(term => term.startsWith('表速配置')) ||
      groups[1]?.length !== 1 || !groups[1][0].startsWith('表速胎径') ||
      groups[2]?.length !== 1 || !groups[2][0].startsWith('表速挡位')) return;
  return groups[0].map(spec => [spec, groups[1][0], groups[2][0]].join('＋'));
}

const speedEntry = new RegExp(String.raw`^KB-JD-6(?:[MR]|MC-RC)-(?:OMAL\d{6}|OMETN(?:78776|78900))-${manualRevisionToken}-SRI-P\d+-\d+$`);
// The speed column is measured at rated engine speed. It must never
// be mistaken for a permissible speed at which to engage the creeper.
// A pending conflict can explain why a lookup was withheld. It cannot
// supply a value or a recommendation, even when the exact row is known.
export function sriConflictingRow(row: KnowledgeChunk, question: string) {
  if (!row.entryId || !speedEntry.test(row.entryId) || row.applicability !== 'matched' ||
      !row.scopeBoundary?.includes('挡位表与传动规格页范围不一致，具体速度待核实。')) return false;
  const requested = [...sriSpeedSubjects(question)].join('＋');
  const fields = [...row.text.matchAll(/^- 图表边界：([^｜\n]+)｜/gm)];
  if (!requested || fields.length !== 1) return false;
  const groups = fields[0][1].split('＋').map(group => group.split('、'));
  return sriSpeedIndexKeys(groups)?.includes(requested) ?? false;
}

export function sriSpeedReading(row: KnowledgeChunk, answer: string) {
  if (!row.entryId || !speedEntry.test(row.entryId) || !answer.includes('爬行挡')) return answer;
  const limit = row.scopeBoundary?.split('\n').find(line => line.includes('爬行限制：'))?.split('爬行限制：')[1];
  return limit && !answer.includes(limit) ? answer + limit : answer;
}

export function sriSpeedReference(row: KnowledgeChunk, model?: string) {
  const { entryId, requiredManualNumber: manual, requiredManualIssue: issue, locator, engineModel, scopeBoundary } = row;
  if (!model || !entryId || !speedEntry.test(entryId) ||
      !manual || !issue || !locator || !row.models?.length) return;
  const match = row.models.find(name => archiveModelKey(name) === archiveModelKey(model));
  if (!match) return;
  // The publication and the specific cell may both start with the same
  // safety qualifier. Only the table line describes the selected variant.
  const scope = scopeBoundary?.split('\n').find(line => line.startsWith('仅限约翰迪尔 ') &&
    line.includes(' 的 ' + manual + ' ' + issue + ' 英文') && line.includes('，变速箱与轮胎按原表。'));
  const region = row.requiredMarket === 'EU' ? (scope?.includes('英文欧洲／出口版') ? '欧洲／出口版' : '欧洲版')
    : row.requiredMarket === 'NA' ? (scope?.includes('英文北美／出口版') ? '北美／出口版' : '北美版') : undefined;
  const cover = scope?.match(/英文(?:欧洲|北美)(?:／出口)?版随车手册，([^。]+)，变速箱与轮胎按原表。/)?.[1];
  // Some covers list several engine families without a one-to-one mapping.
  // Never infer a particular tractor's engine from its row in the speed table.
  const engines = sriModelEngines(row);
  const configured = engines && sriEngineDescription(engines[match.toLowerCase()]);
  const engine = engineModel ? (cover?.endsWith(' ' + engineModel) && /^\d+ 缸 [A-Z0-9]+$/.test(cover) ? cover : undefined)
    : configured ?? (cover && /^封面列 [A-Z0-9]+(?:、[A-Z0-9]+)+，按随车配置核对$/.test(cover) ? cover : undefined);
  const years = scope?.match(/适用年款及范围为 ([^。]+)。/)?.[1];
  if (!scope || !region || !engine || !scope.includes(manual + ' ' + issue + ' 英文' + region + '随车手册') ||
      !years && !scope.includes('适用范围依随车印次核对。')) return;
  let applicableEngine = engine;
  if (manual === 'OMAL243791') {
    const options = /^6M (?:110|125)$/.test(match) ? '4045G' : /^6M (?:130|140)$/.test(match) ? '4045U 或 4045L'
      : match === '6M 150' ? '4045U' : undefined;
    if (!options || !scope.includes('6M 110 和 125 配 4045G，6M 130 和 140 配 4045U 或 4045L，6M 150 配 4045U。')) return;
    applicableEngine = '4 缸 ' + options;
  } else if ((manual === 'OMAL243877' || manual === 'OMAL232873') && !engineModel) {
    // The multi-engine cover applies to the book. Use only the engine list
    // explicitly paired with this exact model in the frame identification table.
    const mapping = scope.split(/[。，]/);
    const variants = mapping.filter(part => part.startsWith(match + ' 配 '));
    if (variants.length !== 1) return;
    const options = variants[0].slice(match.length + 3);
    const four = manual === 'OMAL232873' && /^(?:6110|6120|6125|6130|6135|6145)M$/.test(match);
    const pattern = four ? /^4045[GU]$/ : manual === 'OMAL232873' ? /^6068[GU]$/ : /^6068[BGLU]$/;
    if (options.split(' 或 ').some(code => !pattern.test(code) || !engine.includes(code))) return;
    applicableEngine = (four ? '4 缸 ' : '6 缸 ') + options;
  }
  const conditions = '仅限约翰迪尔 ' + match + ' ' + region + '（' + applicableEngine +
    (years ? '，' + years : '') + '）。仅供查表，不作选挡或安全车速建议。';
  return { conditions, citation: conditions + '英文手册 ' + manual + ' ' + issue + '，' + locator + ' ' + entryId };
}
