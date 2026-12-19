import { resolve } from './path.mjs';

// Direct Node imports use the checkout through node:fs. The preview build
// substitutes this entry point with the compressed browser filesystem.
export const prepareKnowledgeSnapshot = () => Promise.resolve();

export async function loadCompressedSnapshot(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(40_000) });
  if (!response.ok || !response.body) throw new Error('Cannot load the knowledge snapshot');
  const decoded = new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
  return decoded.json();
}

export function createReadOnlyFileSystem(snapshot) {
  const files = new Map(Object.entries(snapshot));
  const directories = new Map();
  for (const file of files.keys()) {
    const segments = file.split('/').filter(Boolean);
    for (let index = 0; index < segments.length; index++) {
      const directory = `/${segments.slice(0, index).join('/')}`;
      if (!directories.has(directory)) directories.set(directory, new Map());
      directories.get(directory).set(segments[index], index < segments.length - 1);
    }
  }
  const missing = (file) => Object.assign(new Error(`Knowledge snapshot has no file: ${file}`), { code: 'ENOENT' });
  return {
    releaseSources() {
      for (const file of files.keys()) {
        if (/\.(?:md|jsonl)$|\/hierarchy\.json$/u.test(file)) files.delete(file);
      }
    },
    readFileSync(file) {
      const value = files.get(resolve(file));
      if (value === undefined) throw missing(file);
      return value;
    },
    realpathSync(file) {
      const normalized = resolve(file);
      if (!files.has(normalized) && !directories.has(normalized)) throw missing(file);
      return normalized;
    },
    readdirSync(directory, options) {
      const entries = directories.get(resolve(directory));
      if (!entries) throw missing(directory);
      return [...entries].map(([name, directory]) => options?.withFileTypes
        ? { name, isDirectory: () => directory, isFile: () => !directory }
        : name);
    },
  };
}
