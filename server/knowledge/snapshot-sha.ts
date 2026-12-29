import fs from 'node:fs';
import path from 'node:path';
import { ARCHIVE_ENTRY_INDEX, readArchiveHierarchy } from './archive-index.mjs';
import { snapshotPartStream } from './archive-bytes';
import { sha256Hex, sha256TextParts } from '../../shared/sha256';

/**
 * Snapshot identity for the graph: one SHA over exactly the three index files
 * the catalog and the graph derive from (hierarchy.json + entries.jsonl +
 * sources.json). Any classification or entry change moves the SHA, so a graph
 * built from an older snapshot can never pass as current. Mirrors the
 * semantic-report digest style: SHA-256 over a sorted {path: fileSha256} map.
 *
 * The dev-preview browser bundle imports this module through the causal
 * loader. Resolve Node's built-in hash at runtime and use the same pure
 * implementation for previews without the built-in module.
 */
export const SNAPSHOT_INDEX_FILES = ['hierarchy.json', 'entries.jsonl', 'sources.json'] as const;
const INDEX_RELATIVE = '知识库/整理后的知识库/农用拖拉机知识库';
const nativeHash = typeof process !== 'undefined' ? process.getBuiltinModule?.('node:crypto')?.hash : undefined;

export function hashKnowledgeSnapshotInput(content: string | Uint8Array): string {
  if (nativeHash) return nativeHash('sha256', content, 'hex');
  return typeof content === 'string' && content.length > 65_536 ? sha256TextParts([content]) : sha256Hex(content);
}

/** Hash successive JSON arrays without holding a second archive-sized string.
 * Chunk at whole rows so Unicode, escaping and the legacy digest stay exact. */
export function hashKnowledgeSnapshotRows(...tables: Iterable<unknown>[]): string {
  const hash = typeof process !== 'undefined' && process.getBuiltinModule?.('node:crypto')?.createHash('sha256');
  const rows = serializedRows(tables);
  if (!hash) return sha256TextParts(rows);
  for (const row of rows) hash.update(row);
  return hash.digest('hex');
}

function* serializedRows(tables: readonly Iterable<unknown>[]) {
  for (const table of tables) {
    yield '[';
    let comma = '';
    const block: unknown[] = [];
    for (const row of table) {
      block.push(row);
      if (block.length === 512) {
        yield comma + JSON.stringify(block).slice(1, -1);
        comma = ',';
        block.length = 0;
      }
    }
    if (block.length) yield comma + JSON.stringify(block).slice(1, -1);
    yield ']';
  }
}

// Part boundaries already carry the exact line separators of the logical
// index. Feeding each part into the same hash avoids a giant joined string.
export function hashArchiveParts(parts: Iterable<string | Uint8Array>): string {
  const hash = typeof process !== 'undefined' && process.getBuiltinModule?.('node:crypto')?.createHash('sha256');
  if (!hash) {
    return sha256TextParts(decodedArchiveParts(parts));
  }
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
}

function* decodedArchiveParts(parts: Iterable<string | Uint8Array>) {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  for (const part of parts) yield typeof part === 'string' ? part : decoder.decode(part);
}

export function snapshotSha256FromDigests(digests: Record<typeof SNAPSHOT_INDEX_FILES[number], string>): string {
  const files: Record<string, string> = {};
  for (const name of [...SNAPSHOT_INDEX_FILES].sort()) files[`${INDEX_RELATIVE}/${name}`] = digests[name];
  return hashKnowledgeSnapshotInput(JSON.stringify(files));
}

export function computeSnapshotSha256FromContents(contents: Partial<Record<string, string | Buffer | string[]>>): string | null {
  try {
    const digests = {} as Record<typeof SNAPSHOT_INDEX_FILES[number], string>;
    for (const name of SNAPSHOT_INDEX_FILES) {
      const content = contents[name];
      if (content === undefined) return null;
      digests[name] = Array.isArray(content) ? hashArchiveParts(content) : hashKnowledgeSnapshotInput(content);
    }
    return snapshotSha256FromDigests(digests);
  } catch {
    return null;
  }
}

export function computeSnapshotSha256(indexRoot: string): string | null {
  try {
    const digests = {} as Record<typeof SNAPSHOT_INDEX_FILES[number], string>;
    for (const name of SNAPSHOT_INDEX_FILES) {
      digests[name] = name === ARCHIVE_ENTRY_INDEX
        ? hashArchiveParts(snapshotPartStream(indexRoot))
        : name === 'hierarchy.json' ? hashKnowledgeSnapshotInput(readArchiveHierarchy(indexRoot))
        : hashKnowledgeSnapshotInput(fs.readFileSync(path.join(indexRoot, name)));
    }
    return snapshotSha256FromDigests(digests);
  } catch {
    return null;
  }
}
