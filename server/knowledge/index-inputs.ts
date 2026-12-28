import type { KnowledgeChunk } from './types';

type Models = Pick<KnowledgeChunk, 'model' | 'models'>;

// Within one generation declaredModels ignores the display name when the
// exact array is nonempty. Never reuse a result for mutable input.
export function snapshotModelKeys(normalize: (chunk: Models) => string[]) {
  const byList = new WeakMap<readonly string[], readonly string[]>();
  const single = new Map<string, readonly string[]>();
  return (chunk: Models): readonly string[] => {
    const list = chunk.models;
    if (list?.length && !Object.isFrozen(list)) return [...new Set(normalize(chunk))];
    const name = chunk.model || '';
    const cached = list?.length ? byList.get(list) : single.get(name);
    if (cached) return cached;
    const keys = [...new Set(normalize(chunk))];
    if (list?.length) byList.set(list, keys);
    else single.set(name, keys);
    return keys;
  };
}

// Select the same lines as split/filter/join, including empty lines.
// Common cards put source and applicability together at the end, so the
// retained text is often a single contiguous slice.
export function indexedBody(text: string): string {
  const ignored = /^(?:- )?(?:证据|故障证据|来源|来源编号|资料来源|原始|定位|适用|状态|验证状态)[^：:]*[：:]/;
  let first = -1, last = -1;
  let rest = '';
  let start = 0;
  for (;;) {
    const lf = text.indexOf('\n', start);
    const end = lf < 0 ? text.length : lf;
    if (!ignored.test(text.slice(start, end))) {
      if (first < 0) first = start;
      else if (last + 1 !== start) {
        rest += text.slice(first, last) + '\n';
        first = start;
      }
      last = end;
    }
    if (lf < 0) break;
    start = end + 1;
  }
  if (first < 0) return '';
  const selected = rest + text.slice(first, last);
  return selected.replace(/\b(?:SRC|KB|KB2000|TF1000|NH|ZL|LV|DF|HH)-[A-Z0-9-]+\b/g, '');
}
