// Keep frequent prefixes only once within small adjacent runs of titles.
// An exact lookup reads its own suffix and at most one complete neighbour.
// All offsets are UTF-16 units: joining a split surrogate pair restores the
// original spelling. No normalization is applied to what the reader sees.
const BLOCK = 512;
const RUN = 8;
export const PACK_TITLES_AT = 4096;

// Compact filter for a run of eight titles. A missing UTF-16 pair
// rules out that run. Confirm every possible hit on the original row.
const WORDS = 16;
function slot(text: string, i: number) {
  const pair = (text.charCodeAt(i) << 16) | text.charCodeAt(i + 1);
  const mixed = Math.imul(pair ^ (pair >>> 16), 0x7feb352d);
  return (mixed ^ (mixed >>> 15)) & (WORDS * 32 - 1);
}

export const normalizePoint = (text: string) => text.normalize('NFKC').toLowerCase();

export function titleProbes(needle: string) {
  const probes: number[] = [];
  // A bounded subset is sufficient to reject impossible matches.
  for (let i = 0; i + 1 < needle.length && i < 16; i++) probes.push(slot(needle, i));
  return probes;
}

type Block = { text: string; filter: Uint32Array; offsets: Uint32Array; prefixes: Uint16Array } | string[];

function pack(rows: string[]): Block {
  // Avoid joining a block of arbitrarily long strings from an older API.
  if (rows.some(row => row.length > 65535)) return rows;
  const filter = new Uint32Array(WORDS * BLOCK / RUN);
  const offsets = new Uint32Array(BLOCK + 1);
  const prefixes = new Uint16Array(BLOCK);
  const suffixes: string[] = [];
  for (let i = 0; i < BLOCK; i++) {
    const title = rows[i], anchor = rows[i - i % RUN];
    const term = normalizePoint(title);
    const base = (i - i % RUN) / RUN * WORDS;
    for (let j = 0; j + 1 < term.length; j++) {
      const pair = slot(term, j);
      filter[base + (pair >>> 5)] |= 1 << (pair & 31);
    }
    let shared = 0;
    if (i % RUN) {
      const end = Math.min(anchor.length, title.length);
      while (shared < end && anchor.charCodeAt(shared) === title.charCodeAt(shared)) shared++;
    }
    prefixes[i] = shared;
    offsets[i + 1] = offsets[i] + title.length - shared;
    suffixes.push(title.slice(shared));
  }
  return { text: suffixes.join(''), offsets, prefixes, filter };
}

/** Completed blocks are immutable and can survive a live update. The
 * writable tail belongs to this particular, still unpublished group. */
export class PointTitles {
  private blocks: Block[] = [];
  private tail: string[] = [];

  constructor(initial: readonly string[] = []) {
    for (const title of initial) this.push(title);
  }

  get length() {
    return this.blocks.length * BLOCK + this.tail.length;
  }

  push(title: string) {
    this.tail.push(title);
    if (this.tail.length === BLOCK) {
      this.blocks.push(pack(this.tail));
      this.tail = [];
    }
  }

  at(index: number) {
    if (index < 0 || index >= this.length) return undefined;
    const local = index % BLOCK;
    const block = this.blocks[(index - local) / BLOCK];
    if (!block) return this.tail[local];
    if (Array.isArray(block)) return block[local];
    const { text, offsets, prefixes } = block;
    const shared = prefixes[local];
    const suffix = text.slice(offsets[local], offsets[local + 1]);
    if (!shared) return suffix;
    const start = offsets[local - local % RUN];
    return text.slice(start, start + shared) + suffix;
  }

  mayContain(index: number, probes: readonly number[]) {
    const local = index % BLOCK;
    const block = this.blocks[(index - local) / BLOCK];
    if (!block || Array.isArray(block)) return true;
    const base = (local - local % RUN) / RUN * WORDS;
    for (const pair of probes) {
      if (!(block.filter[base + (pair >>> 5)] & (1 << (pair & 31)))) return false;
    }
    return true;
  }

  prefix(count: number) {
    const fork = new PointTitles();
    fork.blocks = this.blocks.slice(0, Math.floor(count / BLOCK));
    for (let i = fork.length; i < count; i++) fork.push(this.at(i)!);
    return fork;
  }
}

export type TitleColumn = string[] | PointTitles;
export function titleAt(titles: TitleColumn, index: number) {
  return Array.isArray(titles) ? titles[index] : titles.at(index);
}
