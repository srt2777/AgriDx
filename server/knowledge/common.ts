import fs from 'node:fs';
import path from 'node:path';
import { isCommonDefinition, type CommonFrameworkDefinition } from '../../shared/common-knowledge';
import type { KnowledgeChunk } from './retriever';
export { buildCommonFramework, commonEntryIds } from '../../shared/catalog-selection';

export interface HierarchyLink { component_id: string; part_ids: string[] }
export interface HierarchyRecord {
  entry_id: string;
  components: HierarchyLink[];
  edition_components?: Record<string, HierarchyLink[]>;
}

export function linksForSource(record: HierarchyRecord, sourceId: string): HierarchyLink[] {
  return record.edition_components?.[sourceId] ?? record.components;
}

/** Count facts after filtering the manual evidence to the requested scope. */
export function distinctFactCount(views: readonly KnowledgeChunk[]): number {
  return new Set(views.map(view => view.entryId)).size;
}

export interface RetrievalOrganization {
  entryComponents: Readonly<Record<string, readonly string[]>>;
  editionComponents?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  symptoms: readonly { id: string; terms: readonly string[]; componentIds: readonly string[] }[];
}

export function componentsForEvidence(organization: RetrievalOrganization, view: KnowledgeChunk): readonly string[] {
  return organization.editionComponents?.[view.entryId!]?.[view.sourceId!] ?? organization.entryComponents[view.entryId!] ?? [];
}
const INDEX_ROOT = path.resolve(process.cwd(), '知识库/整理后的知识库/农用拖拉机知识库');
const INFORMATION_TYPES = new Set(['资料索引', '资料核验', '机型资料', '资料缺口', '系统适用边界']);

/** Fail startup on stale mappings rather than displaying unsupported diagnostic relationships. */
export function validateCommonDefinition(value: unknown, chunks: KnowledgeChunk[], hierarchy: HierarchyRecord[], componentIds: string[]): CommonFrameworkDefinition {
  if (!isCommonDefinition(value)) throw new Error('通用框架格式无效');
  const unique = (ids: string[], label: string) => {
    if (new Set(ids).size !== ids.length) throw new Error(`通用框架编号重复：${label}`);
  };
  unique(value.systems.map(x => x.id), '系统');
  unique(value.systems.flatMap(x => x.performanceTargets.map(p => p.id)), '性能');
  unique(value.symptoms.map(x => x.id), '表现');
  unique(value.links.map(x => x.entryId), '条目');
  const systems = new Map(value.systems.map(x => [x.id, x]));
  const performances = new Map(value.systems.flatMap(x => x.performanceTargets.map(p => [p.id, x] as const)));
  const symptoms = new Map(value.symptoms.map(x => [x.id, x]));
  // Only records explicitly linked by this framework participate here.
  // The catalog independently checks coverage of the entire hierarchy.
  const referenced = new Set(value.links.map(link => link.entryId));
  const byId = new Map<string, KnowledgeChunk>();
  const associations = new Map<string, HierarchyLink[]>();
  for (const chunk of chunks) if (chunk.entryId && referenced.has(chunk.entryId)) byId.set(chunk.entryId, chunk);
  for (const row of hierarchy) if (referenced.has(row.entry_id)) associations.set(row.entry_id, row.components);
  for (const system of value.systems) {
    if (system.componentIds.some(id => !componentIds.includes(id))) throw new Error(`通用系统组件不存在：${system.id}`);
  }
  for (const symptom of value.symptoms) {
    if (symptom.systemIds.some(id => !systems.has(id)) || symptom.performanceIds.some(id =>
      !performances.has(id) || !symptom.systemIds.includes(performances.get(id)!.id))) {
      throw new Error(`通用表现关联无效：${symptom.id}`);
    }
  }
  for (const link of value.links) {
    const chunk = byId.get(link.entryId);
    if (!chunk || INFORMATION_TYPES.has(chunk.entryType!)) throw new Error(`通用关联不能引用资料信息或未知条目：${link.entryId}`);
    if (link.symptomIds.some(id => !symptoms.has(id)) || link.performanceIds.some(id => !performances.has(id))) {
      throw new Error(`通用关联目标不存在：${link.entryId}`);
    }
    unique(link.stages.map(x => x.id), link.entryId);
    for (const id of link.performanceIds) {
      if (!associations.get(link.entryId)?.some(x => performances.get(id)!.componentIds.includes(x.component_id))) {
        throw new Error(`通用性能与原组件不一致：${link.entryId}/${id}`);
      }
    }
    for (const id of link.symptomIds) {
      if (!symptoms.get(id)!.performanceIds.some(p => link.performanceIds.includes(p))) {
        throw new Error(`通用表现与性能不一致：${link.entryId}/${id}`);
      }
    }
    for (const stage of link.stages) {
      if (stage.evidenceTerms.some(term => !chunk.text.includes(term))) {
        throw new Error(`通用阶段没有原知识段文字依据：${link.entryId}/${stage.id}`);
      }
    }
  }
  return value;
}

export function loadCommonDefinition(chunks: KnowledgeChunk[], hierarchy: HierarchyRecord[], componentIds: string[]) {
  return validateCommonDefinition(JSON.parse(fs.readFileSync(path.join(INDEX_ROOT, '通用框架.json'), 'utf8')), chunks, hierarchy, componentIds);
}

/** Called only after the catalog has validated these same hierarchy/framework inputs. */
export function buildRetrievalOrganization(hierarchy: HierarchyRecord[], definition: CommonFrameworkDefinition): RetrievalOrganization {
  const systems = new Map(definition.systems.map(system => [system.id, system]));
  // Match the immutable navigation paths shared by a server generation.
  // A standalone caller still gets independent, mutable arrays.
  const projected = new WeakMap<HierarchyLink[], string[]>();
  function componentIds(links: HierarchyLink[]): string[] {
    if (!Object.isFrozen(hierarchy) || !Object.isFrozen(links)) return links.map(link => link.component_id);
    const prior = projected.get(links);
    if (prior) return prior;
    const ids = links.map(link => link.component_id);
    Object.freeze(ids);
    projected.set(links, ids);
    return ids;
  }
  const editionComponents = Object.fromEntries(hierarchy.filter(record => record.edition_components).map(record => [
    record.entry_id, Object.fromEntries(Object.entries(record.edition_components!).map(([source, links]) => [
      source, componentIds(links),
    ])),
  ]));
  return {
    entryComponents: Object.fromEntries(hierarchy.map(record => [record.entry_id,
      componentIds(record.components)])),
    ...(Object.keys(editionComponents).length ? { editionComponents } : {}),
    symptoms: definition.symptoms.map(symptom => ({ id: symptom.id,
      terms: [symptom.name, ...symptom.aliases],
      componentIds: [...new Set(symptom.systemIds.flatMap(id => systems.get(id)!.componentIds))],
    })),
  };
}
