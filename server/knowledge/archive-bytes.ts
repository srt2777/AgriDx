import fs from 'node:fs';
import path from 'node:path';
import { archiveEntryFiles } from './archive-index.mjs';

const zstd = typeof process === 'undefined' ? undefined : process.getBuiltinModule?.('node:zlib');

// Preserve the UTF-8 replacement and BOM semantics of readArchiveEntryParts.
// Retain valid raw bytes so unchanged reloads can hash the disk input directly.
// Changed data is always parsed from the very same read as its digest.
export const validUtf8 = typeof process !== 'undefined' ? process.getBuiltinModule?.('node:buffer')?.isUtf8 : undefined;

// A reload rechecks almost 2 GB of files. Give readFileSync a bounded,
// per-pass buffer for successive large regular files. Small files and
// unbounded inputs keep their own storage. Older Node versions ignore the
// allocator option and still return an independent buffer.
export function snapshotBuffer() {
  let slab: Buffer | undefined;
  return (bytes: number) => {
    const unit = 1024 * 1024;
    if (bytes < 65536 || bytes > 36 * unit) return Buffer.allocUnsafeSlow(bytes);
    if (!slab || slab.length < bytes) slab = Buffer.allocUnsafeSlow(Math.ceil(bytes / unit) * unit);
    return slab;
  };
}

export function readCardBytes(file: string, buffer?: ReturnType<typeof snapshotBuffer>): string | Buffer {
  const bytes = buffer ? fs.readFileSync(file, { buffer }) : fs.readFileSync(file);
  return typeof bytes === 'string' || validUtf8?.(bytes) ? bytes : bytes.toString('utf8');
}

/** Consumers must finish using the yielded bytes before advancing.
 * Set singlePartPerFile when retaining these inputs for later use. */
export function* snapshotPartStream(directory: string, singlePartPerFile = false) {
  // Standalone readers expose these bytes after validation. The snapshot
  // reader consumes one shard at a time and retains only compressed data.
  const buffer = !singlePartPerFile && zstd?.zstdCompressSync ? snapshotBuffer() : undefined;
  const files = archiveEntryFiles(directory);
  for (const [i, file] of files.entries()) {
    const raw = readCardBytes(path.join(directory, file), buffer);
    const separator = raw.length > 0 && i + 1 < files.length &&
      (typeof raw === 'string' ? !raw.endsWith('\n') : raw[raw.length - 1] !== 10);
    if (separator && singlePartPerFile) yield raw.toString() + '\n';
    else {
      yield raw;
      if (separator) yield '\n';
    }
  }
}
