// The two archives share one search surface. A staged card can never displace a formal ID.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import release from '../../shared/card-archive-release.json' with { type: 'json' };

export const cardDirectory = release.legacy;
export const supplementDirectory = release.addition;
export const cardAssetDir = release.assets;
const metadataRoot = path.dirname(supplementDirectory);
const slug = /^[a-z0-9-]+\.md$/;
async function readJson(root, name) {
  return JSON.parse(await readFile(path.join(root, metadataRoot, name), 'utf8'));
}
async function metadata(root, filename, info) {
  if (!info) throw Error('Missing card manifest: ' + filename);
  const file = path.join(root, metadataRoot, '附件元数据', filename.slice(0,-3) + '.jsonl');
  const rows = (await readFile(file, 'utf8')).trim().split(/\r?\n/).map(line => JSON.parse(line));
  const byId = new Map(rows.map(row => [row.entry_id, row]));
  if (rows.length !== info.count || byId.size !== rows.length) throw Error('Card manifest count mismatch: ' + filename);
  return byId;
}

export async function buildCardCatalog(root, emitDocument) {
  const [manifest, rules, shadow] = await Promise.all(['附件来源.json','引用规则.json','正式同号.json'].map(name => readJson(root, name)));
  if (manifest.schema !== 1 || rules.schema !== 1 || !Array.isArray(shadow)) throw Error('Unknown card archive schema');
  const groups = new Map();
  for (const [group, ids] of Object.entries(rules.sameText)) {
    for (const id of ids) {
      if (groups.has(id)) throw Error('Conflicting card groups: ' + id);
      groups.set(id, group);
    }
  }
  const excluded = new Set(shadow);
  const catalog = [];
  const ids = new Set();
  const names = new Set();
  for (const base of [cardDirectory, supplementDirectory]) {
    const supplement = base === supplementDirectory;
    const directory = path.join(root, base);
    const files = (await readdir(directory)).sort();
    if (supplement && files.length !== Object.keys(manifest.documents).length) throw Error('Missing card documents');
    for (const filename of files) {
      if (!slug.test(filename) || names.has(filename)) throw Error('Unexpected card document: ' + filename);
      names.add(filename);
      const info = supplement ? manifest.documents[filename] : undefined;
      const byId = supplement ? await metadata(root, filename, info) : undefined;
      const markdown = await readFile(path.join(directory, filename), 'utf8');
      const cards = [];
      const modelSets = [];
      const lines = markdown.split(/\r?\n/);
      const header = [];
      let count = 0;
      for (let i = 0; i < lines.length; i++) {
        const match = /^## (KB-[A-Z0-9_.-]+)[｜|](.+)$/i.exec(lines[i]);
        if (!match) {
          if (!count) header.push(lines[i]);
          continue;
        }
        const [, id, title] = match;
        const key = id.toUpperCase();
        if (ids.has(key)) throw Error('Duplicate candidate ID: ' + id);
        ids.add(key);
        count++;
        const row = byId?.get(id);
        if (byId && (!row || row.line !== i+1 || row.title !== title || row.source_id !== info.sourceId ||
          row.usage !== 'reference-only' || !row.models?.length || row.models.some(model => !info.models.includes(model)))) {
          throw Error('Invalid supplemental metadata: ' + id);
        }
        if (excluded.has(id)) continue;
        const attributes = {};
        if (row && row.models.length !== info.models.length) {
          const label = row.models.join(' / ');
          let index = modelSets.indexOf(label);
          if (index < 0) index = modelSets.push(label) - 1;
          attributes.scope = index;
        }
        const reason = rules.exactOnly[id];
        if (reason) attributes.hold = reason.join('、');
        if (groups.has(id)) attributes.group = groups.get(id);
        const card = [id, title, i+1];
        if (Object.keys(attributes).length) card.push(attributes);
        cards.push(card);
      }
      if (byId && count !== byId.size) throw Error('Orphan metadata: ' + filename);
      if (!cards.length) {
        if (count || markdown.includes('\n- 正式索引已接入。')) continue;
        throw Error('Empty card document: ' + filename);
      }
      const title = header.find(line => line.startsWith('# '))?.slice(2) || filename.slice(0, -3);
      const source = header.find(line => /^来源编号[：:]/.test(line))?.match(/SRC-[A-Z\d_.-]+/i)?.[0];
      if (info && source !== info.sourceId) throw Error('Card document source mismatch: ' + filename);
      const doc = { filename, title, source, cards };
      if (info) {
        doc.supplement = true;
        doc.models = info.models;
        doc.brand = info.brand;
        if (modelSets.length) doc.modelSets = modelSets;
        if (info.device !== '拖拉机等手册') doc.specialty = info.device;
        if (info.scopeNote) doc.scopeNote = info.scopeNote.join(' ');
      }
      catalog.push(doc);
      emitDocument?.(filename, markdown);
    }
  }
  for (const id of [...excluded, ...groups.keys(), ...Object.keys(rules.exactOnly)]) {
    if (!ids.has(id.toUpperCase())) throw Error('Unknown card in citation rules: ' + id);
  }
  return catalog;
}

export function previewCardAssets(root) {
  return {
    name: 'agridx-preview-tractor-cards',
    async generateBundle() {
      const emit = (name, data) => this.emitFile({ type: 'asset', fileName: cardAssetDir + '/' + name + '.gz', source: gzipSync(data) });
      const catalog = await buildCardCatalog(root, emit);
      emit('catalog.json', JSON.stringify(catalog));
    },
  };
}
