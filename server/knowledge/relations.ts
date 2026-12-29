import type { KnowledgeCatalog } from '../../shared/knowledge-catalog';
import type { KnowledgeRelations, RelationEdge } from '../../shared/knowledge-relations';
import { RELATION_FORMULA_VERSION, membershipStrength, componentStrengthByWeight, roleSimilarity } from '../../shared/relation-strength';
import { graphTaxonomyNodes, type TaxonomyNode } from '../../src/pages/KnowledgePage/knowledge-taxonomy-data';
import { getKnowledgeCatalog } from './catalog';
import { semanticRelations, type SemanticRelationsInput } from './relations-semantic';
import { peekKnowledgeSnapshot } from './snapshot';

type RelationPage = NonNullable<KnowledgeRelations['page']>;
type EdgeBlock = { count: number; at: (index: number) => RelationEdge };

// The prefix sum indexes the first edge AFTER each block. Large models
// produce millions of links. A late page should cost one binary search
// plus the rows actually returned, even when several blocks are empty.
function* edgeWindow(blocks: EdgeBlock[], ends: Float64Array, offset: number, remaining: number): Generator<RelationEdge> {
  let lo = 0, hi = ends.length;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (ends[mid] <= offset) lo = mid + 1;
    else hi = mid;
  }
  if (lo) offset -= ends[lo - 1];
  for (let slot = lo; slot < blocks.length; slot++) {
    const block = blocks[slot];
    if (!remaining) return;
    if (offset >= block.count) { offset -= block.count; continue; }
    const end = Math.min(block.count, offset + remaining);
    for (let index = offset; index < end; index++) yield block.at(index);
    remaining -= end - offset;
    offset = 0;
  }
}

/** Keep one index per taxonomy node. The quadratic cross-model edges are generated on demand. */
function indexKnowledgeRelations(catalog: KnowledgeCatalog, semantic: SemanticRelationsInput) {
  const nodes = graphTaxonomyNodes(catalog);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const membership = new Map<string, number>();
  const members: RelationEdge[] = [];
  for (const node of nodes) {
    if (!node.parent) continue;
    const parent = byId.get(node.parent);
    if (!parent) continue;
    const strength = membershipStrength(parent.count, node.count);
    membership.set(node.id, strength);
    members.push({ from: parent.id, to: node.id, type: 'membership', strength, basis: '目录归属', evidence: { parentCount: parent.count, childCount: node.count } });
  }
  type Part = { node: TaxonomyNode; weight: number; membership: number };
  const names = new Map<string, Part[]>();
  for (const node of nodes) {
    if (node.level !== 'part' && node.level !== 'component') continue;
    const key = JSON.stringify([node.level, node.label]);
    const group = names.get(key) ?? [];
    group.push({ node, weight: Math.log1p(node.count), membership: membership.get(node.id) ?? 0 });
    names.set(key, group);
  }
  const sharedComponent = (left: Part, right: Part): RelationEdge => {
    const { node: a, membership: aMembership } = left, { node: b, membership: bMembership } = right;
    const similarity = roleSimilarity(a.roleCoverage, b.roleCoverage);
    return { from: a.id, to: b.id, type: 'shared-component',
      strength: componentStrengthByWeight(left.weight, right.weight, similarity, aMembership, bMembership),
      basis: '跨机型同名部件', evidence: { name: a.label, leftCount: a.count, rightCount: b.count,
        roleCoverageSimilarity: similarity, leftMembership: aMembership, rightMembership: bMembership } };
  };
  const blocks: EdgeBlock[] = [{ count: members.length, at: i => members[i] }];
  for (const group of names.values()) {
    // Taxonomy visits each brand/model contiguously. Same-name parts within the
    // same model have no cross-model edge; every later model follows in wire order.
    let nextModel = 0;
    for (const left of group) {
      while (nextModel < group.length && group[nextModel].node.query.brand === left.node.query.brand &&
        group[nextModel].node.query.model === left.node.query.model) nextModel++;
      const first = nextModel;
      if (first < group.length) blocks.push({ count: group.length - first, at: i => sharedComponent(left, group[first + i]) });
    }
  }
  const candidates = semanticRelations(semantic, new Set(byId.keys()));
  blocks.push({ count: candidates.edges.length, at: i => candidates.edges[i] });
  let total = 0;
  const ends = Float64Array.from(blocks, block => (total += block.count));
  const nodeIds = nodes.map(node => node.id);
  const limitations = ['启发式强度仅表示资料关联紧密度，不代表概率、维修因果、先修关系、适用性或兼容性。'];
  Object.freeze(nodeIds); Object.freeze(candidates.degraded); Object.freeze(limitations);
  const header = { kbVersion: catalog.kbVersion ?? null, snapshotSha256: catalog.snapshotSha256 ?? null,
    formulaVersion: RELATION_FORMULA_VERSION, nodes: nodeIds };
  function read(page?: RelationPage) {
    return { ...header, edges: edgeWindow(blocks, ends, page?.offset ?? 0, page?.limit ?? total),
      degraded: candidates.degraded, limitations, ...(page ? { page } : {}) };
  }
  return { total, read };
}

