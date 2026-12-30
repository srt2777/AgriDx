import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceVehicle, createRapierVehicle, type RapierVehicle } from '../src/pages/ShowroomPage/rapier-vehicle';
import { stepVehicle } from '../src/pages/ShowroomPage/showroom-drive';
import { createSim } from '../src/pages/ShowroomPage/showroom-state';

const gas = { throttle: 1, steer: 0, brake: false, boost: false };
const start = createSim(false).tractor;

test('overlapping field mounts and retries share WASM initialization but own their worlds', async () => {
  const [cancelled, active, other] = await Promise.all([
    createRapierVehicle(start), createRapierVehicle(start), createRapierVehicle({ ...start, z: 3 }),
  ]);
  try {
    cancelled.dispose();
    active.setPose(start);
    const { wheels, pose } = active.step(gas, 1 / 60);
    assert.equal(wheels.length, 4);
    for (const wheel of wheels) {
      assert.equal(wheel.grounded, true);
      // A ray stopping on the vehicle's own hull would report full compression.
      assert.ok(Math.abs(wheel.compression - (1 - 1.1 / 1.4)) < .0001);
    }
    assert.ok(pose.x > 0);
    active.dispose();
    assert.ok(Math.abs(other.step(gas, 1 / 60).pose.z - 3) < .00001);
  } finally {
    cancelled.dispose();
    active.dispose();
    other.dispose();
  }
});

test('rolling distance follows simulated time across frame rates, forward and in reverse', async () => {
  const vehicle = await createRapierVehicle(start);
  try {
    for (const hz of [24, 60, 90, 120]) {
      for (const speed of [4, -2]) {
        const sim = createSim(false);
        sim.tractor.speed = speed;
        vehicle.setPose(sim.tractor);
        const input = { ...gas, throttle: Math.sign(speed) };
        const backend = { current: vehicle };
        let expected = sim.tractor;
        for (let i = 0; i < hz; i++) {
          expected = stepVehicle(expected, input, 1 / hz);
          advanceVehicle(sim, backend, input, 1 / hz, {});
        }
        assert.equal(backend.current, vehicle);
        assert.ok(Math.abs(sim.tractor.x - expected.x) < .002, `${hz} Hz: expected ${expected.x}, got ${sim.tractor.x}`);
        assert.ok(Math.abs(sim.wheelTravel - sim.tractor.x) < .0001);
      }
    }
  } finally {
    vehicle.dispose();
  }
});

test('the front of the rotated T70 stops at the field boundary without free-spinning wheels', async () => {
  const sim = createSim(false);
  sim.tractor = { ...start, x: 27, speed: 4.8 };
  const vehicle = await createRapierVehicle(sim.tractor);
  const backend = { current: vehicle };
  try {
    for (let frame = 0; frame < 120; frame++) advanceVehicle(sim, backend, gas, 1 / 60, {});
    assert.equal(backend.current, vehicle);
    assert.ok(Math.abs(sim.tractor.x - 28.6) < .02);
    assert.ok(sim.wheelTravel < 1.62);
    for (let frame = 0; frame < 60; frame++) advanceVehicle(sim, backend, { ...gas, throttle: -1 }, 1 / 60, {});
    assert.ok(sim.tractor.x < 28);
  } finally {
    vehicle.dispose();
  }
});

test('an interrupted or invalid frame is retired once and the next drive input still works', () => {
  for (const failure of ['exception', 'invalid']) {
    const sim = createSim(false);
    sim.rapierReady = true;
    let released = 0;
    const backend: { current: RapierVehicle | null } = { current: {
      step() {
        if (failure === 'exception') throw new Error('test interruption');
        return { pose: { ...start, x: NaN }, wheels: [] };
      },
      setPose() {},
      dispose() { released++; throw new Error('already released'); },
    } };
    const first = advanceVehicle(sim, backend, gas, .04, {});
    assert.equal(sim.rapierReady, false);
    assert.equal(backend.current, null);
    assert.deepEqual(first, stepVehicle(start, gas, .04));
    assert.ok(advanceVehicle(sim, backend, gas, .04, {}).x > first.x);
    assert.equal(released, 1);
  }
});
