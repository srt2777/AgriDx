import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMPUS_EXHIBITS, equipmentCamera, exhibitForDevice } from '../src/features/campus-equipment/campus-layout';
import { HALL_EXAMPLE_DEVICES, HALL_ZONES } from '../src/features/campus-equipment/hall-example-data';
import { isWalkable, WORLD_ZONES } from '../src/pages/ExhibitionPage/world-navigation';
import { filterCommands } from '../src/lib/command-routes';

test('十二条展品记录分属四类装备，各有唯一展台和匹配的行走或作业结构', () => {
  assert.deepEqual(CAMPUS_EXHIBITS.map(item => item.id).sort(), HALL_EXAMPLE_DEVICES.map(item => item.id).sort());
  assert.equal(new Set(CAMPUS_EXHIBITS.map(item => item.id)).size, 12);
  assert.equal(HALL_EXAMPLE_DEVICES.length, 12);
  assert.equal(HALL_ZONES.length, 4);
  for (const device of HALL_EXAMPLE_DEVICES) {
    const schematic = exhibitForDevice(device.id);
    assert.ok(schematic);
    assert.equal(schematic.id, device.id);
    assert.equal(HALL_EXAMPLE_DEVICES.find(row => row.id === schematic.id)?.zone, device.zone);
  }
  assert.equal(exhibitForDevice('unknown'), null);
  for (const [id, kind] of Object.entries({ a3: 'rig', b1: 'seeder', c1: 'combine', c2: 'harvester', d2: 'guidance' })) {
    assert.equal(exhibitForDevice(id)?.kind, kind);
  }
});

test('装备落在大厅地面内、避开原展台与中心道路，漫游不会穿过展品', () => {
  for (const item of CAMPUS_EXHIBITS) {
    const [x, , z] = item.position;
    assert.ok(Math.abs(x) + 1.5 < 14.5 && Math.abs(z) + 1.5 < 12);
    assert.ok(Math.abs(z) >= 8.5);
    for (const zone of WORLD_ZONES) assert.ok(Math.hypot(x-zone.x,z-zone.z) > 4.5);
    assert.equal(isWalkable(x,z), false);
    for (const other of CAMPUS_EXHIBITS) if (item.id !== other.id) {
      assert.ok(Math.hypot(x - other.position[0], z - other.position[2]) > 3.1);
    }
  }
  assert.equal(isWalkable(0,0), true);
});

test('设备镜头在同一园区定位，手机视角更远；非法记录不改变镜头', () => {
  const desktop = equipmentCamera('c1', false)!;
  const mobile = equipmentCamera('c1', true)!;
  assert.deepEqual(desktop.look, mobile.look);
  assert.ok(mobile.position[1] > desktop.position[1]);
  assert.ok(Math.hypot(...mobile.position.map((v,i) => v-mobile.look[i])) > Math.hypot(...desktop.position.map((v,i) => v-desktop.look[i])));
  assert.equal(equipmentCamera('invalid', false), null);
  assert.notDeepEqual(equipmentCamera('a3',false), equipmentCamera('a1',false));
});

test('快速导航不再产生独立展厅入口，旧搜索词仍能找到大厅', () => {
  for (const word of ['展厅','hall','equipment']) assert.equal(filterCommands(word)[0]?.path, '/');
  assert.equal(filterCommands('').some(item => item.path === '/hall'), false);
});
