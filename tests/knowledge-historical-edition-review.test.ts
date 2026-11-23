import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { beforeNovemberEditionReview } from './helpers/historical-manual-editions-20261122';

const root = '知识库/整理后的知识库/农用拖拉机知识库';

test('historical replay detects changed, missing, duplicated and reverted reviewed records', () => {
  const index = `${root}/entries.jsonl`;
  const actual = readFileSync(index, 'utf8').replace(/\r\n/g, '\n');
  const id = 'KB-JD-6M-20261013-028';
  const row = actual.split('\n').find(line => JSON.parse(line).entry_id === id)!;
  const old = beforeNovemberEditionReview(index, actual);
  const prior = old.split('\n').find(line => JSON.parse(line).entry_id === id)!;
  assert.match(row, /edition_evidence/);
  assert.doesNotMatch(prior, /edition_evidence/);
  for (const replacement of [row.replace('120 秒', '121 秒'), prior, '', row + '\n' + row]) {
    assert.throws(() => beforeNovemberEditionReview(index, actual.replace(row, replacement)), /reviewed record.*028/i);
  }
  assert.equal(beforeNovemberEditionReview(index, actual.replaceAll('\n', '\r\n')), old);

  // A byte in an unlisted row must survive replay and fail the independent October proof.
  const proof = JSON.parse(readFileSync(`${root}/采集记录/20261014_新增维修知识100条.json`, 'utf8'));
  const prefixHash = (text: string) => createHash('sha256')
    .update(text.split('\n').slice(0, proof.baseline_entries).join('\n') + '\n').digest('hex');
  assert.equal(prefixHash(old), proof.baseline_index_sha256);
  assert.notEqual(prefixHash(beforeNovemberEditionReview(index, actual.replace('\n', ' \n'))), proof.baseline_index_sha256);
});

test('reviewed manual wording and source page notes must match before restoring historical bytes', () => {
  const card = `${root}/机型知识卡/约翰迪尔_6M_20261013扩充.md`;
  const cardText = readFileSync(card, 'utf8');
  const altered = cardText.replace('图 LX364387 的转向灯座 D 顺时针拆', '图 LX364387 的转向灯座 D 逆时针拆');
  assert.throws(() => beforeNovemberEditionReview(card, altered), /Reviewed record changed: KB-JD-6M-20261013-039/);
  const sources = `${root}/sources.json`;
  const sourceText = readFileSync(sources, 'utf8').replace('"234": "220C-1 钢制轮盘', '"235": "220C-1 钢制轮盘');
  assert.throws(() => beforeNovemberEditionReview(sources, sourceText), /Reviewed record changed: SRC-JD-6M-OMAL232272/);
});
