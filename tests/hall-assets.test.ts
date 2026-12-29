import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { Box3, DataTexture, Mesh, PerspectiveCamera, Spherical, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { assemblyLabel, assemblies, exhibit, exhibitPath, hallAssets, isDevice, matchingEquipment, modelQuery,
  type CameraView, type DeviceId } from '../src/features/campus-equipment/inspection';
import { cameraDirection, fitPerspective, glideView, type VertexGroup } from '../src/features/campus-equipment/camera-fit';
import { exhibitDimensions } from '../src/features/campus-equipment/exhibit-dimensions';
import { HALL_EXAMPLE_DEVICES } from '../src/features/campus-equipment/hall-example-data';
import { attachInspectionOrbit } from '../src/features/campus-equipment/inspection-resources';
import { viewerLighting } from '../src/lib/viewer-lighting';

test('leaving the gallery releases the original keyboard target, even mid-Control or after detachment', () => {
  const root = new EventTarget();
  const other = () => {};
  root.addEventListener('keydown', other, { capture: true });
  for (const held of [false, true]) {
    for (const detached of [false, true]) {
      let connected = true;
      const canvas = Object.assign(new EventTarget(), {
        style: {}, ownerDocument: root, getRootNode: (): EventTarget => connected ? root : canvas,
      });
      const orbit = attachInspectionOrbit(new PerspectiveCamera(), canvas as unknown as HTMLCanvasElement);
      if (held) root.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Control' }));
      if (detached) connected = false;
      orbit.dispose();
      assert.deepEqual(getEventListeners(root, 'keydown'), [other]);
      assert.deepEqual(getEventListeners(root, 'keyup'), []);
      for (const type of ['pointerdown', 'pointercancel', 'wheel', 'contextmenu']) {
        assert.deepEqual(getEventListeners(canvas, type), []);
      }
    }
  }
});

test('the specular lookup shares pixel data but has separate lifetimes for concurrent renderers', () => {
  const shared = new DataTexture(new Uint8Array([45, 90, 180, 255]), 1, 1);
  const left = viewerLighting(), right = viewerLighting();
  const first = { uniforms: { dfgLUT: { value: shared } } };
  const second = { uniforms: { dfgLUT: { value: shared } } };
  const sibling = { uniforms: { dfgLUT: { value: shared } } };
  const basic = { uniforms: {} };
  left.bind(first);
  left.bind(sibling);
  left.bind(basic);
  right.bind(second);
  const texture = first.uniforms.dfgLUT.value;
  assert.notEqual(texture, shared);
  assert.notEqual(texture, second.uniforms.dfgLUT.value);
  assert.equal(texture, sibling.uniforms.dfgLUT.value);
  assert.equal(texture.source, shared.source);
  assert.deepEqual(basic.uniforms, {});
  const released: string[] = [];
  for (const item of [shared, texture, second.uniforms.dfgLUT.value]) {
    item.addEventListener('dispose', () => released.push(item.uuid));
  }
  first.uniforms.dfgLUT.value = shared;
  assert.equal(first.uniforms.dfgLUT.value, texture);
  left.dispose();
  left.dispose();
  assert.deepEqual(released, [texture.uuid]);
  const other = second.uniforms.dfgLUT.value;
  assert.equal(other.source, shared.source);
  right.dispose();
  assert.deepEqual(released, [texture.uuid, other.uuid]);
});

const near = (a: number, b: number, tolerance = .0001) => assert.ok(Math.abs(a - b) <= tolerance, a + ' vs ' + b);
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 12);
const read = (id: DeviceId, kind: 'glb' | 'webp') => readFile(new URL('../public/' + exhibitPath(id, kind), import.meta.url));

function pointsIn(node: Object3D) {
  const points: number[] = [];
  let triangles = 0;
  node.traverse(obj => {
    if (!(obj instanceof Mesh)) return;
    const { position, normal } = obj.geometry.attributes;
    assert.equal(position.count, normal.count);
    assert.equal(obj.geometry.index.count % 3, 0);
    triangles += obj.geometry.index.count / 3;
    const v = new Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(obj.matrixWorld);
      points.push(v.x, v.y, v.z);
      const n = v.fromBufferAttribute(normal, i).length();
      if (n < .99 || n > 1.01 || !Number.isFinite(n)) assert.fail('invalid surface normal in ' + node.name);
    }
  });
  assert.ok(points.length && points.every(Number.isFinite));
  return { triangles, xyz: Float32Array.from(points) };
}

function insideViewport(id: DeviceId, groups: VertexGroup[], aspect: number, view: CameraView) {
  const pose = fitPerspective(groups, cameraDirection(view, id), aspect, 34);
  const camera = new PerspectiveCamera(34, aspect, .01, 80);
  camera.position.setFromSpherical(pose.orbit).add(pose.target);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  const v = new Vector3();
  let span = 0;
  for (const { xyz, shift } of groups) {
    for (let i = 0; i < xyz.length; i += 3) {
      v.fromArray(xyz, i).add(shift).project(camera);
      span = Math.max(span, Math.abs(v.x), Math.abs(v.y));
      if (!(Math.abs(v.z) < 1)) assert.fail('vertex clipped by depth plane');
    }
  }
  near(span, .86);
}

