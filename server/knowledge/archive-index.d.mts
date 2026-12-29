export const ARCHIVE_ENTRY_INDEX: 'entries.jsonl';
export const ARCHIVE_ENTRY_PARTS: 'entries.d';
export function archiveEntryFiles(indexDirectory: string): string[];
export function readArchiveEntries(indexDirectory: string): string;
export function iterateArchiveEntryParts(indexDirectory: string): Generator<string, void, unknown>;
export function iterateArchiveLines(indexDirectory: string): Generator<string, void, unknown>;
export function readArchiveEntryParts(indexDirectory: string): string[];
export function archiveHierarchyFiles(indexDirectory: string): string[];
export function readArchiveHierarchy(indexDirectory: string, read?: (relative: string) => string): string;
export function iterateArchiveHierarchy(indexDirectory: string, read?: (relative: string) => string): Generator<string, void, unknown>;
export function decodeArchiveHierarchy(indexDirectory: string, read: (relative: string) => string,
  digest: (parts: Iterable<string>) => string): { value: unknown; sha: string };