function materialize(index: ReturnType<typeof indexKnowledgeRelations>): KnowledgeRelations {
  const data = index.read();
  const edges = Array.from(data.edges, edge => { Object.freeze(edge.evidence); return Object.freeze(edge); });
  Object.freeze(edges);
  return Object.freeze({ ...data, edges });
}

/** Object consumers retain the complete, immutable relation array. */
export function buildKnowledgeRelations(catalog: KnowledgeCatalog, semantic: SemanticRelationsInput = {}): KnowledgeRelations {
  return materialize(indexKnowledgeRelations(catalog, semantic));
}

const indexes = new WeakMap<KnowledgeCatalog, ReturnType<typeof indexKnowledgeRelations>>();
function indexForCatalog(catalog: KnowledgeCatalog) {
  let index = indexes.get(catalog);
  if (!index) {
    const snapshot = peekKnowledgeSnapshot();
    index = indexKnowledgeRelations(catalog, snapshot?.getCatalog() === catalog ? snapshot.semantic : {});
    indexes.set(catalog, index);
  }
  return index;
}

const cache = new WeakMap<KnowledgeCatalog, KnowledgeRelations>();
export function relationsForCatalog(catalog: KnowledgeCatalog): KnowledgeRelations {
  let data = cache.get(catalog);
  if (!data) { data = materialize(indexForCatalog(catalog)); cache.set(catalog, data); }
  return data;
}
export function getKnowledgeRelations(): KnowledgeRelations { return relationsForCatalog(getKnowledgeCatalog()); }

function relationPage(params: URLSearchParams, total: number): RelationPage | undefined {
  if (!params.has('offset') && !params.has('limit')) return undefined;
  if (params.getAll('offset').length > 1 || params.getAll('limit').length > 1) throw new RangeError('关系分页参数不能重复。');
  const rawOffset = params.get('offset') ?? '0', rawLimit = params.get('limit') ?? '2000';
  if (!/^(0|[1-9]\d{0,8})$/.test(rawOffset) || !/^[1-9]\d{0,4}$/.test(rawLimit)) throw new RangeError('关系分页参数无效。');
  const offset = Number(rawOffset), limit = Number(rawLimit);
  if (limit > 10000 || offset > total) throw new RangeError('关系分页超出范围。');
  return { offset, limit, total, hasMore: offset + limit < total };
}

export function readCatalogRelations(catalog: KnowledgeCatalog, params: URLSearchParams) {
  const index = indexForCatalog(catalog);
  return index.read(relationPage(params, index.total));
}

/** Optional deterministic paging for callers holding a materialized graph. */
export function pageKnowledgeRelations(relations: KnowledgeRelations, params: URLSearchParams): KnowledgeRelations {
  const page = relationPage(params, relations.edges.length);
  return page ? { ...relations, edges: relations.edges.slice(page.offset, page.offset + page.limit), page } : relations;
}
