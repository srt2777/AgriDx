import type { KnowledgePointGroup, KnowledgePoints } from '../../../shared/knowledge-points';
import { titleAt } from './point-titles';
import { yieldGraph } from './yield-graph';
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

function copyPrefix(group: PointColumns, prior: PointColumns, count: number) {
  group.ids = prior.ids.slice(0, count);
  group.titles = Array.isArray(prior.titles) ? prior.titles.slice(0, count) : prior.titles.prefix(count);
  group.uppercaseIds = prior.uppercaseIds || group.ids.every(id => /^[A-Z0-9._-]+$/.test(id));
}

/** Read the same JSON served by the API and the static preview. Only expose
 * the new snapshot once its last block, all identities and counts agree. */
export async function readPointStream(response: Response, expected: GraphRevision, signal: AbortSignal,
  previous?: PointIndex, progress?: (rows: number) => void): Promise<PointIndex> {
  signal.throwIfAborted();
  if (!response.body) throw new Error('Empty knowledge graph');
  const check = checkPointBlocks(expected);
  // Intern only exact repeats, one slot per hash for this stream. This
  // avoids a second pass over every title after the last block arrives.
  const titles: string[] = [];
  let points: PointIndex | undefined;
  let group: PointColumns | undefined;
  // Most updates leave the large brand groups untouched. Keep a count of
  // matching rows instead of allocating two temporary columns for them.
  let prefix = 0;
  let prior: PointColumns | undefined;
  let legacy: string[] | undefined;
  let complete = false;
  let rowsRead = 0, reported = 0;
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
      if (group) {
        if (prior && !group.ids.length) {
          if (prefix === prior.ids.length) points.groups[points.groups.length - 1] = prior;
          else copyPrefix(group, prior, prefix);
        }
        group = prior = undefined;
        prefix = 0;
      } else complete = true;
    } else if (!group) {
      if (!line.endsWith(',"entries":[')) throw new Error('Invalid point group header');
      const header = JSON.parse(withoutComma(line, !!points.groups.length) + ']}') as KnowledgePointGroup;
      check.add(header);
      group = { collection: header.collection, label: header.label, ids: [], titles: [], uppercaseIds: true };
      const candidate = previous?.groups[points.groups.length];
      prior = candidate?.collection === group.collection && candidate.label === group.label ? candidate : undefined;
      points.groups.push(group);
    } else {
      const rows: unknown = JSON.parse('[' + withoutComma(line, prefix > 0 || !!group.ids.length) + ']');
      if (!Array.isArray(rows) || !rows.length || rows.length > 1024) throw new Error('Invalid point block');
      const offset = prefix || group.ids.length;
      // Share matching strings with the old display AND the ID validation
      // set. Only exact, same-position strings are eligible. Malformed rows
      // still reach check.add and duplicate checks span the entire stream.
      let identical = !!prior && group.ids.length === 0;
      if (prior) for (let i = 0; i < rows.length; i++) {
        const row = rows[i], at = offset + i;
        if (Array.isArray(row) && typeof row[0] === 'string' && row[0] === prior.ids[at]) {
          row[0] = prior.ids[at];
          if (row[1] !== titleAt(prior.titles, at)) identical = false;
        } else identical = false;
      }
      check.add({ collection: group.collection, label: group.label, entries: rows });
      rowsRead += rows.length;
      if (progress && (!reported || rowsRead - reported >= 16_384) &&
          rowsRead < expected.archivedEntries + expected.learningEntries) {
        progress(rowsRead);
        reported = rowsRead;
      }
      if (identical) prefix += rows.length;
      else {
        if (prefix && prior) copyPrefix(group, prior, prefix);
        prefix = 0;
        appendPoints(group, rows, prior);
        if (Array.isArray(group.titles)) for (let i = offset; i < group.titles.length; i++) {
          const title = group.titles[i];
          let slot = title.length;
          for (let j = 0; j < title.length; j++) slot = (31 * slot + title.charCodeAt(j)) & 65535;
          if (titles[slot] === title) group.titles[i] = titles[slot];
          else titles[slot] = title;
        }
      }
      // Stream reads can finish in consecutive microtasks. Let the existing
      // graph react to user input and cancellation while the next one loads.
      if (performance.now() - lastYield >= 8 && typeof document !== 'undefined' && !document.hidden) {
        await yieldGraph();
        lastYield = performance.now();
      }
    }
  }
  signal.throwIfAborted();
  if (legacy) return indexPoints(checkedPoints(JSON.parse(legacy.join('\n')), expected), previous);
  if (!complete || !points || group) throw new Error('Incomplete knowledge graph');
  check.finish(points);
  progress?.(rowsRead);
  return points;
}
