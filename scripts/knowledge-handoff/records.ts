import { createHash } from 'node:crypto';
import type { ArchiveEntry, ArchiveSource } from '../../server/knowledge/archive';
import { parsePages } from '../../server/knowledge/archive';
import { hasIndexedReference, referenceVerification } from '../../server/knowledge/evidence';
import { figureLabelFields } from '../../server/knowledge/figure-legend';
import { documentedSpnFmiRows, faultCodeKey } from '../../server/knowledge/fault-codes';
import { archiveModelKey, archiveModelKeys, publicationIdsIn } from '../../server/knowledge/scope';
import { sriModelEngines } from '../../server/knowledge/sri-engines';
import { isRimTreadEntry, rimPageParts, rimTreadLocator } from '../../server/knowledge/rim-tread';
import { evidenceEditions, type KnowledgeChunk } from '../../server/knowledge/types';

export const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
const USABLE_TYPES = new Set(['维护/故障知识', '安全操作', '操作/维护知识', '系统安装/调试']);
export type Catalog = ReadonlyMap<string, { source: ArchiveSource & { status?: string }; digest: string; storedOriginal?: string }>;
export type Part = { component_id: string; part_ids: string[] };

// Preserve the full locator even when a legacy page format cannot be parsed.
// An unprinted page, a page range and a list of separate locators differ.
export function pageReferences(locator: string) {
  return locator.split(/(?=PDF\s*(?:物理)?\s*第?\s*\d)/i)
    .filter(value => /PDF\s*(?:物理)?\s*第?\s*\d|印刷/i.test(value))
    .map(part => {
      const pages = parsePages(part);
      const printed = part.match(/印刷(?:页码|页脚)?\s*第?\s*([0-9A-Z][A-Z0-9、，,～~–\s-]*?)\s*页/i)?.[1];
      return { raw: part.trim(), ...pages, ...(printed ? { printed } : {}),
        ...(part.includes('未印页码') ? { unnumbered: true } : {}) };
    });
}

export function retrievalFields(view: KnowledgeChunk) {
  const terms: string[][][] = [];
  const keywords = new Set<string>();
  for (const [, label, raw] of view.text.matchAll(/^[-*]\s*(检索对象|检索主题|检索同义问法|关键词|故障现象|图表查值|图表边界)[：:][ \t]*(.+)$/gm)) {
    const value = raw.split('｜')[0].trim();
    const groups = value.split('＋').map(group => group.split('、').map(s => s.trim()).filter(Boolean));
    if (label === '检索对象' || label === '检索主题' || label.startsWith('图表')) terms.push(groups);
    for (const item of groups.flat()) keywords.add(item);
  }
  const legend = figureLabelFields(view);
  if (legend) {
    terms.push(legend.groups);
    for (const word of [...legend.groups.flat(), ...legend.names]) keywords.add(word);
  }
  // Keep printed tokens as strings. The looser server keys are an extra
  // recall channel, never a replacement for an exact display-code lookup.
  const codes = distinct([...(view.faultCodes ?? []), ...documentedSpnFmiRows(view.text).map(row => row.code)]);
  return {
    models: distinct(archiveModelKeys(view)),
    manuals: distinct([...publicationIdsIn(view.version ?? ''), view.requiredManualNumber ?? '']),
    faultCodes: codes, faultKeys: distinct(codes.map(faultCodeKey)),
    keywords: [...keywords].sort(), allOfAny: [...new Map(terms.map(t => [JSON.stringify(t), t])).values()],
  };
}

