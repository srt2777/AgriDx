/**
 * A bit indicates that a substring may be present. A clear bit excludes
 * the entire block. Collisions only cost a read. Always confirm all terms
 * on the same edition of the actual row, including very short queries.
 *
 * The inputs on both sides are the normalized library strings. Use UTF-16
 * code units, like String.includes, even across surrogate pairs.
 */
function slot(value: number) {
  const mixed = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return mixed ^ (mixed >>> 15);
}

function visit(text: string, add: (value: number) => void) {
  for (let i = 0; i + 1 < text.length; i++) {
    const a = text.charCodeAt(i), b = text.charCodeAt(i + 1);
    const pair = (a << 16) | b;
    add(slot(pair));
    add(slot(pair ^ 0x6a09e667));
    if (i + 2 >= text.length) continue;
    const c = text.charCodeAt(i + 2);
    const triple = Math.imul(pair, 65599) ^ c;
    add(slot(triple));
    // A fourth character separates numbers, model IDs and fault codes.
    if (i + 3 < text.length && (a | b | c) < 128) {
      add(slot(Math.imul(triple, 65599) ^ text.charCodeAt(i + 3)));
    }
  }
}

const MAX_BYTES = 65536;
const MIN_BYTES = 4096;

export function indexSearchBlock(rows: readonly (string | readonly string[])[]) {
  const bits = new Uint8Array(MAX_BYTES);
  let occupied = 0;
  const add = (value: number) => {
    const index = (value >>> 3) & (MAX_BYTES - 1), mask = 1 << (value & 7);
    if (!(bits[index] & mask)) {
      occupied++;
      bits[index] |= mask;
    }
  };
  for (const row of rows) {
    if (typeof row === 'string') visit(row, add);
    else for (const text of row) visit(text, add);
  }
  // Fold sparse blocks by powers of two. This preserves every set bit
  // when the reader takes the offset modulo the smaller byte length.
  let size = MAX_BYTES;
  while (size > MIN_BYTES && occupied < size) {
    size /= 2;
    for (let i = 0; i < size; i++) bits[i] |= bits[i + size];
  }
  return bits.subarray(0, size);
}

export function searchProbes(terms: string[]) {
  const probes = new Set<number>();
  const add = (value: number) => probes.add(value);
  for (const term of terms) visit(term, add);
  return [...probes];
}

export function mayContain(bits: Uint8Array, probes: readonly number[]) {
  const mask = bits.length - 1;
  return probes.every(value => bits[(value >>> 3) & mask] & (1 << (value & 7)));
}

// One optional, content-addressed asset. Require the exact ordered list
// of text block digests, so an old search index cannot hide new evidence.
export function decodeSearchIndex(raw: unknown, blocks: string[]) {
  const index = raw as { version?: number; blocks?: string[]; bytes?: string[] } | null;
  if (index?.version !== 1 || !Array.isArray(index.blocks) || index.blocks.length !== blocks.length ||
      !blocks.every((hash, i) => hash === index.blocks![i]) ||
      !Array.isArray(index.bytes) || index.bytes.length !== blocks.length) return;
  const result: Uint8Array[] = [];
  for (const encoded of index.bytes) {
    if (typeof encoded !== 'string' || encoded.length > Math.ceil(MAX_BYTES / 3) * 4) return;
    const text = atob(encoded);
    if (text.length < MIN_BYTES || text.length > MAX_BYTES || (text.length & (text.length - 1))) return;
    const bits = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bits[i] = text.charCodeAt(i);
    result.push(bits);
  }
  return result;
}
