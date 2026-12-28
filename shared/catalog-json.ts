import type { CatalogSelection, KnowledgeCatalog } from './knowledge-catalog';

/** Encode large selections incrementally. A single multi-edition model can
 * have 45,000+ rows. Do not flatten that into another 230 MB string merely
 * to send one field or to compute the HTTP representation for HEAD. */
function* selectionJson(selection: CatalogSelection): Generator<string> {
  let prefix = '{';
  for (const [key, value] of Object.entries(selection)) {
    if (value === undefined) continue;
    yield prefix + JSON.stringify(key) + ':';
    prefix = ',';
    if (key !== 'entries') {
      yield JSON.stringify(value);
      continue;
    }
    yield '[';
    const { entries } = selection;
    // Each range is an independent JSON array. Emit the row delimiters
    // ourselves so escape sequences and surrogate pairs cannot be split.
    for (let start = 0; start < entries.length; start += 128) {
      const block = JSON.stringify(entries.slice(start, start + 128));
      yield (start ? ',' : '') + block.slice(1, -1);
    }
    yield ']';
  }
  yield '}';
}

/** JSON field order stays identical to JSON.stringify. The immutable brand
 * tree can be encoded once for all selections of the same snapshot. */
export function* catalogJsonParts<T>(catalog: KnowledgeCatalog, encodedBrands: T): Generator<string | T> {
  let text = '{', comma = '';
  for (const [key, value] of Object.entries(catalog)) {
    if (value === undefined) continue;
    text += comma + JSON.stringify(key) + ':';
    if (key === 'brands') {
      yield text;
      yield encodedBrands;
      text = '';
    } else if (key === 'selected' && catalog.selected && catalog.selected.entries.length > 128) {
      yield text;
      yield* selectionJson(catalog.selected);
      text = '';
    } else {
      text += JSON.stringify(value);
    }
    comma = ',';
  }
  yield text + '}';
}
