import type { ArchiveSource } from './archive';
import type { KnowledgeChunk } from './types';

/** A secondary appraisal can identify its underlying trial without becoming the source of a fault row. */
export function indexTrialReports(sources: readonly ArchiveSource[]) {
  const byId = new Map(sources.map(source => [source.source_id, source]));
  const byNumber = new Map<string, Set<string>>();
  const serials = new Set<string>();
  for (const source of sources) {
    const trial = /可靠性/.test(source.document_type ?? '');
    const appraisal = /推广鉴定/.test(source.document_type ?? '');
    if (source.trial_samples !== undefined) {
      const samples = Object.entries(source.trial_samples ?? {});
      if (!trial || !samples.length || samples.some(([n, serial]) => !/^[1-9]\d*$/.test(n) ||
          typeof serial !== 'string' || !/^(?=.*\d)[A-Z0-9-]{5,32}$/.test(serial)) ||
          new Set(samples.map(([, serial]) => serial)).size !== samples.length) {
        throw new Error('样机编号须对应可靠性报告中的独立整机编号：' + source.source_id);
      }
      for (const [, serial] of samples) serials.add(serial);
    }
    let target = source;
    if (source.cites_trial_source_id !== undefined) {
      const original = byId.get(source.cites_trial_source_id);
      if (!appraisal || !original || !/可靠性/.test(original.document_type ?? '') || source.brand !== original.brand ||
          !source.models?.length || !source.models.every(model => original.models?.includes(model)) ||
          !Object.values(source.verified_pdf_pages ?? {}).some(page => page.includes(original.version))) {
        throw new Error('推广鉴定采信须指向同品牌同机型的原试验报告及已核页：' + source.source_id);
      }
      target = original;
    }
    if (!trial && !appraisal) continue;
    const number = source.version.split(/[，,；;]/)[0].trim().normalize('NFKC').toUpperCase();
    if (!number || !/\d/.test(number)) continue;
    const ids = byNumber.get(number) ?? new Set<string>();
    ids.add(target.source_id);
    byNumber.set(number, ids);
  }
  const numberShapes = new Set([...byNumber.keys()].map(number => number.replace(/\d/g, '#')));
  return { byNumber, numberShapes, serials };
}

type TrialIndex = ReturnType<typeof indexTrialReports>;
export interface TrialScope {
  /** Empty means an unregistered number or incompatible reports were explicitly requested. */
  sourceIds?: string[];
  sampleNumbers: number[];
  serials: string[];
}

export function readTrialReportNumbers(text: string, index: TrialIndex) {
  const numbers = new Set<string>();
  // Keep a token whole. A neighboring report number or a longer suffix cannot match a registered prefix.
  const pattern = /(?<![A-Z0-9_.-])(?:[（(]\d{4}[）)]委检字[^，,。；;\s]{1,20}?第\d+号|[A-Z0-9]+(?:[.-][A-Z0-9]+)*)(?![A-Z0-9_.-])/gi;
  const scan = text.replace(/[Ａ-Ｚａ-ｚ０-９．－]/g, character => character.normalize('NFKC'));
  const clean = scan.replace(pattern, (token: string, offset: number) => {
    const number = token.normalize('NFKC').toUpperCase();
    const explicit = /报告\s*(?:的)?(?:编号|号)\s*(?:为|是)?\s*[:：#]?\s*$/.test(scan.slice(0, offset));
    const besideReport = /报告\s*[:：#]?\s*$/.test(scan.slice(0, offset)) ||
      /^\s*(?:号)?\s*(?:可靠性|试验|检验|推广鉴定)?报告/.test(scan.slice(offset + token.length));
    const digits = number.replace(/\D/g, '').length;
    if (!index.byNumber.has(number) && !index.numberShapes.has(number.replace(/\d/g, '#')) &&
        !index.byNumber.has(number.replace(/[.-][A-Z0-9]+$/, '')) &&
        !(/[A-Z]/.test(number) && (explicit && digits >= 4 || besideReport && digits >= 6))) return token;
    numbers.add(number);
    return ' '.repeat(token.length);
  });
  let allowed: string[] | undefined;
  for (const number of numbers) {
    const targets = index.byNumber.get(number);
    allowed = allowed === undefined ? [...(targets ?? [])] : allowed.filter(id => targets?.has(id));
  }
  return { clean, allowed };
}

export function readTrialScope(text: string, allowed: string[] | undefined, index: TrialIndex): TrialScope | undefined {
  const sampleNumbers = new Set<number>();
  const serials = new Set<string>();
  const normalized = text.normalize('NFKC').toUpperCase();
  for (const match of normalized.matchAll(/(?:第?\s*([1-9]\d?|[一二三四五六七八九])\s*(?:号|台)\s*(?:试验)?样机|(?:试验)?样机(?:编号|号)?\s*[:：#]?\s*([1-9]\d?|[一二三四五六七八九])(?![A-Z\d]))/g)) {
    const ordinal = match[1] || match[2];
    sampleNumbers.add(Number(ordinal) || '一二三四五六七八九'.indexOf(ordinal) + 1);
  }
  if (allowed || /样机|试验|报告/.test(text)) {
    for (const match of normalized.matchAll(/(?<![A-Z\d])([1-9]\d?|[一二三四五六七八九])\s*号(?:机(?!油)|(?=的|发生|故障|提升器|样机|[，,。？?\s]|$))/g)) {
      sampleNumbers.add(Number(match[1]) || '一二三四五六七八九'.indexOf(match[1]) + 1);
    }
    for (const match of text.matchAll(/([①-⑳])(?!\s*号?\s*[阀缸档挡])/g)) sampleNumbers.add(Number(match[1].normalize('NFKC')));
  }
  for (const match of normalized.matchAll(/(?:(?:整机|实车|实机)(?:序列)?(?:编号|号)|出厂(?:编号|号)|样机(?:整机)?(?:编号|号)|(?<!发动机|部件|零件|油泵|变速箱)序列号)\s*[:：=#]?\s*(?:为|是)?\s*([A-Z0-9][A-Z0-9-]{4,31})(?![A-Z0-9_.-])/g)) {
    if (/\d/.test(match[1])) serials.add(match[1]);
  }
  for (const token of normalized.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? []) {
    if (index.serials.has(token)) serials.add(token);
  }
  return allowed || sampleNumbers.size || serials.size
    ? { sourceIds: allowed, sampleNumbers: [...sampleNumbers], serials: [...serials] } : undefined;
}

export function trialSampleFor(source: ArchiveSource, number: number | undefined, body: string) {
  if (number === undefined) return;
  const serial = source.trial_samples?.[number];
  if (!Number.isSafeInteger(number) || number < 1 || !serial || !body.includes(serial)) {
    throw new Error('故障条目的样机须在报告及对应知识段中可追溯：' + source.source_id);
  }
  return Object.freeze({ number, serial });
}

export function matchesTrialScope(chunk: KnowledgeChunk, trial: TrialScope): boolean {
  if (trial.sourceIds && (!chunk.sourceId || !trial.sourceIds.includes(chunk.sourceId))) return false;
  const sample = chunk.trialSample;
  return !sample || (trial.sampleNumbers.every(n => n === sample.number) &&
    trial.serials.every(serial => serial === sample.serial));
}
