// The legacy set and each dated supplement share one index. A staged card can never displace a formal ID.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { hash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { gzipSync } from 'node:zlib';
import release from '../../shared/card-archive-release.json' with { type: 'json' };

export const cardDirectory = release.legacy;
export const supplementDirectory = release.addition;
export const cardAssetDir = release.assets;
// Compare the exact UTF-8 representation on a canonical checkout. Keep
// the historical replacement-character and CRLF semantics for other inputs.
const digest = (bytes, text) => hash('sha256', !bytes.includes(13) && isUtf8(bytes)
  ? bytes : text.replace(/\r\n/g, '\n'));
const slug = /^[a-z0-9-]+\.md$/;
async function readJson(root, metadataRoot, name) {
  return JSON.parse(await readFile(path.join(root, metadataRoot, name), 'utf8'));
}
async function metadata(root, metadataRoot, filename, info) {
  if (!info) throw Error('Missing card manifest: ' + filename);
  const file = path.join(root, metadataRoot, '附件元数据', filename.slice(0,-3) + '.jsonl');
  const bytes = await readFile(file);
  const content = bytes.toString('utf8');
  if (info.metadataSha256 && digest(bytes, content) !== info.metadataSha256) throw Error('Changed card metadata: ' + filename);
  const rows = content.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const byId = new Map(rows.map(row => [row.entry_id, row]));
  if (rows.length !== info.count || byId.size !== rows.length) throw Error('Card manifest count mismatch: ' + filename);
  return byId;
}

async function readSupplement(root, directory) {
  const metadataRoot = path.dirname(directory);
  const [manifest, rules, shadow] = await Promise.all(['附件来源.json','引用规则.json','正式同号.json'].map(name => readJson(root, metadataRoot, name)));
  if (manifest.schema !== 1 || rules.schema !== 1 || !Array.isArray(shadow)) throw Error('Unknown card archive schema');
  const groups = new Map();
  for (const [group, ids] of Object.entries(rules.sameText)) {
    for (const id of ids) {
      if (groups.has(id)) throw Error('Conflicting card groups: ' + id);
      groups.set(id, group);
    }
  }
  const excluded = new Set(shadow);
  return { manifest, rules, excluded, groups, metadataRoot };
}

// Captures from a large Markdown string can retain every source page for
// the lifetime of the catalog. Keep only the small, independently owned
// headings. The unchanged file is still read again for actual citations.
const ownText = text => Buffer.from(text).toString('utf8');

async function* cardDocuments(root, directory, files, names, metadataRoot, manifest) {
  // Overlap disk reads in a bounded window. Validation and emission still
  // consume files in sorted order. Never accept a path from a manifest.
  const window = 4;
  for (let i = 0; i < files.length; i += window) {
    const group = files.slice(i, i + window);
    for (const filename of group) {
      if (!slug.test(filename) || names.has(filename)) throw Error('Unexpected card document: ' + filename);
      names.add(filename);
    }
    const documents = await Promise.all(group.map(async filename => {
      const info = manifest?.documents[filename];
      const [byId, bytes] = await Promise.all([
        manifest && metadata(root, metadataRoot, filename, info),
        readFile(path.join(directory, filename)),
      ]);
      return { filename, info, byId, bytes };
    }));
    yield* documents;
  }
}

