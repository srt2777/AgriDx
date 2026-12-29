/**
 * 混合检索的向量召回路（知识库第 3 步）。
 *
 * 定位：只做召回候选，不决定答案。主路（目录 + 关键词 + 型号硬过滤）不变；
 * 向量路在同样的硬过滤之后运行，只能把关键词漏掉的候选补进结果集的尾部，
 * 不能挤掉关键词命中，不能改变证据等级，不能把“资料不足”变成“有资料”。
 *
 * 实现：本地稀疏 TF-IDF 向量 + 倒排表，零依赖、零网络、零模型下载。
 * 特征是中文二元/三元字串 + 英文/数字 token（与关键词路的中文 bigram 口径一致，
 * 但用 IDF 加权 + 长度归一化 + 余弦相似度打分，所以能召回关键词按字面重叠
 * 漏掉的同义表述；三元字串保留短语边界，“没反应”≠“SCR 反应”，减少单字串
 * 跨主题误撞）。不引入向量库 / ES / Redis / LangChain，不调用外部 embedding
 * 服务：诊断服务离线可用，且向量结果永远只是候选。
 *
 * 特征保留完整 32 位 FNV-1a 哈希。遇到哈希碰撞时两个字串共用权重。
 * 倒排表只补充参考候选，保留原有的关键词和适用性规则。
 *
 * 不变量（调用方 retriever.ts 负责，见该文件）：
 * - 向量候选只取通过型号 / 排放 / 配置 / 身份冲突 / 核验失败硬过滤的条目。
 * - 仅向量命中的条目 relevance.score 为 0（无关键词重叠），retrieval.recall
 *   为 'vector'，referenceOnly 为 true：路由器只把它当参考上下文，永远不
 *   能成为 direct_reference，也不能让检索结论变成 sufficient。
 * - 通识条目仍按 2026-10-22 规则标注，证据等级最高 partial。
 * - 关键词命中保持原有分数与排序；向量只给关键词命中加一个“亦支持”的备注，
 *   不改动其 relevance.score。
 */
export interface VectorIndexStats {
  documents: number;
  features: number;
  buildMs: number;
}

/** 余弦相似度达到该值才算向量候选；低于该值只算噪声，不补位。
 * 标定（去掉身份词与机型通用词之后，固定 14 问实测）：真正同义表述的补回
 * 项余弦 0.121（提升器），单字串误撞最高 0.114（爬坡没力气）、0.112
 * （打火没反应）；阈值 0.12 刚好把两者分开，余量很薄——见
 * tests/knowledge-hybrid-retrieval.test.ts 的对照表。0.15 是去掉通用词之
 * 前的旧标定（当时查询自带“拖拉机”三个字串，把余弦整体抬高），不再适用。
 * 残余误召风险由补位上限（归档 2、通识 1）与 referenceOnly 兜底。 */
export const VECTOR_RECALL_THRESHOLD = 0.12;
/** 每次检索最多补的仅向量命中条数：归档 2 条、通识 1 条（与现有预留位口径一致）。 */
export const VECTOR_ONLY_ARCHIVE_LIMIT = 2;
export const VECTOR_ONLY_LEARNING_LIMIT = 1;

export interface VectorCandidate {
  /** 在传入的文本数组中的下标。 */
  index: number;
  /** 与查询向量的余弦相似度（0–1）。 */
  cosine: number;
}

export interface VectorIndex {
  /** 特征哈希 -> 倒排表（文档下标升序，权重已 L2 归一化；at 为构建游标，建成后等于长度）。 */
  postings: Map<number, { docs: Int32Array; weights: Float32Array; at: number }>;
  /** 保留所有特征的文档频率。只为 df ≥ 2 的特征建立倒排表。 */
  documentFrequency: Map<number, number>;
  documents: number;
  stats: VectorIndexStats;
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a(code: number, hash: number): number {
  return Math.imul(hash ^ code, FNV_PRIME) >>> 0;
}

/**
 * 单遍扫描文本，直接按字符码算特征哈希，不产生子串。
 * 中文连续段内产二元/三元字串哈希；英文/数字连续段（≥2 字符）产整词哈希。
 * 返回 特征哈希 -> 出现次数。
 */
export function vectorFeatureHashes(text: string): Map<number, number> {
  const counts = new Map<number, number>();
  visitFeatures(text, hash => counts.set(hash, (counts.get(hash) ?? 0) + 1));
  return counts;
}

// Both query and corpus indexing must use the same token boundaries and hash order.
function visitFeatures(text: string, bump: (feature: number) => void): void {
  const lower = text.toLowerCase();
  let cjkRun = 0;
  let latinStart = -1;
  let latinHash = FNV_OFFSET;
  for (let i = 0; i <= lower.length; i++) {
    const code = i < lower.length ? lower.charCodeAt(i) : 0;
    const isCjk = code >= 0x4e00 && code <= 0x9fa5;
    const isLatin = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isCjk) {
      if (cjkRun >= 1) bump(fnv1a(code, fnv1a(lower.charCodeAt(i - 1), FNV_OFFSET)));
      if (cjkRun >= 2) {
        bump(fnv1a(code, fnv1a(lower.charCodeAt(i - 1), fnv1a(lower.charCodeAt(i - 2), FNV_OFFSET))));
      }
      cjkRun++;
    } else {
      cjkRun = 0;
    }
    if (isLatin) {
      if (latinStart < 0) {
        latinStart = i;
        latinHash = FNV_OFFSET;
      }
      latinHash = fnv1a(code, latinHash);
    } else {
      if (latinStart >= 0 && i - latinStart >= 2) bump(latinHash);
      latinStart = -1;
    }
  }
}

