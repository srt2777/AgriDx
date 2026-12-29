import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { rootDir } from './process.mjs';
import { readSemanticReport } from './semantic-report.mjs';
import { archiveEntryFiles, readArchiveHierarchy } from '../../server/knowledge/archive-index.mjs';

/** Collect indexed Markdown and its indexes; exclude secrets and original manuals. */
export function createKnowledgeSnapshot(root = rootDir) {
  const index = '知识库/整理后的知识库/农用拖拉机知识库';
  const snapshot = {};
  const resolveFile = process.platform === 'win32' ? realpathSync.native ?? realpathSync : realpathSync;
  const directory = resolveFile(root);
  const read = (relative) => {
    const file = resolveFile(path.resolve(root, relative));
    const boundary = path.relative(directory, file);
    if (boundary.startsWith(`..${path.sep}`) || boundary === '..' || path.isAbsolute(boundary)) {
      throw new Error(`Knowledge snapshot escapes the checkout: ${relative}`);
    }
    // Decode once from the raw bytes, avoiding the slow large-string
    // reader on multi-megabyte CJK documents. Retains replacement and BOM.
    return readFileSync(file).toString('utf8');
  };
  const add = (relative) => {
    snapshot[`/${relative.replace(/\\/g, '/')}`] = read(relative);
  };
  const entryFiles = archiveEntryFiles(path.join(root, index)).map(name => `${index}/${name}`);
  for (const file of [...entryFiles, `${index}/entry-roles.jsonl`, `${index}/sources.json`, `${index}/通用框架.json`]) add(file);
  snapshot[`/${index}/hierarchy.json`] = readArchiveHierarchy(path.join(root, index), name => read(`${index}/${name}`));
  // Public metadata travels with the same immutable browser snapshot as the catalog.
  for (const file of ['kb-version.json', '采集记录/拖拉机手册清点.json']) {
    if (existsSync(path.join(root, index, file))) add(`${index}/${file}`);
  }
  const documents = new Set();
  for (const file of entryFiles) {
    for (const line of snapshot[`/${file}`].split('\n')) {
      if (line.trim()) documents.add(JSON.parse(line).knowledge_path);
    }
  }
  for (const file of documents) {
    if (!file.startsWith('知识库/整理后的知识库/') || !file.endsWith('.md')) throw new Error(`Unexpected knowledge document: ${file}`);
    add(file);
  }
  add('docs/tractor-knowledge/small-tractor/sources.json');
  for (const indexFile of ['docs/tractor-knowledge/index.jsonl', 'docs/tractor-knowledge/expansion-5000/index.jsonl', 'docs/tractor-knowledge/expansion-875/index.jsonl', 'docs/tractor-knowledge/small-tractor/index.jsonl']) {
    add(indexFile);
    const learning = snapshot[`/${indexFile}`].split(/\r?\n/).filter(line => line.trim()).map(JSON.parse);
    for (const file of new Set(learning.map(entry => entry.knowledge_path))) {
      if (!/^docs\/tractor-knowledge\/(?:(?:expansion-(?:5000|875)|small-tractor)\/)?\d{2}\.md$/.test(file)) throw new Error(`Unexpected learning document: ${file}`);
      add(file);
    }
  }
  const walk = (directory) => {
    for (const item of readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const relative = `${directory}/${item.name}`;
      if (item.isDirectory() && item.name !== '00_说明') walk(relative);
      else if (item.isFile() && item.name.endsWith('.md')) add(relative);
    }
  };
  walk('server/knowledge');
  return snapshot;
}

// Group intact files so a large archive can be published as several Git assets.
// Every part can be decompressed independently by the browser.
export function partitionKnowledgeSnapshot(snapshot, byteBudget = 40 * 1024 * 1024) {
  const parts = [];
  let part = {};
  let bytes = 0;
  for (const [name, contents] of Object.entries(snapshot)) {
    const size = Buffer.byteLength(name) + Buffer.byteLength(contents);
    if (bytes && bytes + size > byteBudget) {
      parts.push(part);
      part = {};
      bytes = 0;
    }
    part[name] = contents;
    bytes += size;
  }
  parts.push(part);
  return parts;
}
export function knowledgeSnapshotPlugin(snapshot, { compiled = false } = {}) {
  const before = readSemanticReport(rootDir);
  snapshot ??= createKnowledgeSnapshot();
  const fsModule = '\0agridx-preview-filesystem';
  const semanticModule = '\0agridx-preview-semantic-report';
  const after = readSemanticReport(rootDir);
  const semantic = JSON.stringify(before) === JSON.stringify(after) ? after : { reason: '构建知识快照期间语义审核报告或来源发生变化。' };
  return {
    name: 'agridx-development-knowledge', enforce: 'pre',
    resolveId(id, importer) {
      if (compiled && id === './diagnosis' && /[\\/]src[\\/]dev-preview[\\/]api\.ts$/.test(importer ?? '')) {
        return path.join(rootDir, 'src/dev-preview/diagnosis-client.ts');
      }
      if (compiled && id === './retrieval-data' && /[\\/]server[\\/]knowledge[\\/](retriever|causal)\.ts$/.test(importer ?? '')) {
        return path.join(rootDir, 'src/dev-preview/compiled-retrieval.ts');
      }
      if (id === '../../scripts/lib/semantic-report.mjs') return semanticModule;
      if (id === 'node:fs' || id === './filesystem.mjs') return fsModule;
      if (id === 'node:path') return path.join(rootDir, 'src/dev-preview/path.mjs');
    },
    load(id) {
      if (id === semanticModule) return `export function readSemanticReport() { return ${JSON.stringify(semantic)}; }`;
      if (id === fsModule) {
        const parts = compiled ? [] : partitionKnowledgeSnapshot(snapshot);
        const assets = parts.map((part, index) => this.emitFile({
          type: 'asset', name: parts.length === 1 ? 'knowledge-snapshot.bin' : `knowledge-snapshot-${index + 1}.bin`,
          // This fallback is used only by the raw snapshot reader. Compiled
          // production assets have a separate, content-addressed encoder.
          source: gzipSync(JSON.stringify(part), { level: 1 }),
        }));
        const urls = assets.map(asset => `import.meta.ROLLUP_FILE_URL_${asset}`).join(',');
        const runtime = path.join(rootDir, 'src/dev-preview/filesystem.mjs').replaceAll('\\', '/');
        return `
          import { createReadOnlyFileSystem, loadCompressedSnapshot } from ${JSON.stringify(runtime)};
          let filesystem;
          let preparation;
          export async function prepareKnowledgeSnapshot() {
            if (filesystem) return releaseSources;
            if (!preparation) {
              preparation = (async () => {
                const snapshot = {};
                for (const url of [${urls}]) Object.assign(snapshot, await loadCompressedSnapshot(url));
                filesystem = createReadOnlyFileSystem(snapshot);
              })().finally(() => { preparation = undefined; });
            }
            await preparation;
            return releaseSources;
          }
          // A successful immutable snapshot owns all parsed text. Drop the source
          // documents only after validation, retaining files needed by lazy readers.
          function releaseSources() {
            filesystem.releaseSources();
          }
          export default {
            readFileSync: (...args) => filesystem.readFileSync(...args),
            realpathSync: (...args) => filesystem.realpathSync(...args),
            readdirSync: (...args) => filesystem.readdirSync(...args),
          };
        `;
      }
    },
    transform(code, id) {
      if (id.startsWith(`${path.join(rootDir, 'server/knowledge').replaceAll('\\', '/')}/`)) {
        return { code: code.replaceAll('process.cwd()', '"/"'), map: null };
      }
    },
  };
}
