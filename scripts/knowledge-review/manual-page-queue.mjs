import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { KB_ROOT } from '../kb-version.mjs';
import { isMain, main, rootDir } from '../lib/process.mjs';

const integer = (n, min = 0) => Number.isSafeInteger(n) && n >= min;
const queues = ['text', 'partial', 'ocr'];
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Pack short runs together without reintroducing an excluded page or
// mixing manuals. Every range is inclusive and uses PDF physical pages.
function* pack(ranges, size) {
  let pages = 0, batch = [];
  for (const [start, last] of ranges) {
    for (let first = start; first <= last;) {
      const end = first + Math.min(last - first + 1, size - pages) - 1;
      batch.push([first, end]);
      pages += end - first + 1;
      first = end + 1;
      if (pages === size) {
        yield { pages, ranges: batch };
        pages = 0;
        batch = [];
      }
    }
  }
  if (pages) yield { pages, ranges: batch };
}

/**
 * Plan physical page ranges, never facts. A cursor is valid only
 * for identical input and slicing rules. A failed call may be replayed
 * from its input cursor without mutating the ledger or the archive.
 */
export function planManualPages(ledger, { brands = [], queue = 'text', size = 32, limit = 16, cursor } = {}) {
  if (ledger?.schema !== 1 || !Array.isArray(ledger.manuals) || !ledger.asOf) {
    throw Error('手册逐页台账格式错误');
  }
  if (!queues.includes(queue) || !integer(size, 1) || !integer(limit, 1) ||
      !Array.isArray(brands) || brands.some(brand => typeof brand !== 'string' || !brand.trim())) {
    throw Error('队列、品牌或批次大小无效');
  }
  const selected = new Set(brands);
  const fingerprint = digest([1, ledger, [...selected].sort(), queue, size]);
  const skip = cursor === undefined ? 0 : Number(String(cursor).split('.')[1]);
  if (!integer(skip) || cursor !== undefined && cursor !== fingerprint + '.' + skip) {
    throw Error('断点不属于本次台账或筛选范围，请从首批重新规划');
  }

  const seen = new Set(), foundBrands = new Set(), manuals = [];
  const totals = { files: 0, physicalPages: 0, citedPages: 0, fullySplitPages: 0,
    text: 0, partial: 0, ocr: 0, review: 0, excluded: 0 };
  for (const [sha256, brand, models, manualNumber, edition, runs] of ledger.manuals) {
    if (!/^[a-f0-9]{64}$/.test(sha256) || seen.has(sha256) || !Array.isArray(runs) || !runs.length) {
      throw Error('台账原件编号或页段异常');
    }
    seen.add(sha256);
    if (selected.size && !selected.has(brand)) continue;
    foundBrands.add(brand);
    const pages = runs.at(-1)[0];
    if (!integer(pages, 1)) throw Error('原件总页数无效');
    const ignored = new Set(ledger.footerOnlyPages?.[sha256] ?? []);
    for (const [page, original] of ledger.duplicatePages?.[sha256] ?? []) {
      if (!integer(original, 1) || original > pages || original === page) throw Error('重复页原页无效');
      ignored.add(page);
    }
    for (const [page] of ledger.sharedContentPages?.[sha256] ?? []) ignored.add(page);
    for (const page of ignored) if (!integer(page, 1) || page > pages) throw Error('排除页超出原件范围');
    totals.files++;
    let last = 0, eligible = 0;
    const ranges = [];
    for (const [end, state, formal, draft, complete] of runs) {
      if (!integer(end, last + 1) || !integer(state) || state > 4 || !integer(formal) || !integer(draft) ||
          complete !== undefined && (complete !== true || state > 1 || !formal && !draft)) {
        throw Error('原件页码、状态或引用数无效 ' + sha256);
      }
      const length = end - last;
      totals.physicalPages += length;
      if (formal) totals.citedPages += length;
      if (complete) totals.fullySplitPages += length;
      for (let page = last + 1; page <= end; page++) {
        if (complete || state === 4 || ignored.has(page)) { totals.excluded++; continue; }
        if (draft || state >= 2) { totals.review++; continue; }
        const group = state === 1 ? 'ocr' : formal ? 'partial' : 'text';
        totals[group]++;
        if (group !== queue) continue;
        eligible++;
        const tail = ranges.at(-1);
        if (tail && tail[1] + 1 === page) tail[1] = page;
        else ranges.push([page, page]);
      }
      last = end;
    }
    if (eligible) manuals.push({ sha256, brand, models, manualNumber, edition, eligible, ranges });
  }
  for (const brand of selected) {
    if (!foundBrands.has(brand)) throw Error('台账未匹配指定品牌 ' + brand);
  }
  // Start with the manuals that have the most eligible pages. SHA order
  // breaks ties without depending on the machine's locale.
  manuals.sort((a, b) => b.eligible - a.eligible || (a.sha256 < b.sha256 ? -1 : 1));
  const batches = [];
  const totalBatches = manuals.reduce((n, item) => n + Math.ceil(item.eligible / size), 0);
  if (skip > totalBatches) throw Error('断点超出队列');
  let offset = 0, takePages = 0;
  for (const { eligible, ranges, ...manual } of manuals) {
    if (batches.length >= limit) break;
    const count = Math.ceil(eligible / size);
    if (offset + count <= skip) { offset += count; continue; }
    for (const batch of pack(ranges, size)) {
      if (offset++ < skip) continue;
      batches.push({ ...manual, ...batch });
      takePages += batch.pages;
      if (batches.length >= limit) break;
    }
  }
  const next = skip + batches.length;
  return { asOf: ledger.asOf, fingerprint, queue, totals, totalBatches, takePages,
    nextCursor: next < totalBatches ? fingerprint + '.' + next : null, batches };
}

if (isMain(import.meta.url)) main(() => {
  const { values } = parseArgs({ options: {
    brand: { type: 'string', multiple: true }, queue: { type: 'string' },
    size: { type: 'string' }, limit: { type: 'string' }, cursor: { type: 'string' },
  } });
  const file = path.join(rootDir, KB_ROOT, '采集记录/拖拉机手册逐页进度.json');
  const result = planManualPages(JSON.parse(readFileSync(file, 'utf8')), {
    brands: values.brand, queue: values.queue, cursor: values.cursor,
    size: Number(values.size ?? 32), limit: Number(values.limit ?? 16),
  });
  console.log(JSON.stringify(result, null, 2));
}, 'manual-page-queue');
