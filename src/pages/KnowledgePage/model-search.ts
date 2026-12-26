import type { CatalogModel } from '@shared/knowledge-catalog';

function normalize(text: string) {
  return text.normalize('NFKC').toUpperCase().replace(/\s+/g, '');
}

/** Filtering suggestions never assigns a machine to the agent. Keep punctuation,
 * series and model IDs intact and let the user choose the complete designation. */
export function matchingModels<T extends Pick<CatalogModel, 'id' | 'name'>>(models: T[], value: string): T[] {
  const query = normalize(value);
  if (!query) return models;
  const exact: T[] = [], partial: T[] = [];
  for (const model of models) {
    const name = normalize(model.name);
    if (name === query) exact.push(model);
    else if (name.includes(query)) partial.push(model);
  }
  return exact.concat(partial);
}
