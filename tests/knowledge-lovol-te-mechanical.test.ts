import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadKnowledgeBase, retrieve } from '../server/knowledge/retriever';

test('TE chassis evidence distinguishes four-wheel drive and installed air brakes', () => {
  loadKnowledgeBase();
  const scope = { brand: '雷沃', model: 'TE254', machineType: '拖拉机' };
  const search = (query: string, suffix: string) => retrieve(query, 15, scope)
    .find(row => row.entryId === 'KB-LOVOL-TE-SM034-MECH-' + suffix);
  const frontAxle = '英文手册前桥行走系异响有哪些原因？';
  const matched = search('实车四驱，' + frontAxle, 'FOUR-WHEEL-DRIVE-NOISE');
  assert.equal(matched?.applicability, 'matched');
  assert.equal(matched?.driveConfiguration, '4WD');
  const unconfirmed = search(frontAxle, 'FOUR-WHEEL-DRIVE-NOISE');
  assert.equal(unconfirmed?.applicability, 'pending');
  assert.equal(unconfirmed?.retrieval?.referenceOnly, true);
  assert.equal(search('实车两驱，' + frontAxle, 'FOUR-WHEEL-DRIVE-NOISE'), undefined);

  const brake = '手册里断气制动阀不排气有哪些原因？';
  const withAir = search('已装气制动，' + brake, 'AIR-VALVE-EXHAUST');
  assert.equal(withAir?.requiredBrakeSystem, 'air');
  assert.match(withAir.locator ?? '', /表3-9故障项3/);
  assert.equal(search('未装气制动，' + brake, 'AIR-VALVE-EXHAUST'), undefined);
});
