import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Mesh, PerspectiveCamera, Vector3 } from 'three';
import { fitPerspective, type VertexGroup } from '../src/features/campus-equipment/camera-fit';
import { frameSection } from '../src/features/sections/frame';
import { assemble, type Solid } from '../src/features/sections/geometry/solid';
import { recipes } from '../src/features/sections/geometry/recipes';
import { surfaceAnchor } from '../src/features/sections/anchor';
import { captionPosition } from '../src/features/sections/marker';

// Deliberately slow reference implementation: include every vertex of
// every visible material, with the complete global transform applied.
function allVertices(
  solid: Solid, direction: Vector3, camera: PerspectiveCamera, viewport: { width: number; height: number }, running = false,
) {
  const groups: VertexGroup[] = [];
  const point = new Vector3(), shift = new Vector3();
  solid.model.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    const attribute = node.geometry.getAttribute('position');
    const xyz = new Float32Array(attribute.count * 3);
    for (let i = 0; i < attribute.count; i++) {
      point.fromBufferAttribute(attribute, i).applyMatrix4(node.matrixWorld).toArray(xyz, i * 3);
    }
    groups.push({ xyz, shift });
  });
  if (!groups.length) throw new Error('Empty section');
  // Keep the model clear of the photo and orbit controls. On narrow
  // screens the four orbit buttons sit above the scene in a single row.
  const { width, height } = viewport;
  const stacked = width < 500;
  const x = stacked ? .89 : Math.min(.86, 1 - 118 / width);
  const y = Math.min(.845, 1 - (stacked ? 104 : 120) / height);
  const margin = running ? .9 : 1;
  return fitPerspective(groups, direction, camera.aspect, camera.fov,
    Math.max(.45, x * margin), Math.max(.42, y * margin));
}

test('sliding, moving and isolating a part give the same fit as projecting every vertex', () => {
  const viewports = [{ width: 298, height: 288 }, { width: 859, height: 498 }];
  for (const [section, piece] of [['engine', 'rods'], ['fastener', 'thread'], ['battery', 'monitor']] as const) {
    for (const cut of [false, true]) {
      const solid = assemble(recipes[section], cut);
      for (const viewport of viewports) {
        const camera = new PerspectiveCamera(26, viewport.width / viewport.height, .005, 185);
        for (const [i, fraction] of [.13, .42, .716, .999, .46, 0].entries()) {
          const direction = i < 4 ? new Vector3(.55, .43, 1) : new Vector3(-1.3, .42, -.17);
          const running = i === 3 || i === 4;
          solid.pose(fraction, i < 2 ? .43 : i * .633, i > 3 ? piece : null);
          const actual = frameSection(solid, direction, camera, viewport, running);
          const exact = allVertices(solid, direction, camera, viewport, running);
          assert.ok(actual.target.distanceTo(exact.target) < 2e-6, section + ' target');
          assert.ok(Math.abs(actual.orbit.radius - exact.orbit.radius) < 3e-6, section + ' radius');
          assert.ok(Math.abs(actual.orbit.theta - exact.orbit.theta) < 1e-8);
        }
      }
    }
  }
});

test('a pin belongs to one physical mesh even for hollow, moving or widely spaced pieces', () => {
  const camera = new PerspectiveCamera();
  camera.position.set(4, 6, 9);
  const battery = assemble(recipes.battery, true);
  const board = surfaceAnchor(battery.pieces.get('monitor')!, camera)!;
  const world = board.mesh.localToWorld(board.local.clone());
  assert.ok(world.x > 1.4 && world.y > .36 && Math.abs(world.z) < .16, 'on the monitoring board, not in the cell gap');
  const wheel = assemble(recipes.wheel, true);
  const headOn = new PerspectiveCamera();
  headOn.position.set(8, 0, 0);
  for (const part of wheel.pieces.values()) {
    const pin = surfaceAnchor(part, headOn)!;
    assert.equal(pin.mesh.userData.piece, part.spec.id);
    assert.ok(pin.local.toArray().every(Number.isFinite));
  }
  const crank = assemble(recipes.engine, true);
  const pistons = crank.pieces.get('pistons')!;
  const pin = surfaceAnchor(pistons, camera)!;
  assert.equal(pin.mesh.userData.piece, 'pistons');
  const before = pin.mesh.localToWorld(pin.local.clone());
  crank.pose(.65, 1.53);
  const after = pin.mesh.localToWorld(pin.local.clone());
  assert.ok(after.distanceTo(before) > .25);
  assert.ok(pin.mesh.worldToLocal(after).distanceTo(pin.local) < 1e-6);
});

test('pin captions avoid the toolbar, zoom controls and photo action as a part moves', () => {
  const fuse = captionPosition({ x: 222, y: 83, width: 346, height: 288 }, 113, 38);
  assert.equal(fuse.above, false);
  for (const [width, height] of [[268, 288], [346, 288], [570, 365], [844, 561]]) {
    for (const [w, h] of [[95, 37], [121, 75]]) {
      let previous: boolean | undefined;
      let flips = 0;
      for (let x = 5; x < width; x += 3) {
        const y = x * height / width;
        const spot = captionPosition({ x, y, width, height }, w, h, previous);
        if (previous !== undefined && spot.above !== previous) flips++;
        previous = spot.above;
        assert.ok(spot.x + x >= 6 && spot.x + x + w <= width - (width >= 500 ? 64 : 6));
        assert.ok(spot.y + y >= (width >= 500 ? 62 : 52));
        assert.ok(spot.y + y + h <= height - (width >= 500 ? 61 : 49));
        assert.ok(spot.y + h <= -12 || spot.y >= 12);
      }
      assert.ok(flips <= 1);
    }
  }
});
