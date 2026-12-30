import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblyFocus } from '../src/features/campus-equipment/inspection';
import { CAMPUS_EXHIBITS, campusDistanceLimit, equipmentCamera, exhibitForDevice,
  overviewScale, standPolarLimit, tourPixelRatio } from '../src/features/campus-equipment/campus-layout';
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

test('静止后展台及总览能落在轨道控制范围内，不会为不可达的镜头持续重绘', () => {
  for (const aspect of [.25, .48, .95, 1.4, 2.3]) {
    assert.ok(overviewScale(aspect) * Math.hypot(17, 30, 34) + Math.hypot(1.15, .38) < campusDistanceLimit);
    for (const { id } of CAMPUS_EXHIBITS) {
      for (const narrow of [false, true]) {
        const { position, look } = equipmentCamera(id, narrow, aspect)!;
        const [x, y, z] = position.map((v, i) => v - look[i]);
        const distance = Math.hypot(x, y, z);
        assert.ok(distance > 3 && distance < campusDistanceLimit, id);
        const polar = Math.atan2(Math.hypot(x, z), y);
        assert.ok(polar > .15 && polar < standPolarLimit, id + ' polar ' + polar);
      }
    }
  }
});

test('展台仅在聚焦时提高清晰度，超宽屏限制实时画布的像素总量', () => {
  for (const [w, h] of [[320, 520], [640, 840], [1366, 890], [1920, 1080], [3840, 2160]]) {
    const full = tourPixelRatio(true, w, h, 3);
    assert.ok(full >= tourPixelRatio(false, w, h, 3));
    assert.ok(full ** 2 * w * Math.min(h, 940) <= 1_920_001);
  }
  assert.equal(tourPixelRatio(false, 1080, 880, 1), 1);
  assert.equal(tourPixelRatio(true, 390, 844, 2.6), 2);
});

test('隐藏总成首次打开时看得到，切回外部件自动恢复周围结构', () => {
  const cab = assemblyFocus('a2', 'interior');
  assert.equal(cab.isolated, true);
  const wheel = assemblyFocus('a2', 'rear', { ...cab, separated: false });
  assert.equal(wheel.isolated, false);
  assert.equal(assemblyFocus('a2', 'front', { ...wheel, isolated: true, separated: false }).isolated, true);
  assert.equal(assemblyFocus('a2', 'interior', { ...wheel, separated: true }).isolated, false);
  assert.equal(assemblyFocus('a2', 'interior', { ...cab, isolated: false, separated: false }).isolated, false);
  assert.equal(assemblyFocus('a2', 'exhaust').view, 'front');
  assert.equal(assemblyFocus('b1', 'drive').isolated, true);
  for (const id of ['b1', 'b3'] as const) {
    assert.equal(assemblyFocus(id, 'opener').view, 'side');
    assert.equal(assemblyFocus(id, 'press').view, 'side');
  }
  assert.equal(assemblyFocus('c2', 'threshing').isolated, true);
  assert.equal(assemblyFocus('c2', 'feeder').view, 'side');
  assert.equal(assemblyFocus('d1', 'tank').view, 'rear');
  assert.equal(assemblyFocus('d1', 'spray').view, 'side');
  assert.equal(assemblyFocus('d3', 'frame').isolated, false);
  assert.equal(assemblyFocus('d3', 'frame').view, 'rear');
  assert.equal(assemblyFocus('d3', null).view, 'angle');
});
