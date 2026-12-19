import type { KnowledgePointGroup, KnowledgePoints } from '../../../shared/knowledge-points';
import { appendPoints, indexPoints, type PointColumns, type PointIndex } from './point-index';
import { checkPointBlocks, checkedPoints, type GraphRevision } from '../../../shared/knowledge-view';

async function* graphLines(body: ReadableStream<Uint8Array<ArrayBuffer>>, signal: AbortSignal) {
  const reader = body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true }), { signal }).getReader();
  let pending: string[] = [];
  try {
    while (true) {
      signal.throwIfAborted();
      const { value: text, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      let start = 0;
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
        pending.push(text.slice(start, end));
        yield pending.join('');
        pending = [];
        start = end + 1;
      }
      if (start < text.length) pending.push(text.slice(start));
    }
    yield pending.join('');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function withoutComma(line: string, required: boolean) {
  if (line.startsWith(',') !== required) throw new Error('Invalid point separator');
  return required ? line.slice(1) : line;
}

/** Read the same JSON served by the API and the static preview. Only expose
 * the new snapshot once its last block, all identities and counts agree. */
export async function readPointStream(response: Response, expected: GraphRevision, signal: AbortSignal,
  previous?: PointIndex): Promise<PointIndex> {
  signal.throwIfAborted();
  if (!response.body) throw new Error('Empty knowledge graph');
  const check = checkPointBlocks(expected);
  let points: PointIndex | undefined;
  let group: PointColumns | undefined;
  let legacy: string[] | undefined;
  let complete = false;
  let lastYield = performance.now();
  for await (const line of graphLines(response.body, signal)) {
    signal.throwIfAborted();
    if (legacy) {
      legacy.push(line);
    } else if (!points) {
      // Previous releases and ordinary JSON servers do not use line boundaries.
      if (!line.endsWith(',"groups":[')) legacy = [line];
      else {
        const { kbVersion, snapshotSha256 } = JSON.parse(line + ']}') as KnowledgePoints;
        points = { kbVersion, snapshotSha256, groups: [] };
      }
    } else if (complete) {
      if (line.trim()) throw new Error('Unexpected text after knowledge graph');
    } else if (line === ']}') {
      if (group) group = undefined;
      else complete = true;
    } else if (!group) {
      if (!line.endsWith(',"entries":[')) throw new Error('Invalid point group header');
      const header = JSON.parse(withoutComma(line, !!points.groups.length) + ']}') as KnowledgePointGroup;
      check.add(header);
      group = { collection: header.collection, label: header.label, ids: [], titles: [], uppercaseIds: true };
      points.groups.push(group);
    } else {
      const rows: unknown = JSON.parse('[' + withoutComma(line, !!group.ids.length) + ']');
      if (!Array.isArray(rows) || !rows.length || rows.length > 1024) throw new Error('Invalid point block');
      check.add({ collection: group.collection, label: group.label, entries: rows });
      appendPoints(group, rows, previous?.groups[points.groups.length - 1]);
      // Stream reads can finish in consecutive microtasks. Let the existing
      // graph react to user input and cancellation while the next one loads.
      if (performance.now() - lastYield >= 16 && typeof document !== 'undefined' && !document.hidden) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
  }
  signal.throwIfAborted();
  if (legacy) return indexPoints(checkedPoints(JSON.parse(legacy.join('\n')), expected));
  if (!complete || !points || group) throw new Error('Incomplete knowledge graph');
  check.finish(points);
  return points;
}
