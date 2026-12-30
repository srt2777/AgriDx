import { serviceIds } from '../../shared/service-topics';
import { packServiceEntries } from '../../shared/retrieval-service';
import { manualDirectory, type ManualLibrary } from '../../shared/retrieval-manual';
import { isPrintedCause, isTableSource, packFaultTables } from '../../shared/retrieval-symptoms';
import { MANUAL_TOPIC } from '../../server/knowledge/manual-topic';
import { selectionBand, indexedCell } from '../../server/knowledge/table-selection';
import { publicationKey, publicationTerms } from '../../server/knowledge/publication-lookup';
import { tyreChartField } from '../../server/knowledge/tyre-lookup';
import { engineTerms, isEngineRow } from '../../server/knowledge/engine-trouble';
import { wheelTableKeys } from '../../server/knowledge/wheel-table';
import { figureLabelKeys } from '../../server/knowledge/figure-legend';
import { packIntake, packPositionComponents } from '../../shared/retrieval-intake';
import { exportRetrievalManifest } from '../../shared/retrieval-manifest';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { compileVectorStatistics } from '../../server/knowledge/vectorRecall';
import { archiveApplicability, archiveModelKeys, canonicalBrand, collectIndexedModels, resolveScope } from '../../server/knowledge/scope';
import { documentedFaultCodeRange } from '../../server/knowledge/fault-codes';
import { directLookupOnly, prepareChunk } from '../../server/knowledge/retriever';
import { evidenceEditions } from '../../server/knowledge/types';
import { causalEdgesForSnapshot } from '../../server/knowledge/causal';
import type { KnowledgeChunk } from '../../server/knowledge/types';
import type { RetrievalData } from '../../server/knowledge/retrieval-data';
import type { ArchiveSource } from '../../server/knowledge/archive';
import { fenderIndexKeys } from '../../server/knowledge/fender-chart';
import { rimTreadIndexKey } from '../../server/knowledge/rim-tread';
import { axleIndexKeys } from '../../server/knowledge/axle-chart';
import { sriSpeedIndexKeys } from '../../server/knowledge/sri-speed';
import { controllerRowKey, figureBucket, packView, unpackView, rimTyreKey, tableRowKey, type CompiledRetrieval, type PackedFact, type RetrievalProfile } from '../../shared/compiled-retrieval';

/** Compile only public, validated evidence. Neither diagnostic questions nor
 * browser sessions are inputs, and no original PDF is embedded. */
