import type { ArchiveEntry, ArchiveSource } from './archive';
import type { KnowledgeChunk } from './types';

function hasIdentifier(text: string, id: string) {
  return text.toUpperCase().match(/[A-Z0-9]+(?:[.-][A-Z0-9]+)*/g)?.includes(id.toUpperCase()) ?? false;
}

export type TrialSource = Pick<ArchiveSource, 'source_id' | 'document_type' | 'trial_samples' | 'cites_trial_source_id' |
  'cited_trial_model' | 'brand' | 'models' | 'verified_pdf_pages' | 'version' | 'superseded_trial_numbers'>;

/** A secondary appraisal can identify its underlying trial without becoming the source of a fault row. */
export function indexTrialReports(sources: readonly TrialSource[], chunks: readonly Pick<KnowledgeChunk, 'trialSample'>[] = []) {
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
    if (source.cites_trial_source_id !== undefined || source.cited_trial_model !== undefined) {
      const original = byId.get(source.cites_trial_source_id ?? '');
      const citedModel = source.cited_trial_model;
      if (!appraisal || !original || !/可靠性/.test(original.document_type ?? '') || source.brand !== original.brand ||
          !source.models?.length || !(citedModel === undefined
            ? source.models.every(model => original.models?.includes(model))
            : typeof citedModel === 'string' && original.models?.length === 1 && original.models[0] === citedModel) ||
          !Object.values(source.verified_pdf_pages ?? {}).some(page => hasIdentifier(page, original.version) &&
            (citedModel === undefined || hasIdentifier(page, citedModel)))) {
        throw new Error('推广鉴定采信须对应原试验报告的已核页，跨机型时该页须同时指明受试型号：' + source.source_id);
      }
      target = original;
    }
    if (!trial && !appraisal) continue;
    const number = source.version.split(/[，,；;]/)[0].trim().normalize('NFKC').toUpperCase();
    if (!number || !/\d/.test(number)) continue;
    const superseded = source.superseded_trial_numbers ?? [];
    if (!Array.isArray(superseded) || superseded.some(old => !trial || !source.trial_samples ||
      typeof old !== 'string' || !/^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/.test(old) || old === number ||
      !Object.values(source.verified_pdf_pages ?? {}).some(page => /更正|勘误/.test(page) &&
        hasIdentifier(page, old) && hasIdentifier(page, number)))) {
      throw new Error('误印的报告号必须出现在原试验的已核勘误页：' + source.source_id);
    }
    for (const version of [number, ...superseded]) {
      const ids = byNumber.get(version) ?? new Set<string>();
      ids.add(target.source_id);
      byNumber.set(version, ids);
    }
  }
  const numberShapes = new Set([...byNumber.keys()].map(number => number.replace(/\d/g, '#')));
  const faults = new Set(chunks.flatMap(chunk => chunk.trialSample?.event?.fault ?? []));
  return { byNumber, numberShapes, serials, faults };
}

type TrialIndex = ReturnType<typeof indexTrialReports>;
export interface TrialScope {
  /** Empty means an unregistered number or incompatible reports were explicitly requested. */
  sourceIds?: string[];
  sampleNumbers: number[];
  serials: string[];
  eventHours: number[];
  faults: string[];
}

