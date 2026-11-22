import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('TE manual keeps contradictory drive labels pending until the machine drive is identified', () => {
  loadKnowledgeBase();
  const context = { brand: '雷沃', model: 'TE304' };
  const id = 'KB-LOVOL-TE-SM034-TS-017';
  const entry = (question: string, model = context.model) =>
    retrieve(question + ' ' + id, 6, { ...context, model }).find(row => row.entryId === id);
  assert.equal(entry('传动轴护套发热')?.applicability, 'pending');
  assert.equal(entry('四轮驱动，传动轴护套发热')?.applicability, 'matched');
  assert.equal(entry('两轮驱动，传动轴护套发热'), undefined);
  assert.equal(entry('四驱，传动轴护套发热', 'TE304-G4'), undefined);
});
