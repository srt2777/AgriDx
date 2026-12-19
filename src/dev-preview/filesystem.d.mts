type Snapshot = Record<string, string>;
type DirectoryEntry = { name: string; isDirectory(): boolean; isFile(): boolean };

export function prepareKnowledgeSnapshot(): Promise<(() => void) | undefined>;
export function loadCompressedSnapshot(url: string): Promise<Snapshot>;
export function createReadOnlyFileSystem(snapshot: Snapshot): {
  releaseSources(): void;
  readFileSync(file: string): string;
  realpathSync(file: string): string;
  readdirSync(directory: string, options?: { withFileTypes?: boolean }): (string | DirectoryEntry)[];
};
