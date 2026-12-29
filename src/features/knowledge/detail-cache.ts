import type { ReadAsset } from './published-filters';

type Part = { size: number; rows: unknown[] };

/**
 * Adjacent graph points often share an 8,192-ID range and a 500-entry
 * evidence file. Evict by inflated UTF-8 size as well as file count. Both
 * are bounds on input, not a promise about the browser's JS heap.
 * Only the caller's verified, immutable assets are eligible. Keep pending
 * reads separate so aborting an old selection cannot cancel a newer one.
 */
export function recentDetailParts(
  open: (digest: string, signal: AbortSignal) => Promise<Response>,
  budget = 8 * 1024 * 1024,
  capacity = 12,
): ReadAsset {
  const recent = new Map<string, Part>();
  let used = 0;
  const decoder = new TextDecoder();
  return async (digest, signal) => {
    signal.throwIfAborted();
    const hit = recent.get(digest);
    if (hit) {
      recent.delete(digest);
      recent.set(digest, hit);
      return hit.rows;
    }
    const response = await open(digest, signal);
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    const rows: unknown = JSON.parse(decoder.decode(bytes));
    const size = bytes.byteLength;
    if (!Array.isArray(rows) || size > budget || !capacity) return rows;
    // A racing reader may already have added this content-addressed file.
    const ready = recent.get(digest);
    if (ready) return ready.rows;
    for (const [key, part] of recent) {
      if (used + size <= budget && recent.size < capacity) break;
      used -= part.size;
      recent.delete(key);
    }
    recent.set(digest, { size, rows });
    used += size;
    return rows;
  };
}
