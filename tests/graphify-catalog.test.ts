import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeCatalog } from '../server/knowledge/catalog';
import { graphTaxonomyNodes, taxonomyNodes, type TaxonomyNode } from '../src/pages/KnowledgePage/knowledge-taxonomy-data';
import { membershipPath } from '../src/pages/KnowledgePage/knowledge-graph-path';
import { buildGraphifyCatalog, graphifyJson } from '../scripts/export-graphify';
import { loadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { evidenceEditions } from '../server/knowledge/types';

const sample = (id: string, parent?: string): TaxonomyNode => ({ id, parent, label: id, level: 'part', order: 0, count: 1, query: {} });
test('catalog path joins branches through the nearest parent and never invents a cross-brand path', () => {
  const nodes = [sample('brand'), sample('model', 'brand'), sample('a', 'model'), sample('b', 'model'), sample('other')];
  assert.deepEqual(membershipPath(nodes, 'a', 'b')?.map(node => node.id), ['a', 'model', 'b']);
  assert.deepEqual(membershipPath(nodes, 'a', 'a')?.map(node => node.id), ['a']);
  assert.equal(membershipPath(nodes, 'a', 'other'), null);
  assert.equal(membershipPath(nodes, 'a', 'missing'), null);
  assert.equal(membershipPath([sample('x', 'y'), sample('y', 'x')], 'x', 'y'), null);
});

test('Graphify export preserves visible catalog identities and evidence without exporting excluded nodes or bodies', () => {
  const catalog = loadKnowledgeCatalog(), original = taxonomyNodes(catalog), visible = graphTaxonomyNodes(catalog);
  const graph = buildGraphifyCatalog();
  assert.equal(graph.graph.kb_version, catalog.kbVersion);
  const ids = new Set(graph.nodes.map(node => node.id));
  assert.equal(ids.size, graph.nodes.length);
  assert.ok(original.some(node => node.query.brand === '千寻位置'));
  assert.ok(visible.every(node => ids.has(node.id)));
  assert.ok(original.filter(node => node.query.brand === '千寻位置').every(node => !ids.has(node.id)));
  assert.ok(!graph.nodes.some(node => node.label === '千寻位置' || node.label === 'QY210 Pro' || node.label === 'QYBD-2.5SD'));
  assert.ok(ids.has(JSON.stringify(['learning', 'general'])));
  assert.ok(ids.has(JSON.stringify(['learning', 'terminology'])));
  // Preserve the exact (relation, source, target) tuple. Nested sets use
  // the actual node IDs and avoid encoding every link twice as JSON.
  const targets = new Map<unknown, Map<unknown, Set<unknown>>>();
  for (const { relation, source, target, confidence } of graph.links) {
    assert.ok(ids.has(source) && ids.has(target));
    assert.equal(confidence, 'EXTRACTED');
    let branch = targets.get(relation);
    if (!branch) targets.set(relation, branch = new Map());
    let members = branch.get(source);
    if (!members) branch.set(source, members = new Set());
    assert.ok(!members.has(target), 'duplicate graph link');
    members.add(target);
  }
  const relations = [...targets.values()];
  assert.ok(graph.nodes.some(node => node.node_type === 'evidence' && node.source_id && node.source_file && node.source_location));
  const bySource = new Map<unknown, Map<unknown, typeof graph.nodes[number]>>();
  for (const node of graph.nodes) {
    if (node.node_type !== 'evidence') continue;
    assert.ok(!Object.hasOwn(node, 'content'));
    let entries = bySource.get(node.source_id);
    if (!entries) bySource.set(node.source_id, entries = new Map());
    assert.ok(!entries.has(node.entry_id), 'duplicate evidence in one manual');
    entries.set(node.entry_id, node);
  }
  const snapshot = loadKnowledgeSnapshot();
  for (const fact of snapshot.chunks.filter(chunk => chunk.entryId && chunk.sourceId && chunk.brand !== '千寻位置' && chunk.diagnosticEvidence !== false)) {
    for (const view of evidenceEditions(fact)) {
      const node = bySource.get(view.sourceId)?.get(view.entryId);
      assert.ok(node, `missing manual evidence ${view.entryId}/${view.sourceId}`);
      assert.equal(node.source_location, view.locator);
      assert.deepEqual(node.pages, view.pages ?? null);
      if (view.sourceId === fact.sourceId) assert.equal(node.id, `entry:${fact.entryId}`);
      for (const model of view.models ?? snapshot.entryModels.get(view.entryId!)!) {
        const source = JSON.stringify([view.brand, model]);
        assert.ok(relations.some(branch => branch.get(source)?.has(node.id)));
      }
    }
  }
});

test('Graphify 分段输出保留节点、关联、转义与顺序，包括空表和跨段边界', () => {
  for (const size of [0, 1, 255, 256, 257, 513]) {
    const nodes = Array.from({ length: size }, (_, i) => ({ id: '型号"\\' + i, name: '图组\n位置 ' + i }));
    const links = nodes.slice(1).map(({ id }, i) => ({ source: nodes[i].id, target: id }));
    const data = { directed: true, multigraph: false,
      graph: { schema_version: 1, origin: 'test', kb_version: null, limitations: '测试' }, nodes, links };
    const parts = [...graphifyJson(data)];
    assert.equal(parts.join(''), JSON.stringify(data));
    for (const [key, rows] of [['nodes', nodes], ['links', links]] as const) {
      const start = parts.indexOf(',"' + key + '":[');
      assert.ok(start > 0);
      const groups = parts.slice(start + 1, parts.indexOf(']', start + 1));
      assert.equal(groups.length, Math.ceil(rows.length / 256));
      for (const [index, group] of groups.entries()) {
        assert.deepEqual(JSON.parse('[' + group.replace(/^,/, '') + ']'), rows.slice(index * 256, (index + 1) * 256));
      }
    }
  }
});