export interface VectorStatistics {
  hashes: number[];
  frequencies: number[];
  norms: number[];
}
export interface VectorScan {
  documents: number;
  documentFrequency: Pick<ReadonlyMap<number, number>, 'get'>;
  norms: readonly number[];
  textAt: (position: number) => string;
}

/** Keep one term dictionary and the L2 length of each document for the static
 * preview. It never needs a second, corpus-sized copy of all the postings. */
export function compileVectorStatistics(texts: readonly string[]): VectorStatistics {
  return buildVectors(texts, true);
}
type VectorDocuments = readonly string[] | { length: number; textAt: (position: number) => string };
export function buildVectorIndex(texts: VectorDocuments): VectorIndex {
  return buildVectors(texts, false);
}
/**
 * Assign a dense ordinal to each unsigned hash in first-occurrence order.
 * Reuse the per-feature counts between documents and touch only populated
 * slots. The second pass uses integer offsets instead of repeating map
 * lookups and logarithms for every posting.
 */
// A large archive has many more features than a single query needs.
// Keep just the span per feature. Materialize two small views only when
// the corresponding posting is read, without changing its Float32 data.
class VectorPosting {
  readonly at: number;
  readonly #first: number;
  readonly #docsBuffer: Int32Array;
  readonly #weightBuffer: Float32Array;
  constructor(docs: Int32Array, weights: Float32Array, start: number, count: number) {
    this.#docsBuffer = docs;
    this.#weightBuffer = weights;
    this.#first = start;
    this.at = count;
  }
  get docs() { return this.#docsBuffer.subarray(this.#first, this.#first + this.at); }
  get weights() { return this.#weightBuffer.subarray(this.#first, this.#first + this.at); }
}

function buildVectors(texts: readonly string[], lengthsOnly: true): VectorStatistics;
function buildVectors(texts: VectorDocuments, lengthsOnly: false): VectorIndex;
function buildVectors(texts: VectorDocuments, lengthsOnly: boolean): VectorIndex | VectorStatistics {
  const started = Date.now();
  const total = Math.max(1, texts.length);
  // A zero slot is empty. Store ordinal + 1 so hash 0 is also a valid key.
  // Resolve slot collisions using the full hash, with load factor at most 1/2.
  let slots = new Uint32Array(2048);
  let hashes = new Uint32Array(1024);
  let used = 0;
  let frequency = new Uint32Array(1024);
  let occurrences = new Uint16Array(1024);
  const touched: number[] = [];
  // Store consecutive documents in bounded slabs. A separate pair of
  // typed arrays per document would keep hundreds of thousands of buffer
  // objects alive until all document frequencies are available.
  const slabs: { ids: Uint32Array; counts: Uint16Array; start: number }[] = [];
  const lengths = new Uint32Array(texts.length);
  let slab = -1;
  let at = 0;
  let document = 0;
  let longest = 0;
  function locate(hash: number): number {
    const mask = slots.length - 1;
    let slot = hash & mask;
    while (slots[slot] && hashes[slots[slot] - 1] !== hash) slot = (slot + 1) & mask;
    return slot;
  }
  function grow(): void {
    const nextHashes = new Uint32Array(used * 2);
    nextHashes.set(hashes);
    hashes = nextHashes;
    const nextFrequency = new Uint32Array(used * 2);
    nextFrequency.set(frequency);
    frequency = nextFrequency;
    const nextCounts = new Uint16Array(used * 2);
    nextCounts.set(occurrences);
    occurrences = nextCounts;
    slots = new Uint32Array(used * 4);
    for (let i = 0; i < used; i++) slots[locate(hashes[i])] = i + 1;
  }
  const record = (hash: number): void => {
    let slot = locate(hash);
    let id = slots[slot] - 1;
    if (id < 0) {
      if (used === hashes.length) {
        grow();
        slot = locate(hash);
      }
      id = used++;
      hashes[id] = hash;
      slots[slot] = id + 1;
    }
    if (occurrences[id] === 0) {
      touched.push(id);
      frequency[id]++;
    }
    // Retain the previous term frequency cap even for unusually long cards.
    if (occurrences[id] < 65535) occurrences[id]++;
  };
  // Consume each row once, including empty slots for lookup-only rows.
  // A cold server can discard transient text before materializing postings.
  const textAt = 'textAt' in texts ? (i: number) => texts.textAt(i) : (i: number) => texts[i];
  while (document < texts.length) {
    visitFeatures(textAt(document), record);
    const length = touched.length;
    if (slab < 0 || at + length > slabs[slab].ids.length) {
      const capacity = Math.max(length, Math.min(262144, 128 * total));
      slabs.push({ ids: new Uint32Array(capacity), counts: new Uint16Array(capacity), start: document });
      slab++;
      at = 0;
    }
    const { ids, counts } = slabs[slab];
    lengths[document++] = length;
    for (let i = 0; i < length; i++) {
      const id = touched[i];
      ids[at] = id;
      counts[at++] = occurrences[id];
      occurrences[id] = 0;
    }
    longest = Math.max(longest, length);
    touched.length = 0;
  }

  const idf = new Float64Array(used);
  const cursor = new Uint32Array(used);
  const documentFrequency = new Map<number, number>();
  const keys: number[] = [];
  let size = 0;
  for (let id = 0; id < used; id++) {
    const hash = hashes[id];
    const df = frequency[id];
    if (!lengthsOnly) documentFrequency.set(hash, df);
    else if (df >= 2) keys.push(hash);
    if (df < 2) continue;
    idf[id] = Math.log((total + 1) / (df + 1)) + 1;
    cursor[id] = size;
    size += df;
  }
  // Consecutive, disjoint ranges preserve ascending document order per term.
  const norms: number[] = [];
  const docIds = new Int32Array(lengthsOnly ? 0 : size);
  const weights = new Float32Array(lengthsOnly ? 0 : size);
  const scratch = new Float64Array(longest);
  // The capped frequency is an integer. Keep the same log, summation
  // order and final Float32 rounding as the per-document implementation.
  const tf = new Float64Array(256);
  for (let i = 1; i < tf.length; i++) tf[i] = 1 + Math.log(i);
  for (let part = 0; part < slabs.length; part++) {
    const { ids, counts, start } = slabs[part];
    const end = slabs[part + 1]?.start ?? texts.length;
    let offset = 0;
    for (let doc = start; doc < end; doc++) {
      const length = lengths[doc];
      let norm = 0;
      for (let i = 0; i < length; i++) {
        const count = counts[offset + i];
        const weight = (count < tf.length ? tf[count] : 1 + Math.log(count)) * idf[ids[offset + i]];
        scratch[i] = weight;
        norm += weight * weight;
      }
      norm = Math.sqrt(norm) || 1;
      if (lengthsOnly) {
        norms.push(norm);
      } else {
        for (let i = 0; i < length; i++) {
          if (scratch[i] === 0) continue;
          const at = cursor[ids[offset + i]]++;
          docIds[at] = doc;
          weights[at] = scratch[i] / norm;
        }
      }
      offset += length;
    }
  }
  if (lengthsOnly) {
    keys.sort((a, b) => a - b);
    return { norms, hashes: keys, frequencies: keys.map(hash => frequency[slots[locate(hash)] - 1]) };
  }
  const postings: VectorIndex['postings'] = new Map();
  for (let id = 0; id < used; id++) {
    const hash = hashes[id];
    const df = frequency[id];
    if (df < 2) continue;
    const end = cursor[id];
    postings.set(hash, new VectorPosting(docIds, weights, end - df, df));
  }
  return { postings, documentFrequency, documents: texts.length,
    stats: { documents: texts.length, features: postings.size, buildMs: Date.now() - started } };
}

/**
 * 在 eligible 下标集合内按余弦相似度取前 topN。
 * eligible 必须已经过 retriever 的硬过滤；这里只做打分排序，不再做适用性判断。
 * queryText 应先去掉品牌/型号等身份词与机型通用词（调用方用 queryWithoutIdentity
 * 再去掉 GENERIC_QUERY_WORDS），避免身份词主导相似度。
 */
export function rankVectorCandidates(index: VectorIndex | VectorScan, queryText: string,
  eligible: readonly number[], topN: number, threshold = VECTOR_RECALL_THRESHOLD): VectorCandidate[] {
  const queryCounts = vectorFeatureHashes(queryText);
  const queryItems: { feature: number; weight: number }[] = [];
  for (const [feature, count] of queryCounts) {
    const df = index.documentFrequency.get(feature);
    if (df === undefined || df <= 1) continue;
    // 几乎每篇都出现的词（如“检查”“拖拉机”）IDF 趋近 1，基本不贡献区分度。
    queryItems.push({ feature, weight: (1 + Math.log(count)) * (Math.log((index.documents + 1) / (df + 1)) + 1) });
  }
  if (!queryItems.length) return [];
  let queryNorm = 0;
  for (const item of queryItems) queryNorm += item.weight * item.weight;
  queryNorm = Math.sqrt(queryNorm) || 1;
  for (const item of queryItems) item.weight /= queryNorm;
  const limit = Number.isFinite(topN) ? Math.max(0, Math.floor(topN)) : 0;
  if (!limit) return [];
  // Retain the head of the ranking in bounded batches. Even when many
  // paragraphs tie, document position is the same final tiebreaker.
  const ranked: VectorCandidate[] = [];
  const first = (a: VectorCandidate, b: VectorCandidate) => b.cosine - a.cosine || a.index - b.index;
  const capacity = Math.max(128, 2 * limit);
  let last: VectorCandidate | undefined;
  function offer(doc: number, cosine: number) {
    if (!(cosine >= threshold)) return;
    if (last && (cosine < last.cosine || cosine === last.cosine && doc > last.index)) return;
    ranked.push({ index: doc, cosine });
    if (ranked.length === capacity) {
      ranked.sort(first);
      ranked.length = limit;
      last = ranked[limit - 1];
    }
  }
  if ('textAt' in index) {
    // Scan only eligible records. Preserve the build-time DF and document
    // normalization, Float32 posting precision and query accumulation order.
    const slots = new Map(queryItems.map((item, i) => [item.feature, i]));
    const counts = new Uint16Array(queryItems.length);
    const factors = queryItems.map(({ feature }) => Math.log((index.documents + 1) / (index.documentFrequency.get(feature)! + 1)) + 1);
    const count = (hash: number) => {
      const slot = slots.get(hash);
      if (slot !== undefined && counts[slot] < 65535) counts[slot]++;
    };
    for (const doc of eligible) {
      if (!Number.isInteger(doc) || doc < 0 || doc >= index.documents) continue;
      counts.fill(0);
      visitFeatures(index.textAt(doc), count);
      let score = 0;
      for (let i = 0; i < counts.length; i++) {
        if (!counts[i]) continue;
        const weight = (1 + Math.log(counts[i])) * factors[i];
        score = Math.fround(score + queryItems[i].weight * Math.fround(weight / index.norms[doc]));
      }
      offer(doc, score);
    }
  } else if (eligible.length <= 256 && index.documents > 16384) {
    // A known model and edition can leave just a few rows in a very
    // large archive. Probe ordered postings in place, with no corpus-
    // sized marks or scores. Duplicate eligible slots retain their order.
    const postings = queryItems.flatMap(item => {
      const row = index.postings.get(item.feature);
      return row ? [{ docs: row.docs, weights: row.weights, weight: item.weight }] : [];
    });
    for (const doc of eligible) {
      if (!Number.isInteger(doc) || doc < 0 || doc >= index.documents) continue;
      let score = 0;
      for (const { docs, weights, weight } of postings) {
        let start = 0, end = docs.length;
        while (start < end) {
          const mid = start + ((end - start) >>> 1);
          if (docs[mid] < doc) start = mid + 1;
          else end = mid;
        }
        if (docs[start] === doc) score = Math.fround(score + weight * weights[start]);
      }
      offer(doc, score);
    }
  } else {
    const scores = new Float32Array(index.documents);
    const eligibleMarks = new Uint8Array(index.documents);
    for (const doc of eligible) {
      if (doc >= 0 && doc < index.documents) eligibleMarks[doc] = 1;
    }
    for (const item of queryItems) {
      const posting = index.postings.get(item.feature);
      if (!posting) continue;
      const { docs, weights } = posting;
      for (let j = 0; j < docs.length; j++) {
        const doc = docs[j];
        if (eligibleMarks[doc]) scores[doc] += item.weight * weights[j];
      }
    }
    for (const doc of eligible) {
      if (doc >= 0 && doc < index.documents) offer(doc, scores[doc]);
    }
  }
  ranked.sort(first);
  return ranked.slice(0, limit);
}
