export const ARCHIVE_ENTRY_INDEX: 'entries.jsonl';
export const ARCHIVE_ENTRY_PARTS: 'entries.d';
export function archiveEntryFiles(indexDirectory: string): string[];
export function readArchiveEntries(indexDirectory: string): string;
export function readArchiveEntryParts(indexDirectory: string): string[];
