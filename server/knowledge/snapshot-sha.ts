import fs from 'node:fs';
import path from 'node:path';
import { ARCHIVE_ENTRY_INDEX, readArchiveEntries } from './archive-index.mjs';
import { sha256Hex } from '../../shared/sha256';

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
  return nativeHash ? nativeHash('sha256', content, 'hex') : sha256Hex(content);
}

export function computeSnapshotSha256FromContents(contents: Partial<Record<string, string | Buffer>>): string | null {
  try {
    const files: Record<string, string> = {};
    for (const name of SNAPSHOT_INDEX_FILES) {
      const content = contents[name];
      if (content === undefined) return null;
      files[`${INDEX_RELATIVE}/${name}`] = hashKnowledgeSnapshotInput(content);
    }
    const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    return hashKnowledgeSnapshotInput(JSON.stringify(sorted));
  } catch {
    return null;
  }
}

export function computeSnapshotSha256(indexRoot: string): string | null {
  try {
    const contents: Record<string, Buffer | string> = {};
    for (const name of SNAPSHOT_INDEX_FILES) {
      contents[name] = name === ARCHIVE_ENTRY_INDEX ? readArchiveEntries(indexRoot) : fs.readFileSync(path.join(indexRoot, name));
    }
    return computeSnapshotSha256FromContents(contents);
  } catch {
    return null;
  }
}