export function exportCompiledRetrieval(snapshot: RetrievalData, sources: ArchiveSource[], directory: string,
  onIntake?: (digest: string) => void, library?: ManualLibrary) {
  const emit = (value: unknown) => {
    const bytes = gzipSync(JSON.stringify(value));
    const sha = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(join(directory, 'knowledge-retrieval-' + sha + '.bin'), bytes);
    return sha;
  };
  const perPart = 600;
  const figures: Record<string, number[][]> = Object.create(null);
  const tableRows: Record<string, number[]> = Object.create(null);
  const ranges: CompiledRetrieval['ranges'] = [];
  const identities: KnowledgeChunk[] = [];
  const locations = new Map<string, number>();
  const service: KnowledgeChunk[][] = [];
  let views: KnowledgeChunk[] = [];
  const profiles: RetrievalProfile[] = [], parts: string[] = [];
  const ids = new Map<string, number>();
  const texts: string[] = [];
  let rows: PackedFact[] = [];
  // Co-locate global facts and likely open-question candidates. This is
  // purely a layout hint: the runtime still checks the live, specific scope.
  const open = resolveScope('', { machineType: '拖拉机' });
  const isGlobal = (c: KnowledgeChunk) => !c.entryId || c.entryType === '通识学习' || c.model === '具体系列待核实' ||
    c.singleFaultRow || c.spnFmiTable || c.faultCodes?.length ||
    c.entryType === '维护/故障知识' && c.requiredManualNumber && documentedFaultCodeRange(c.text);
  const order = snapshot.chunks.map((chunk, position) => {
    const editions = evidenceEditions(chunk);
    if (chunk.entryId && chunk.entryType !== '通识学习') identities.push(...editions);
    const group = editions.some(isGlobal) ? 0 : editions.some(c => archiveApplicability(c, open)) ? 1 : 2;
    return { editions, position, group, models: editions.flatMap(archiveModelKeys).join('/') };
  });
  order.sort((a, b) => a.group - b.group || (a.models < b.models ? -1 : a.models > b.models ? 1 : a.position - b.position));
  function flush() {
    if (!rows.length) return;
    const global = views.some(isGlobal);
    const primary = rows.map(([first]) => first);
    const learning = primary.filter(([n]) => profiles[n][0].entryType === '通识学习' && profiles[n][0].diagnosticEvidence === false).length;
    ranges.push({ global, learning, profiles: [...new Set(rows.flatMap(row => row.map(([id]) => id)))],
      archived: primary.filter(([, row]) => row.entryId).length - learning,
      brands: [...new Set(views.flatMap(c => canonicalBrand(c.brand) ?? []))],
      models: [...new Set(views.flatMap(archiveModelKeys))] });
    const labels = new Map<string, Set<number>>();
    for (const view of views) {
      const manual = view.requiredManualNumber;
      if (!manual) continue;
      const keys = figureLabelKeys(view);
      if (!keys.length) continue;
      const buckets = labels.get(manual) ?? new Set<number>();
      for (const key of keys) buckets.add(figureBucket(key));
      labels.set(manual, buckets);
    }
    for (const [manual, buckets] of labels) {
      (figures[manual] ??= []).push([parts.length, ...[...buckets].sort((a, b) => a - b)]);
    }
    parts.push(emit(rows));
    rows = [];
    views = [];
  }
  for (const { position, editions } of order) {
    const chunk = snapshot.chunks[position];
    views.push(...editions);
    if (chunk.entryId) {
      if (locations.has(chunk.entryId)) throw new Error('Duplicate compiled knowledge identity');
      locations.set(chunk.entryId, parts.length);
    }
    for (const view of editions) {
      for (const term of publicationTerms(view)) {
        const ids = tableRows[publicationKey(term)] ??= [];
        if (ids.at(-1) !== parts.length) ids.push(parts.length);
      }
      const cell = indexedCell(view);
      if (cell) for (const key of cell.keys) {
        const ids = tableRows[selectionBand(key)] ??= [];
        if (ids.at(-1) !== parts.length) ids.push(parts.length);
      }
      const field = tyreChartField(view);
      if (field && field !== 'outerSize') {
        const ids = tableRows[view.requiredManualNumber + '｜轮胎表｜' + field] ??= [];
        if (ids.at(-1) !== parts.length) ids.push(parts.length);
      }
      if (!isEngineRow(view) || !view.requiredManualNumber) continue;
      for (const term of engineTerms(view.text)) {
        const ids = tableRows[view.requiredManualNumber + '｜排查｜' + term] ??= [];
        if (ids.at(-1) !== parts.length) ids.push(parts.length);
      }
    }
    const prepared = editions.map(view => prepareChunk(view));
    const fact = prepared.map(view => packView(view, profiles, ids));
    if (onIntake && chunk.entryId && serviceIds.has(chunk.entryId)) {
      service.push(fact.map(view => unpackView(view, profiles).chunk));
    }
    // Include secondary manuals as well as the main one. A table row may
    // straddle a shard boundary and each edition may list different models.
    for (const [profile, evidence, terms] of fact) {
      const manual = profiles[profile][0].requiredManualNumber;
      if (!manual) continue;
      if (profiles[profile][0].controllerRow && evidence.faultCodes?.length) {
        const key = controllerRowKey(manual, evidence.faultCodes[0].split(' ')[0]);
        const ids = tableRows[key] ??= [];
        if (ids.at(-1) !== parts.length) ids.push(parts.length);
      }
      const rim = rimTreadIndexKey(terms.requiredSubjects);
      // Keep every load column for the exact tyre, mounting and grade.
      // Secondary editions and the no-group query must reach every
      // matching shard. The ranker still requires an exact kg value.
      const axle = terms.requiredSubjects?.length === 4 ? axleIndexKeys(terms.requiredSubjects) : undefined;
      const keys = rim ? fenderIndexKeys(terms.requiredSubjects) ?? [rim] : axle ?? wheelTableKeys(terms.requiredSubjects) ?? sriSpeedIndexKeys(terms.requiredSubjects);
      for (const key of keys ?? []) {
        const row = tableRowKey(manual, key);
        for (const label of rim ? [row, rimTyreKey(manual, key)] : [row]) {
          const ids = tableRows[label] ??= [];
          if (ids.at(-1) !== parts.length) ids.push(parts.length);
        }
      }
    }
    texts[position] = directLookupOnly(prepared[0], prepared)
      ? '' : fact.length > 1 ? fact[0][2].heading : fact[0][2].haystack;
    rows.push(fact);
    if (rows.length === perPart) flush();
  }
  flush();
  const vocabulary = collectIndexedModels(identities);
  const locationsById = vocabulary.referenceIds.map(id => locations.get(id) ?? -1);
  const { kbVersion, snapshotSha256, fileCount, archivedEntries, learningEntries, retrievalOrganization, manualSourceIds } = snapshot;
  const data: CompiledRetrieval = { schema: 1, kbVersion, snapshotSha256, count: snapshot.chunks.length, fileCount,
    archivedEntries, learningEntries, retrievalOrganization, manualSourceIds, sources,
    profiles, parts, perPart, vocabulary, locationsById, ranges, tableRows, figures, ordinals: order.map(row => row.position),
    vectors: compileVectorStatistics(texts), causal: causalEdgesForSnapshot(snapshot) };
  let profileDigest = '';
  const digest = exportRetrievalManifest(data, emit, value => { profileDigest = value; });
  if (onIntake) {
    const positions = emit(packPositionComponents(data, snapshot.chunks));
    const intake = packIntake(data, digest, positions);
    // Copy the prepared rows, never generated answers. Keep the full reader
    // if a new edition would require alternative scope or provenance.
    const tables = snapshot.chunks.filter(row => isPrintedCause(row) || isTableSource(row) && MANUAL_TOPIC.test(row.text));
    if (tables.length && !tables.some(row => row.editionEvidence) &&
        !snapshot.chunks.some(row => row.editionEvidence?.some(view => isTableSource(view) || isPrintedCause(view)))) {
      const bundle = packFaultTables(data, digest, tables.map(prepareChunk));
      intake.faultTables = { digest: emit(bundle), count: tables.length };
    }
    if (service.length) intake.service = emit(packServiceEntries(intake, digest, service));
    if (library) intake.manual = emit(manualDirectory(intake, library, locations, { profiles: profileDigest, perPart, parts }));
    onIntake(emit(intake));
  }
  return digest;
}
