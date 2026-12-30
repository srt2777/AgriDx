/** Small rigid-body scene for the selected tractor. Steering and braking share the same
 * curve as the kinematic path so switching backends doesn't move the vehicle. */
import { FIELD, FIELD_OBSTACLES } from './showroom-data';
import { FIELD_PARAMS, resolveCollision, stepVehicle, TRACTOR_RADIUS, type DriveInput, type Pose, type StepOptions } from './showroom-drive';
import type { SimState } from './showroom-state';

export interface WheelRay {
  /** Suspension compression 0..1 (1 = fully compressed). */
  compression: number;
  grounded: boolean;
}

export interface RapierVehicle {
  step(input: DriveInput, dt: number, opts?: StepOptions): { pose: Pose; wheels: WheelRay[] };
  setPose(pose: Pose): void;
  dispose(): void;
}

// Measured in the displayed 2.8 m T70's coordinate system, clockwise from -Z.
// These offsets describe the illustration, not a manufacturer's specification.
const WHEEL_OFFSETS = [[-.612, -.688], [.612, -.688], [-.612, .903], [.612, .903]] as const;
const halfHeight = .81;

async function loadRapier() {
  const api = await import('@dimforge/rapier3d-compat');
  await api.init();
  return api;
}

// The WASM bindings hold a single instance. Two overlapping init() calls
// can otherwise leave the first world's handles pointing into the second
// instance. Retries, quick route changes and Strict Mode all share this job.
let pending: ReturnType<typeof loadRapier> | undefined;

function yaw(heading: number) {
  return { x: 0, y: -Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
}

export async function createRapierVehicle(initial: Pose,
  offsets: readonly (readonly [number, number])[] = WHEEL_OFFSETS): Promise<RapierVehicle> {
  pending ??= loadRapier().catch(error => {
    pending = undefined;
    throw error;
  });
  const RAPIER = await pending;
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const floor = RAPIER.ColliderDesc.cuboid(FIELD.halfX + 2, 0.5, FIELD.halfZ + 2).setFriction(0).setTranslation(0, -0.5, 0);
  world.createCollider(floor);
  const wallThickness = 0.5;
  const wallY = FIELD.height / 2;
  const walls: [number, number, number, number, number, number][] = [
    [FIELD.halfX + wallThickness / 2, wallY, 0, wallThickness / 2, wallY, FIELD.halfZ + 1],
    [-(FIELD.halfX + wallThickness / 2), wallY, 0, wallThickness / 2, wallY, FIELD.halfZ + 1],
    [0, wallY, FIELD.halfZ + wallThickness / 2, FIELD.halfX + 1, wallY, wallThickness / 2],
    [0, wallY, -(FIELD.halfZ + wallThickness / 2), FIELD.halfX + 1, wallY, wallThickness / 2],
  ];
  for (const [x, y, z, hx, hy, hz] of walls) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z));
  }
  for (const obstacle of FIELD_OBSTACLES) {
    const [minX, minZ, maxX, maxZ] = obstacle.box;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((maxX - minX) / 2, 1.6, (maxZ - minZ) / 2).setTranslation(cx, 1.6, cz),
    );
  }
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(initial.x, halfHeight, initial.z)
    .setRotation(yaw(initial.heading))
    .lockRotations());
  world.createCollider(RAPIER.ColliderDesc.cuboid(.85, halfHeight, 1.4).setDensity(1.2).setFriction(0), body);
  // Prime the broad phase before the very first wheel test.
  world.step();
  let pose = { ...initial };
  let disposed = false;

  function castWheels(): WheelRay[] {
    const cos = Math.cos(pose.heading);
    const sin = Math.sin(pose.heading);
    return offsets.map(([ox, oz]) => {
      const x = pose.x + ox * cos - oz * sin;
      const z = pose.z + ox * sin + oz * cos;
      const ray = new RAPIER.Ray({ x, y: 1.1, z }, { x: 0, y: -1, z: 0 });
      // The ray starts inside the tractor. Its own hull is never the ground.
      const hit = world.castRay(ray, 1.4, true, undefined, undefined, undefined, body);
      if (!hit) return { compression: 0, grounded: false };
      return { compression: 1 - hit.timeOfImpact / 1.4, grounded: hit.timeOfImpact < 1.2 };
    });
  }

  let wheels = castWheels();
  return {
    step(input, dt, opts = {}) {
      if (disposed) throw new Error('Vehicle was released');
      const elapsed = Math.min(Math.max(dt, 0), .05);
      if (!elapsed) return { pose, wheels };
      const drive = wheels.filter(w => w.grounded).length < 2 ? { ...input, throttle: 0 } : input;
      const next = stepVehicle(pose, drive, elapsed, FIELD_PARAMS, opts);
      body.setRotation(yaw(next.heading), true);
      body.setLinvel({ x: (next.x - pose.x) / elapsed, y: 0, z: (next.z - pose.z) / elapsed }, true);
      // Keep the actual frame interval, including at 90/120 Hz. Only divide
      // slow frames into smaller timesteps for contact stability.
      const steps = Math.ceil(elapsed * 60);
      world.timestep = elapsed / steps;
      for (let i = 0; i < steps; i++) world.step();
      const { x, z } = body.translation();
      const travelled = (x - pose.x) * Math.sin(next.heading) - (z - pose.z) * Math.cos(next.heading);
      // A wheel pressed against a wall must not continue accelerating.
      const speed = Math.sign(next.speed) * travelled < Math.abs(next.speed) * elapsed * .08 ? 0 : next.speed;
      pose = { ...next, x, z, speed };
      wheels = castWheels();
      return { pose, wheels };
    },
    setPose(next) {
      if (disposed) throw new Error('Vehicle was released');
      pose = { ...next };
      body.setTranslation({ x: next.x, y: halfHeight, z: next.z }, true);
      body.setRotation(yaw(next.heading), true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      wheels = castWheels();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      world.free();
    },
  };
}

/** One bad frame must not disable the controls or flood the animation loop.
 * Continue from the last valid position, using the existing collision limits. */
export function advanceVehicle(sim: SimState, backend: { current: RapierVehicle | null },
  input: DriveInput, dt: number, options: StepOptions): Pose {
  const previous = sim.tractor;
  let next: Pose | undefined;
  if (backend.current) {
    try {
      const candidate = backend.current.step(input, dt, options).pose;
      if (![candidate.x, candidate.z, candidate.heading, candidate.speed, candidate.steer].every(Number.isFinite)) {
        throw new Error('Invalid vehicle position');
      }
      next = candidate;
    } catch {
      const failed = backend.current;
      backend.current = null;
      sim.rapierReady = false;
      try { failed.dispose(); } catch { /* The instance may already be invalid. */ }
    }
  }
  next ??= resolveCollision(stepVehicle(previous, input, dt, FIELD_PARAMS, options), previous, TRACTOR_RADIUS);
  sim.tractor = next;
  sim.wheelTravel += (next.x - previous.x) * Math.sin(next.heading) - (next.z - previous.z) * Math.cos(next.heading);
  return next;
}
