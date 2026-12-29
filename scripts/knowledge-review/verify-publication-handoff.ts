/** Offline acceptance for the four 2026-12-28 handoffs. Reads the current
 * immutable snapshot. No remote model, writes or change to the archive. */
import assert from 'node:assert/strict';
import { manualReferenceQuestion, parseManualReference } from '../../shared/manual-reference';
import { manualReferenceReply } from '../../server/diagnosis/manual-reference';
import { publicationReply } from '../../server/diagnosis/publication-reply';
import { loadKnowledgeSnapshot } from '../../server/knowledge/snapshot';
import { loadKnowledgeBase, manualEntryViews, readPublication } from '../../server/knowledge/retriever';
import { handoffKind, publicationRequest, publicationTerms, verifiedPoint } from '../../server/knowledge/publication-lookup';

loadKnowledgeBase();
const counts = { EF: 0, OG: 0, SI: 0, TT: 0 };
let direct = 0, labels = 0, kits = 0, selected = 0;
for (const row of loadKnowledgeSnapshot().chunks) {
  const { entryId, entryType, sourceId, brand, pages } = row;
  if (!entryId || !handoffKind(entryId)) continue;
  const group = /^KB-(?:JD-)?(EF|OG|SI|TT)50-/.exec(entryId)?.[1] as keyof typeof counts;
  assert(group && sourceId && entryType && pages && verifiedPoint(row), entryId);
  const [original, ...others] = manualEntryViews(entryId);
  assert(original && !others.length && original.sourceId === sourceId, entryId);
  const link = manualReferenceQuestion({ ...row, entryId, entryType, sourceId, content: row.text }, 'zh', '');
  const ref = link && parseManualReference(link);
  assert(ref && ref.entryId === entryId && ref.sourceId === sourceId, entryId);
  const result = publicationReply({ kind: 'id', id: entryId, keys: [], question: '', identity: '' }, [original]);
  const source = result.knowledgeSources?.[0];
  assert(source && source.entryId === entryId && source.sourceId === sourceId, entryId);
  assert.equal(source.usage, 'reference-only', entryId);
  assert.equal(source.diagnosticEvidence, false, entryId);
  assert.deepEqual(source.pages, pages, entryId);
  const claim = /^- 手册要点：(.+)$/m.exec(row.text)![1].trim();
  assert(result.choices[0].message.content.includes(claim), entryId);
  assert(result.choices[0].message.content.includes(row.locator!), entryId);
  counts[group]++;
  if (++direct % 20 === 0 && row.models?.[0]) {
    const check = manualReferenceReply(ref, [original], { brand, model: row.models[0] });
    assert.equal(check.knowledgeSources?.[0]?.entryId, entryId, entryId);
    selected++;
  }
  if (entryType !== '机型资料') continue;
  const terms = publicationTerms(row);
  assert(terms.length >= 2, entryId);
  let question: string;
  if (group === 'TT') {
    question = terms.slice(0, -1).join(' ') + ' 套件的 ' + terms.at(-1) + ' 表列几个？';
    kits++;
  } else {
    const marker = /(?:标号|标记)\s*([A-Z]{1,3}\d{0,2}|\d{1,3})\s*(?:·|对应|指)/.exec(row.heading + '\n' + row.text)?.[1];
    assert(marker, entryId);
    question = terms[0] + ' PDF第' + pages.pdf + '页图 ' + terms[1] + ' 标号 ' + marker + ' 是啥？';
    labels++;
  }
  const scope = { brand, machineType: '拖拉机' };
  const request = publicationRequest(question, scope);
  assert(request, entryId);
  const rows = readPublication(request, scope);
  assert(rows && rows.length === 1 && rows[0].entryId === entryId, entryId + ' ' + question);
  assert.equal(publicationReply(request, rows).knowledgeSources?.[0]?.entryId, entryId, entryId);
}
assert.deepEqual(counts, { EF: 50_000, OG: 50_000, SI: 50_000, TT: 50_000 });
assert.equal(labels, 74_641);
assert.equal(kits, 50_000);
console.log(JSON.stringify({ counts, direct, labels, kits, selected }));
