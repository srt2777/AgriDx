// Exact Jaccard intersections for the offline Python pre-review. No files,
// models or external packages. The parent alone assigns tiers and IDs.
// Each Unicode scalar receives a distinct positive ID. Three 17-bit
// IDs occupy at most 51 bits, below Number's exact limit.
// Zero padding distinguishes words shorter than three characters.
import { readSync, writeSync } from 'node:fs';

const radix = 1 << 17;
const digits = new Uint32Array(0x110000);
let serial = 0;
// For a text corpus with an unusually large alphabet, reserve
// negative IDs for the exact triples that do not fit in 51 bits.
const overflow = new Map();
function extended(a, b, c) {
  const key = a + ',' + b + ',' + c;
  const known = overflow.get(key);
  if (known !== undefined) return known;
  const id = -overflow.size - 1;
  overflow.set(key, id);
  return id;
}
function trigrams(text) {
  const out = new Float64Array(Math.max(1, text.length - 2));
  let a = 0, b = 0, length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i);
    if (code > 0xffff) i++;
    let c = digits[code];
    if (!c) {
      c = ++serial;
      digits[code] = c;
    }
    if (a) out[length++] = (a | b | c) < radix ? (a * radix + b) * radix + c : extended(a, b, c);
    a = b;
    b = c;
  }
  if (!length) {
    out[0] = (a | b) < radix ? a * radix + b : extended(0, a, b);
    return out.subarray(0, 1);
  }
  out.subarray(0, length).sort();
  let count = 1;
  for (let i = 1; i < length; i++) {
    if (out[i] !== out[count - 1]) out[count++] = out[i];
  }
  return out.subarray(0, count);
}

function intersection(left, right) {
  let i = 0, j = 0, count = 0;
  while (i < left.length && j < right.length) {
    const delta = left[i] - right[j];
    if (delta < 0) i++;
    else if (delta > 0) j++;
    else {
      i++;
      j++;
      count++;
    }
  }
  return count;
}

// Each frame has a little-endian byte length. Transfers are blocking
// and bounded to a single block. Short reads are normal on a pipe.
function read(size) {
  const buf = Buffer.allocUnsafeSlow(size);
  for (let at = 0; at < size;) {
    const n = readSync(0, buf, at, size - at);
    if (!n) throw new Error('Incomplete pre-review input');
    at += n;
  }
  return buf;
}

function frame() {
  return read(read(4).readUInt32LE());
}

function write(data) {
  for (let at = 0; at < data.byteLength;) {
    const n = writeSync(1, data, at, data.byteLength - at);
    if (!n) throw new Error('Failed to write pre-review output');
    at += n;
  }
}

const total = read(4).readUInt32LE();
const records = [];
while (records.length < total) {
  const texts = JSON.parse(frame().toString('utf8'));
  if (!Array.isArray(texts) || !texts.length || texts.length + records.length > total) {
    throw new Error('Invalid normalized row block');
  }
  for (const text of texts) records.push(trigrams(text));
}
for (let first = 0; first < total; first += 1024) {
  // The input is already ordered and unique. Cross-block neighbours
  // always use global positions. Echo both keys with both cardinalities.
  const source = frame();
  if (source.length % 8) throw new Error('Incomplete pair');
  const pairs = new Uint32Array(source.buffer, source.byteOffset, source.length / 4);
  const result = new Uint32Array(pairs.length * 2);
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i], b = pairs[i + 1];
    if (a < first || a >= first + 1024 || b <= a || b >= total) throw new Error('Invalid pair');
    const left = records[a], right = records[b];
    const common = intersection(left, right);
    result[i * 2] = a;
    result[i * 2 + 1] = b;
    result[i * 2 + 2] = common;
    result[i * 2 + 3] = left.length + right.length - common;
  }
  write(new Uint8Array(result.buffer));
}
