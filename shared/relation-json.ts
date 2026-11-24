import type { KnowledgeRelations, RelationEdge } from './knowledge-relations';

/** The complete graph can exceed the engine's maximum string length. Keep the
 * normal JSON wire format, including property order, without joining all edges. */
export function* relationJsonChunks(relations: Omit<KnowledgeRelations, 'edges'> & { edges: Iterable<RelationEdge> }): Generator<string> {
  let prefix = '{';
  for (const [key, value] of Object.entries(relations)) {
    if (value === undefined) continue;
    const field = prefix + JSON.stringify(key) + ':';
    prefix = ',';
    if (key !== 'edges') {
      yield field + JSON.stringify(value);
      continue;
    }
    yield field + '[';
    const batch: string[] = [];
    let comma = '';
    for (const edge of relations.edges) {
      batch.push(JSON.stringify(edge));
      if (batch.length === 256) {
        yield comma + batch.join(',');
        comma = ',';
        batch.length = 0;
      }
    }
    if (batch.length) yield comma + batch.join(',');
    yield ']';
  }
  yield '}';
}