test('twelve curated exhibits each have a real local poster, decodable model and addressable assembly meshes', async () => {
  const ids = HALL_EXAMPLE_DEVICES.map(e => e.id);
  assert.deepEqual(Object.keys(hallAssets).sort(), ids.slice().sort());
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const id of ids) {
    assert.ok(isDevice(id));
    const { assemblies: names, model, poster, triangles } = hallAssets[id];
    const image = await read(id, 'webp');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.equal(digest(image), poster);
    const bytes = await read(id, 'glb');
    assert.equal(digest(bytes), model);
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
    scene.updateMatrixWorld(true);
    assert.deepEqual(scene.children.map(c => c.userData.assembly), names);
    const box = new Box3().setFromObject(scene, true);
    const size = box.getSize(new Vector3());
    near(box.min.y, 0);
    const scale = 3 / Math.max(size.x, size.y, size.z);
    const parts = scene.children.map(node => {
      assert.equal(node.name, node.userData.assembly);
      for (const zh of [true, false]) assert.ok(assemblyLabel(node.name, zh, id).every(s => s.length));
      const { xyz, triangles: count } = pointsIn(node);
      for (let i = 0; i < xyz.length; i++) xyz[i] *= scale;
      return { xyz, count, shift: new Vector3(...assemblies[node.name].offset).multiplyScalar(3) };
    });
    assert.equal(parts.reduce((sum, p) => sum + p.count, 0), triangles);
    insideViewport(id, parts, .69, 'angle');
    insideViewport(id, parts.map(p => ({ ...p, shift: new Vector3() })), 1.73, 'side');
    const bounds = (name: string) => new Box3().setFromObject(scene.getObjectByName(name)!, true);
    for (const m of exhibitDimensions[id]?.measurements ?? []) {
      const distance = new Vector3(...m.from).distanceTo(new Vector3(...m.to));
      near(distance, m.mm / 1000);
      if (m.part) assert.ok(scene.getObjectByName(m.part), id + ' · ' + m.part);
      if (m.key === 'length') near(distance, size.z);
      if (m.key === 'width') near(distance, size.x);
      if (m.key === 'height') near(distance, size.y);
      if (m.key === 'wheelbase') {
        near(m.from[2], bounds('rear').getCenter(new Vector3()).z);
        near(m.to[2], bounds('front').getCenter(new Vector3()).z);
      }
      const ruler = { xyz: Float32Array.from([...m.from, ...m.to], x => x * scale), shift: new Vector3() };
      insideViewport(id, [...parts.map(p => ({ ...p, shift: new Vector3() })), ruler], .64, m.view);
    }
    const tractors = { a1: [2.75, 5.43, 3.13, 2.928], a3: [2.73, 5.71, 3.2, 2.975], b2: [2.3, 5.4, 3.2, 2.74] };
    if (id === 'a1' || id === 'a3' || id === 'b2') {
      const [width, length, height, distance] = tractors[id];
      near(size.x, width); near(size.z, length); near(size.y, height);
      near(bounds('front').min.y, 0); near(bounds('rear').min.y, 0);
      near(bounds('front').getCenter(new Vector3()).z - bounds('rear').getCenter(new Vector3()).z, distance);
      assert.equal(exhibitDimensions[id]?.measurements.length, 4);
    }
    if (id === 'a2') {
      // MR47 G4 in OMAL249104. The H1 tractor has a different wheelbase.
      near(size.x, 2.806); near(size.z, 5.58); near(size.y, 3.05);
      near(bounds('cab').max.y, 3.05);
      near(bounds('front').min.y, 0); near(bounds('rear').min.y, 0);
      near(bounds('front').getCenter(new Vector3()).z - bounds('rear').getCenter(new Vector3()).z, 2.8);
      near(bounds('frontHitch').max.z, box.max.z);
      assert.ok(!names.includes('ballast'));
    }
    if (id === 'c1') { near(size.x, 2.42); near(size.z, 5.19); near(size.y, 2.8); assert.ok(names.includes('tracks')); }
    if (id === 'c3') { near(size.x, 3.08); near(size.z, 6.8); near(size.y, 3.44); }
    if (id === 'd1') {
      near(size.x, 3.295); near(size.z, 2.87); near(size.y, .9);
      // Blade tips do not define wheelbase. Use the centres of the
      // four metal rotor caps rather than any of the oriented blades.
      const caps = new Map<string, Box3>();
      scene.getObjectByName('rotor')!.traverse(obj => {
        if (!(obj instanceof Mesh) || obj.material.name !== 'steel') return;
        const vertices = obj.geometry.getAttribute('position');
        const v = new Vector3();
        for (let i = 0; i < vertices.count; i++) {
          v.fromBufferAttribute(vertices, i).applyMatrix4(obj.matrixWorld);
          const quadrant = Math.sign(v.x) + '/' + Math.sign(v.z);
          if (!caps.has(quadrant)) caps.set(quadrant, new Box3());
          caps.get(quadrant)!.expandByPoint(v);
        }
      });
      assert.equal(caps.size, 4);
      const a = caps.get('1/1')!.getCenter(new Vector3()), b = caps.get('-1/-1')!.getCenter(new Vector3());
      near(Math.hypot(a.x - b.x, a.z - b.z), 2.27);
    }
    if (id === 'c2') {
      const rotor = bounds('threshing').getSize(new Vector3());
      near(rotor.z, 3.124); near(rotor.y, .762); near(rotor.x, .762);
      near(bounds('knife').getSize(new Vector3()).x, 10.668);
      near(bounds('feeder').getSize(new Vector3()).x, 1.397);
      near(bounds('front').min.y, 0); near(bounds('rear').min.y, 0);
    }
    if (id === 'b1') {
      near(bounds('wheel').max.y, .9);
      near(bounds('wheel').min.y, 0);
      assert.ok(scene.getObjectByName('drive'));
    }
    if (id === 'd2') {
      const panel = pointsIn(scene.getObjectByName('display')!).xyz;
      const local = new Box3();
      for (let i = 0; i < panel.length; i += 3) {
        local.expandByPoint(new Vector3().fromArray(panel, i).applyAxisAngle(new Vector3(1, 0, 0), .14));
      }
      const dims = local.getSize(new Vector3());
      near(dims.x, .275); near(dims.y, .18); near(dims.z, .04);
      near(bounds('receiver').getSize(new Vector3()).x, .162);
      near(bounds('receiver').getSize(new Vector3()).y, .0645);
    }
    if (id === 'd3') {
      near(bounds('frame').min.y, .13);
      for (const name of ['front', 'rear']) {
        near(bounds(name).min.y, 0); near(bounds(name).max.y, .336);
        near(bounds(name).getSize(new Vector3()).z, .336);
      }
    }
    if (id === 'b1' || id === 'b3') {
      // The 24 separate rubber contact bands retain their row spacing.
      const xs: number[] = [];
      scene.getObjectByName('press')!.traverse(obj => {
        if (obj instanceof Mesh && obj.material.name === 'rubber') {
          const vertices = obj.geometry.getAttribute('position');
          for (let i = 0; i < vertices.count; i++) xs.push(vertices.getX(i));
        }
      });
      xs.sort((a, b) => a - b);
      const faces = xs.filter((val, i) => !i || val - xs[i - 1] > .001);
      assert.equal(faces.length, 48);
      near(bounds('press').min.y, 0);
      const spacing = id === 'b1' ? .15 : .508;
      for (let i = 2; i < faces.length; i += 2) near(faces[i] - faces[i - 2], spacing);
      for (let i = 0; i < faces.length; i += 2) near(faces[i + 1] - faces[i], .103);
    }
  }
});