export async function buildCardCatalog(root, emitDocument) {
  const first = await readSupplement(root, supplementDirectory);
  const directories = [
    { base: cardDirectory, policy: first },
    { base: supplementDirectory, policy: first },
    ...await Promise.all(release.updates.map(async item => ({
      base: item.directory, batch: item.batch, policy: await readSupplement(root, item.directory),
    }))),
  ];
  const catalog = [];
  const ids = new Set();
  const names = new Set();
  const policyIds = new Map();
  for (const { base, batch, policy } of directories) {
    const { manifest, rules, excluded, groups, metadataRoot } = policy;
    const supplement = base !== cardDirectory;
    if (!policyIds.has(policy)) policyIds.set(policy, new Set());
    const owned = policyIds.get(policy);
    const directory = path.join(root, base);
    const files = (await readdir(directory)).sort();
    if (supplement && files.length !== Object.keys(manifest.documents).length) throw Error('Missing card documents');
    for await (const { filename, info, byId, bytes } of cardDocuments(root, directory, files, names, metadataRoot, supplement ? manifest : undefined)) {
      const markdown = bytes.toString('utf8');
      if (batch && (!info.cardFileSha256 || !info.metadataSha256 || digest(bytes, markdown) !== info.cardFileSha256)) {
        throw Error('Changed source document: ' + filename);
      }
      const cards = [];
      const modelSets = [];
      const header = [];
      let count = 0;
      let start = 0;
      for (let i = 0; start < markdown.length; i++) {
        const from = start;
        const end = markdown.indexOf('\n', from);
        start = end < 0 ? markdown.length : end + 1;
        if (count && !markdown.startsWith('## ', from)) continue;
        const line = markdown.slice(from, end < 0 ? markdown.length : end - Number(markdown[end - 1] === '\r'));
        const match = /^## (KB-[A-Z0-9_.-]+)[｜|](.+)$/i.exec(line);
        if (!match) {
          if (!count) header.push(line);
          continue;
        }
        const id = ownText(match[1]);
        const title = ownText(match[2]);
        const key = id.toUpperCase();
        if (ids.has(key)) throw Error('Duplicate candidate ID: ' + id);
        ids.add(key);
        owned.add(key);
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
        if (groups.has(id)) attributes.group = batch ? batch + '/' + groups.get(id) : groups.get(id);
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
      const doc = { filename, title: ownText(title), source: source && ownText(source), cards };
      if (info) {
        doc.supplement = true;
        if (batch) doc.batch = batch;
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
  for (const [{excluded, groups, rules}, owned] of policyIds) {
    for (const id of [...excluded, ...groups.keys(), ...Object.keys(rules.exactOnly)]) {
      if (!owned.has(id.toUpperCase())) throw Error('Unknown card in citation rules: ' + id);
    }
  }
  return catalog;
}

// Keep the filename, source, models and ID range in the small directory.
// The browser can reject irrelevant manuals before it downloads any headings.
export function emitCardIndex(catalog, emit) {
  const directory = [];
  let part = 0;
  let size = 0;
  let group = {};
  function flush() {
    if (!size) return;
    emit('titles-' + part + '.json', JSON.stringify(group));
    group = {};
    size = 0;
    part++;
  }
  for (const { cards, ...doc } of catalog) {
    if (size + cards.length > 2500) flush();
    const keys = cards.map(([key]) => key.toUpperCase()).sort();
    // Legacy files lack structured models. Reject absent model tokens cheaply,
    // while still finding variants documented only in a heading.
    if (!doc.models) {
      const tokens = new Set();
      for (const [,title] of cards) {
        for (const word of title.normalize('NFKC').toLowerCase().match(/[a-z0-9]+(?:[.][0-9]+)?/g) ?? []) {
          if (/\d/.test(word)) tokens.add(word);
        }
      }
      doc.headingTokens = [...tokens].sort();
    }
    group[doc.filename] = cards;
    size += cards.length;
    directory.push({ ...doc, cards: [], part, count: cards.length, first: keys[0], last: keys.at(-1) });
  }
  flush();
  emit('catalog.json', JSON.stringify(directory));
}

export function previewCardAssets(root) {
  return {
    name: 'agridx-preview-tractor-cards',
    async generateBundle() {
      const emit = (name, data) => this.emitFile({ type: 'asset', fileName: cardAssetDir + '/' + name + '.gz', source: gzipSync(data) });
      const catalog = await buildCardCatalog(root, emit);
      emitCardIndex(catalog, emit);
    },
  };
}
