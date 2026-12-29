/**
 * A catalog snapshot owns all raw rows, so weak keys alone cannot bound
 * search memory. Rotate two small batches on either limit. No key is
 * derived from the user's text, and a miss always reads the original row.
 */
export class CatalogWindow<K, V extends { readonly length: number }> {
  private previous = new Map<K, V>();
  private current = new Map<K, V>();
  private units = 0;

  constructor(private readonly keys: number, private readonly capacity: number) {}

  get(key: K) {
    return this.current.get(key) ?? this.previous.get(key);
  }

  remember(key: K, value: V) {
    if (value.length > this.capacity) return value;
    if (this.current.size >= this.keys || this.units + value.length > this.capacity) {
      this.previous = this.current;
      this.current = new Map();
      this.units = 0;
    }
    this.current.set(key, value);
    this.units += value.length;
    return value;
  }
}