export function readTrialReportNumbers(text: string, index: TrialIndex) {
  const numbers = new Set<string>();
  // Keep a token whole. A neighboring report number or a longer suffix cannot match a registered prefix.
  const pattern = /(?<![A-Z0-9_.-])(?:[（(]\d{4}[）)]委检字[^，,。；;\s]{1,20}?第\d+号|[A-Z0-9]+(?:[.-][A-Z0-9]+)*)(?![A-Z0-9_.-])/gi;
  const scan = text.replace(/[Ａ-Ｚａ-ｚ０-９．－]/g, character => character.normalize('NFKC'));
  const clean = scan.replace(pattern, (token: string, offset: number) => {
    const number = token.normalize('NFKC').toUpperCase();
    if (index.serials.has(number)) return token;
    const explicit = /(?:报告|试验|检验|鉴定)\s*(?:的)?(?:编号|号)\s*(?:为|是)?\s*[:：#]?\s*$/.test(scan.slice(0, offset));
    const besideReport = /报告\s*[:：#]?\s*$/.test(scan.slice(0, offset)) ||
      /^\s*(?:号)?\s*(?:可靠性|试验|检验|推广鉴定)?报告/.test(scan.slice(offset + token.length));
    const digits = number.replace(/\D/g, '').length;
    const numeric = /^\d+$/.test(number);
    const before = scan.slice(0, offset);
    const after = scan.slice(offset + token.length);
    // An unlabeled document number can introduce an ordinal sample. A stated part or vehicle
    // identity and an ordinary numeric measurement must stay available to their own parsers.
    if (numeric && /(?:底盘|出厂|整机|试验样机|样机|部件|零件|发动机)(?:编号|号)\s*[:：#]?\s*$/.test(before)) return token;
    const introducesSample = numeric && digits >= 6 &&
      /^\s*(?:(?:的|中|内|里|[，,])\s*)*(?:第\s*)?(?:[1-9]\d?|[①-⑳]|[一二三四五六七八九])\s*(?:号(?:机|(?:试验)?样机)|#样机)/.test(after);
    const declared = explicit && (numeric || digits >= 4) || (besideReport || introducesSample) && digits >= 6;
    if (!index.byNumber.has(number) && !declared && (numeric ||
      !index.numberShapes.has(number.replace(/\d/g, '#')) &&
      !index.byNumber.has(number.replace(/[.-][A-Z0-9]+$/, '')))) return token;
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
  for (const match of normalized.matchAll(/(?:第?\s*([1-9]\d?|[一二三四五六七八九])\s*(?:号|台|#)\s*(?:试验)?样机|(?:试验)?样机(?:编号|号)?\s*[:：#]?\s*([1-9]\d?|[一二三四五六七八九])(?![A-Z\d]))/g)) {
    const ordinal = match[1] || match[2];
    sampleNumbers.add(Number(ordinal) || '一二三四五六七八九'.indexOf(ordinal) + 1);
  }
  if (allowed || /样机|试验|报告/.test(text)) {
    for (const match of normalized.matchAll(/(?<![A-Z\d])([1-9]\d?|[一二三四五六七八九])\s*号(?:机(?!油)|(?=的|发生|故障|提升器|样机|[，,。？?\s]|$))/g)) {
      sampleNumbers.add(Number(match[1]) || '一二三四五六七八九'.indexOf(match[1]) + 1);
    }
    for (const match of text.matchAll(/([①-⑳])(?!\s*号?\s*[阀缸档挡])/g)) sampleNumbers.add(Number(match[1].normalize('NFKC')));
  }
  for (const match of normalized.matchAll(/(?:(?:整机|实车|实机|底盘|拖拉机)(?:序列)?(?:编号|号)|出厂(?:编号|号)|样机(?:整机)?(?:编号|号)|(?<!发动机|部件|零件|油泵|变速箱)序列号)\s*[:：=#]?\s*(?:为|是)?\s*([A-Z0-9][A-Z0-9-]{4,31})(?![A-Z0-9_.-])/g)) {
    if (/\d/.test(match[1])) serials.add(match[1]);
  }
  for (const token of normalized.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? []) {
    if (index.serials.has(token)) serials.add(token);
  }
  const isTrialQuestion = !!(allowed || sampleNumbers.size || serials.size || /样机|试验|报告/.test(text));
  if (!isTrialQuestion) return;
  // A time spent on a repair or the duration of a complete trial is not the hour of the failure.
  const eventHours = new Set<number>();
  for (const match of normalized.matchAll(/(?<![A-Z\d.])(\d+(?:\.\d+)?)\s*(?:小时|H(?![A-Z]))/g)) {
    const before = normalized.slice(0, match.index);
    const after = normalized.slice(match.index + match[0].length);
    if (/(?:在|作业|工作|运转|工作到|运行至|工作至|发生时数[为是]?|故障时数[为是]?)\s*$/.test(before) ||
      /^\s*(?:时|处|发生|出现|那次故障|的故障)/.test(after)) eventHours.add(Number(match[1]));
  }
  const faults = [...index.faults].filter(fault => normalized.includes(fault));
  return allowed || sampleNumbers.size || serials.size || faults.length || eventHours.size
    ? { sourceIds: allowed, sampleNumbers: [...sampleNumbers], serials: [...serials], eventHours: [...eventHours], faults } : undefined;
}

export function trialSampleFor(source: ArchiveSource, number: number | undefined, body: string, event?: ArchiveEntry['trial_event']) {
  if (number === undefined && event === undefined) return;
  if (number === undefined) throw new Error('试验故障须有对应样机：' + source.source_id);
  const serial = source.trial_samples?.[number];
  if (!Number.isSafeInteger(number) || number < 1 || !serial || !body.includes(serial)) {
    throw new Error('故障条目的样机须在报告及对应知识段中可追溯：' + source.source_id);
  }
  if (event === undefined) return Object.freeze({ number, serial });
  if (!event || typeof event.hours !== 'string' || !/^\d+(?:\.\d+)?$/.test(event.hours) ||
      typeof event.fault !== 'string' || !event.fault.trim() || !body.includes(event.fault) ||
      !Array.from(body.matchAll(/(?<![A-Z\d.])(\d+(?:\.\d+)?)\s*h(?![A-Z\d])/gi), match => match[1]).includes(event.hours)) {
    throw new Error('样机故障及发生时数须与原表知识段一致：' + source.source_id);
  }
  return Object.freeze({ number, serial, event: Object.freeze({ hours: Number(event.hours), fault: event.fault }) });
}

export function matchesTrialScope(chunk: Pick<KnowledgeChunk, 'trialSample' | 'sourceId'>, trial: TrialScope): boolean {
  if (trial.sourceIds && (!chunk.sourceId || !trial.sourceIds.includes(chunk.sourceId))) return false;
  const sample = chunk.trialSample;
  if (!sample) return true;
  const event = sample.event;
  return trial.sampleNumbers.every(n => n === sample.number) && trial.serials.every(serial => serial === sample.serial) &&
    (!event || ((!trial.eventHours.length || trial.eventHours.includes(event.hours)) &&
      (!trial.faults.length || trial.faults.includes(event.fault))));
}
