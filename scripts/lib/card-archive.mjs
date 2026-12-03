// The Markdown in this commit is the citation target. Only active candidate cards are indexed.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

export const cardDirectory = '知识库/整理后的知识库/农用拖拉机知识库/采集记录/20261202_拖拉机手册汇编/第二批待审/待审知识卡';
export const cardAssetDir = 'assets/tractor-cards-f8598d8';

export async function buildCardCatalog(root, emitDocument) {
  const directory = path.join(root, cardDirectory);
  const catalog = [];
  const ids = new Set();
  for (const filename of (await readdir(directory)).sort()) {
    if (!/^[a-z0-9-]+\.md$/.test(filename)) throw new Error('Unexpected card document: ' + filename);
    const markdown = await readFile(path.join(directory, filename), 'utf8');
    const cards = [];
    const lines = markdown.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const match = /^## (KB-[A-Z0-9_.-]+)[｜|](.+)$/i.exec(lines[i]);
      if (!match) continue;
      const [, id, title] = match;
      if (ids.has(id)) throw new Error('Duplicate candidate ID: ' + id);
      ids.add(id);
      cards.push([id, title, i + 1]);
    }
    if (!cards.length) {
      if (markdown.includes('\n- 正式索引已接入。')) continue;
      throw new Error('Empty card document: ' + filename);
    }
    const header = lines.slice(0, cards[0][2] - 1);
    const title = header.find(line => line.startsWith('# '))?.slice(2) || filename.slice(0, -3);
    const source = header.find(line => /^来源编号[：:]/.test(line))?.match(/SRC-[A-Z\d_.-]+/i)?.[0];
    catalog.push({ filename, title, source, cards });
    emitDocument?.(filename, markdown);
  }
  return catalog;
}

export function previewCardAssets(root) {
  return {
    name: 'agridx-preview-tractor-cards',
    async generateBundle() {
      const emit = (name, source) => this.emitFile({ type: 'asset', fileName: cardAssetDir + '/' + name, source });
      const catalog = await buildCardCatalog(root, emit);
      emit('catalog.json.gz', gzipSync(JSON.stringify(catalog)));
    },
  };
}
