import type { KnowledgeCatalog } from './knowledge-catalog';

/** JSON field order stays identical to JSON.stringify. The immutable brand tree
 * can be encoded once for all selections of the same knowledge snapshot. */
export function catalogJsonParts<T>(catalog: KnowledgeCatalog, encodedBrands: T): (string | T)[] {
  const parts: (string | T)[] = [];
  let text = '{', comma = '';
  for (const [key, value] of Object.entries(catalog)) {
    if (value === undefined) continue;
    text += comma + JSON.stringify(key) + ':';
    if (key === 'brands') {
      parts.push(text, encodedBrands);
      text = '';
    } else {
      text += JSON.stringify(value);
    }
    comma = ',';
  }
  parts.push(text + '}');
  return parts;
}
