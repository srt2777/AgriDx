// Match exactly the heading tokens used by the symptom gate. Headings
// in IndexedChunk are already lowercase. Substrings are enough for adjacent
// Chinese characters. Latin tokens and m/s, r/s need both boundaries.
function alphanumeric(n: number) {
  return (n >= 48 && n <= 57) || (n >= 97 && n <= 122);
}

export function headingOverlap(tokens: Iterable<string>, generic: ReadonlySet<string>) {
  const han: string[] = [];
  const terms: string[] = [];
  for (const word of tokens) {
    if (generic.has(word)) continue;
    if (/^[\u4e00-\u9fa5]{2}$/.test(word)) han.push(word);
    else if (/^(?:[a-z0-9]{2,}|[mr]\/s)$/.test(word)) terms.push(word);
  }
  return (heading: string) => {
    for (const word of han) if (heading.includes(word)) return true;
    for (const word of terms) {
      for (let i = heading.indexOf(word); i >= 0; i = heading.indexOf(word, i + 1)) {
        if (!alphanumeric(heading.charCodeAt(i - 1)) && !alphanumeric(heading.charCodeAt(i + word.length))) return true;
      }
    }
    return false;
  };
}