test('zone and ID lookup, NFKC model filtering and handbook scope follow the same twelve exhibits', () => {
  assert.equal(exhibit('A')?.id, 'a1');
  assert.equal(exhibit('z1'), undefined);
  assert.equal(exhibit('__proto__'), undefined);
  assert.deepEqual(matchingEquipment('all', '６ｍ2104').map(m => m.id), ['a2']);
  assert.deepEqual(matchingEquipment('A', 'P7000').map(m => m.id), ['a3']);
  assert.deepEqual(matchingEquipment('A', 'P2404 7v').map(m => m.id), ['a3']);
  assert.deepEqual(matchingEquipment('B', 'Ｍ２００４５ＲＰ').map(m => m.id), ['b2']);
  assert.equal(matchingEquipment('all', 'M2004-6W').length, 0);
  for (const [query, id] of [['FJD AT2', 'd2'], ['A300', 'd3'], ['1795', 'b3'], ['新明', 'b1']])
    assert.deepEqual(matchingEquipment('all', query).map(m => m.id), [id]);
  assert.equal(modelQuery(exhibit('a3')!), 'P2404-7V');
  assert.equal(modelQuery(exhibit('b2')!), 'M2004-5RP');
  assert.deepEqual(matchingEquipment('C', 'Kubota').map(m => m.id), ['c1']);
  assert.equal(matchingEquipment('B', 'Kubota').length, 0);
  for (const [id, query] of [['a2', '6M-2104'], ['b1', '2BF-24'], ['b3', '播种机'], ['c1', 'PRO688Q'], ['d2', '导航']])
    assert.equal(modelQuery(exhibit(id)!), query);
});

test('camera presets go the short way around the rear and finish precisely on target', () => {
  const from = { target: new Vector3(), orbit: new Spherical(2, 1, Math.PI - .2) };
  const to = { target: new Vector3(1, 0, 0), orbit: new Spherical(4, 1, .2 - Math.PI) };
  const mid = glideView(from, to, .5);
  near(mid.orbit.theta, Math.PI);
  near(mid.orbit.radius, 3);
  near(mid.target.x, .5);
  const final = glideView(from, to, 1);
  near(final.target.distanceTo(to.target), 0);
  near(new Vector3().setFromSpherical(final.orbit).distanceTo(new Vector3().setFromSpherical(to.orbit)), 0);
});