export function projectView(view: KnowledgeChunk, catalog: Catalog, primary: boolean) {
  if (!hasIndexedReference(view) || !view.locator || !view.scopeBoundary || !view.text.trim())
    throw new Error('缺少可追溯证据 ' + view.entryId);
  const registered = catalog.get(view.sourceId!);
  if (!registered) throw new Error('来源未登记 ' + view.sourceId);
  const { source, digest } = registered;
  const verification = referenceVerification(view.status);
  const sourceCheck = referenceVerification(source.status);
  // The source as a whole may be only partially reviewed. Never promote a
  // cover check or an archive approval to a review of the cited material.
  const verified = verification === 'verified' && ['verified', 'unspecified'].includes(sourceCheck);
  const lane: 'quarantine' | 'evidence' | 'reference' = !verified ? 'quarantine' : USABLE_TYPES.has(view.entryType ?? '') ? 'evidence' : 'reference';
  const id = view.entryId + '@' + view.sourceId;
  const fields = retrievalFields(view);
  // Installation publications can share their prefix with part numbers. Only
  // index the explicit publication on this edition’s own registry record.
  const { publication_number: publicationNumber, printed_issue: printedIssue } = source;
  if (publicationNumber) {
    if (!source.version.startsWith(publicationNumber + ' ') && source.version !== publicationNumber)
      throw new Error('手册编号与来源版本不符 ' + id);
    if (view.requiredManualNumber && view.requiredManualNumber !== publicationNumber)
      throw new Error('分册与来源手册编号不符 ' + id);
    fields.manuals = distinct([...fields.manuals, publicationNumber]);
  }
  if (printedIssue && (!(' ' + source.version + ' ').includes(' ' + printedIssue + ' ') ||
      (view.requiredManualIssue && view.requiredManualIssue !== printedIssue)))
    throw new Error('印次与来源版本不符 ' + id);
  const { text, heading, status, source: card, indexedReference, ...conditions } = view;
  const drives = Object.entries(source.model_drive_types ?? {})
    .map(([name, drive]) => [archiveModelKey(name), drive]).filter(([model]) => fields.models.includes(model));
  const modelEngines = sriModelEngines(view);
  if (modelEngines && !Object.keys(modelEngines).length) throw new Error('缺少车速表机型与发动机对照 ' + id);
  const scope = { ...conditions, ...(drives.length && { modelDrives: Object.fromEntries(drives) }),
    ...(modelEngines && { modelEngines }) };
  // Preserve the full citation and its digest. The first page of each model-specific
  // projection is its own cell, even if another model shares the section title.
  const locatorsByModel = isRimTreadEntry(view.entryId)
    ? Object.fromEntries(fields.models.map(model => {
      const locator = rimTreadLocator(view.locator, model);
      if (!locator) throw new Error('缺少机型对应页 ' + id + ' ' + model);
      return [model, locator];
    })) : undefined;
  const citation = {
    entryId: view.entryId, sourceId: view.sourceId, card, heading,
    locator: view.locator,
    // Preserve the source string, but expose one physical/print pair per
    // page even when every model shares the same ordered list.
    pages: pageReferences(locatorsByModel ? rimPageParts(view.locator).join('；') : view.locator),
    ...(locatorsByModel && { locatorsByModel }),
    url: source.verified_html_chapters?.[view.locator]?.url ?? source.url,
    version: source.version, sourceSha256: digest,
    ...(publicationNumber && { publicationNumber }), ...(printedIssue && { printedIssue }),
    originalSha256: source.manual_sha256 ?? source.verified_html_chapters?.[view.locator]?.sha256 ?? source.html_sha256 ?? registered.storedOriginal ?? null,
  };
  // This scope includes inherited and edition-specific constraints. Never
  // copy models, code rows or values from one edition to another.
  return { id, primary, lane, citation, scope, text, textSha256: sha(text), lookup: fields,
    review: { status, verification, sourceCheck, basis: primary ? 'entry' : 'edition' },
    revision: sha(JSON.stringify([id, lane, citation, scope, text, fields, status])) } as const;
}

export function projectEntry(entry: ArchiveEntry, chunk: KnowledgeChunk, catalog: Catalog,
  components: Part[], reviewPaths: string[]) {
  if (entry.entry_id !== chunk.entryId || entry.source_id !== chunk.sourceId ||
    !chunk.heading.endsWith('｜' + entry.title) || !components.length)
    throw new Error('索引、知识卡或组件不匹配 ' + entry.entry_id);
  const views = evidenceEditions(chunk).map((view, i) => projectView(view, catalog, i === 0));
  const { edition_evidence: editions, ...original } = entry;
  const lineage = { indexSha256: sha(JSON.stringify(entry)), reviewPaths };
  return { entryId: entry.entry_id, title: entry.title, entryType: entry.entry_type, brand: chunk.brand,
    components, lineage, index: original, editionIndex: editions ?? [], views };
}
