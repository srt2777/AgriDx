import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('6R electronic manual lookup keeps the same table fact bound to each market, model and option', () => {
  loadKnowledgeBase();
  const id = 'KB-JD-6R-EU-50K-BRAKE-PEDAL-INTERLOCK';
  const context = (model: string) => ({ brand: '约翰迪尔', model, machineType: '拖拉机' });
  for (const [model, publication] of [['6R 110', 'OMAL234820'], ['6110R', 'OMAL225926'], ['6145R', 'OMAL225936']]) {
    const matches = retrieve(`欧版 ${model} 额定 50 km/h 配置，速度过不了 40，手册让先查哪里？`, 10, context(model));
    const reference = matches.find(chunk => chunk.entryId === id);
    assert.ok(reference?.sourceId?.endsWith(publication), model);
    assert.match(reference.locator ?? '', /电子手册300A节.*HTML表1第(?:9|10)行/);
  }
  for (const query of [
    '欧版 6145R 额定 40 km/h，不是 50 km/h 配置，速度过不了 40 查哪里？',
    '中国版 6145R 额定 50 km/h 配置，速度过不了 40 查哪里？',
    '6145R 额定 50 km/h 配置，速度过不了 40 查哪里？',
  ]) {
    assert.ok(!retrieve(query, 15, context('6145R')).some(chunk => chunk.entryId === id), query);
  }
});
