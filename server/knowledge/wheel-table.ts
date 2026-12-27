import { unballastedSubjects } from './unballasted';
import { archiveModelKey } from './scope';
import type { KnowledgeChunk } from './types';

const tableId = /^KB-JD-OM(?:AL|SU|TR)\d{5,6}-[A-Z]\d-(?:WPOS|ALIM)-P\d+-\d{3}$/;
const weightId = /^KB-JD-OM(?:AR|RE)\d{6}-[A-Z]\d-W[89]-P\d+-\d{3}$/;
export function isWheelTable(row: Pick<KnowledgeChunk, 'entryId'>) {
  return !!row.entryId && (tableId.test(row.entryId) || weightId.test(row.entryId));
}

export function wheelTableKeys(groups?: readonly (readonly string[])[]) {
  if (groups?.length !== 3 || groups[0].length !== 1 || groups[2].length !== 1 ||
      !groups[0][0].startsWith('整机表型') || !groups[2][0].startsWith('整机栏位') ||
      !groups[1].length || !groups[1].every(value => value.startsWith('整机胎号'))) return;
  return groups[1].map(tyre => [groups[0][0], tyre, groups[2][0]].join('＋').toLowerCase());
}

// Table-specific subjects must be complete. Do not treat a missing spacer
// as zero, mix load and inflation, or expand a tyre suffix into another row.
const position = /^(多位置后轮|多位置mfwd前轮|悬浮式前桥多位置前轮|mfwd多位置前轮|后轮多位置|悬浮前桥多位置前轮)(\d{2}\.\d[l]?[-r]\d{2}|\d{3}\/\d{2}r\d{2})(无隔套|不带隔套|没有隔套|(?:30|44|60|111)(?:mm|毫米)隔套)([a-h])(?:位|栏|列|位置)(?:的)?(?:轮距|中心线间距)(?:是|为)?(?:多少|多大|几毫米)$/;
const limit = /^(驱动前桥普通行驶(?:不超过|≤)40km\/h|驱动前桥前装载作业(?:不超过|≤)10km\/h|后桥行驶(?:不超过|≤)40km\/h)每轴(?:两|2)条轮胎((?:if|vf)?(?:\d{3}\/\d{2}|\d{1,2}(?:\.\d)?)r\d{2}(?:\.\d+)?(?:-r[1-4])?)sri(\d{3,4})(?:mm|毫米)li(\d{3}(?:a8(?:\/[bd])?|d|b))(?:的)?(?:允许轴荷|允许的轴荷|轴荷上限)(?:是|为)?(?:多少|多大|几公斤)$/;

export function wheelTableSubjects(question: string): Set<string> {
  if (question.includes('配重')) return unballastedSubjects(question);
  const empty = new Set<string>();
  if (!/(?:隔套|轴荷上限|允许的?轴荷)/.test(question)) return empty;
  const text = question.normalize('NFKC').toLowerCase().trim();
  const parts = text.match(/^(.*?)(多位置\s*后轮|多位置\s*mfwd\s*前轮|mfwd\s*多位置前轮|后轮多位置|悬浮(?:式)?前桥多位置前轮|驱动前桥|后桥[,\s]*行驶)(.*)$/);
  if (!parts) return empty;
  // Keep the complete identity in resolveScope. Only strip a conventional
  // leading identification sentence here. No action, override, extra
  // measurement, or alternate tyre may precede or follow the question.
  const prefix = parts[1].replace(/(?:约翰迪尔|john\s*deere|随车手册|随车说明书|随车|手册|说明书|操作手册|版次|北美版|欧洲版|澳大利亚版|请问|请查|查一下|整机序列号\s*[a-z]{1,2}\d{6}\b|\bom(?:al|tr|su)\d{5,6}\b|\b[56]\d{3}[rm](?:c|l)?\b|\b[a-z]\d\b|[，,。:\s])/g, '');
  if (prefix || (parts[1].match(/\b[a-z]\d\b/g)?.length ?? 0) > 1 ||
      (parts[1].match(/\bom(?:al|tr|su)\d{5,6}\b/g)?.length ?? 0) > 1) return empty;
  const value = (parts[2] + parts[3]).replace(/[\s,，:]/g, '').replace(/[?。!]+$/, '');
  const w = position.exec(value);
  if (w) {
    const family = w[1].includes('后轮') ? 'rear' : w[1].includes('mfwd') ? 'mfwd' : 'sfa';
    const spacer = w[3].match(/^\d+/)?.[0] ?? '0';
    return new Set(['整机表型' + family, '整机胎号' + w[2], '整机栏位' + spacer + 'mm' + w[4]]);
  }
  const a = limit.exec(value);
  if (a) {
    const family = a[1].startsWith('后桥') ? 'rear' : a[1].includes('前装载') ? 'drivel' : 'driven';
    return new Set(['整机表型' + family, '整机胎号' + a[2], '整机栏位' + a[3] + 'li' + a[4]]);
  }
  return empty;
}

export function wheelTableReference(row: KnowledgeChunk, model?: string) {
  const { entryId, requiredManualNumber: manual, requiredManualIssue: issue, locator, requiredMarket,
    minimumMachineSerial: lower, maximumMachineSerial: upper } = row;
  if (!isWheelTable(row) || !model || !manual || !issue ||
      !locator || !/^PDF物理第[1-9]\d*页，印刷第\d+[A-Z]?-\d+页$/.test(locator) ||
      row.sourceId !== 'SRC-JD-' + manual + '-' + issue + '-' + requiredMarket) return;
  const weight = weightId.test(entryId!);
  const market = weight && requiredMarket === 'EXPORT' ? '英文出口版' : requiredMarket === 'EU' ? '欧洲版' : requiredMarket === 'NA' ? '北美版' :
    requiredMarket === 'AU' ? '澳大利亚版' : undefined;
  const name = row.models?.find(item => archiveModelKey(item) === archiveModelKey(model));
  if (!market || !name || (!weight && Boolean(lower) !== (manual === 'OMTR124423')) || (upper && !lower)) return;
  if (weight && (!/^OM(?:AR|RE)\d{6}$/.test(manual) || !/^[89]\d{3}R?$/.test(name))) return;
  const range = lower ? '，整机序列号 ' + lower + (upper ? ' 至 ' + upper : ' 起') : '';
  const identity = '随车' + market + ' ' + manual + ' ' + issue + range + '。';
  if (!row.scopeBoundary?.split('\n').some(line => line.startsWith('限约翰迪尔 ') && line.includes(identity))) return;
  const conditions = '约翰迪尔 ' + name + '，' + identity + (entryId?.includes('-WPOS-') ? '排除高地隙型。' : '');
  return { conditions, citation: manual + ' ' + issue + '，' + locator + '。' + entryId };
}
