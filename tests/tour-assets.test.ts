import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Box3, Group, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import asset from '../shared/tour-asset.json' with { type: 'json' };
import { hallAssets } from '../shared/equipment-reference';
import { dieselModelVersion } from '../src/components/parts-tractor/parts-catalog';
import { decodeStudioModel } from '../src/lib/studio-model';
import { equipmentCamera, exhibitForDevice, standHeading } from '../src/features/campus-equipment/campus-layout';
import { initialDriveState, parkedCamera } from '../src/pages/ExhibitionPage/world-navigation';
import { standDetail } from '../src/features/campus-equipment/stand-detail';
import { attachFootprint, decodeTour } from '../src/features/campus-equipment/tour-models';

test('园区与展厅、柴油机共用来源，缩略网格落在展台上，卸载释放共享资源', async () => {
  const bytes = await readFile(new URL('../public/models/campus/tour.glb', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 12), asset.model);
  const { models, dispose } = await decodeTour(new Uint8Array(bytes).buffer);
  const sources = new Map(Object.entries(hallAssets).map(([id, item]) => [id, item.model]));
  sources.set('diesel', dieselModelVersion);
  assert.deepEqual([...models.keys()].sort(), [...sources.keys()].sort());
  let triangles = 0, meshes = 0, freed = 0, finishes = 0;
  const point = new Vector3();
  const pose = new Group();
  pose.position.set(-4.5, .12, -9.2);
  pose.rotation.y = .5;
  const paints = new Set();
  for (const [key, object] of models) {
    assert.equal(object.userData.source, sources.get(key), 'Stale model for ' + key + ', rebuild pack-tour.mjs');
    const bounds = new Box3().setFromObject(object, true);
    assert.ok(bounds.max.y > .4 && bounds.max.y < 1.46);
    assert.ok(Math.abs(bounds.min.y) < .005, key);
    assert.equal(!!object.getObjectByName('reel'), key.startsWith('c'));
    let radius = 0;
    object.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return;
      const { position, color, normal } = mesh.geometry.attributes;
      assert.equal(color.count, position.count);
      assert.ok(mesh.material.vertexColors && position.normalized && normal.normalized && color.normalized);
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        radius = Math.max(radius, Math.hypot(point.x, point.z));
        assert.ok(Math.abs(point.fromBufferAttribute(normal, i).length() - 1) < .015);
      }
      if (!paints.has(mesh.material)) {
        paints.add(mesh.material);
        mesh.material.addEventListener('dispose', () => finishes++);
      }
      mesh.geometry.addEventListener('dispose', () => freed++);
      meshes++;
      triangles += mesh.geometry.getIndex()!.count / 3;
    });
    assert.ok(radius > .65 && radius < 1.245, key);
    pose.add(object);
  }
  assert.ok(triangles < 265000);
  assert.ok(meshes <= 55);
  const tractor = models.get('a2')!;
  const before = tractor.children.length;
  const release = attachFootprint(tractor);
  assert.equal(tractor.children.length, before + 1);
  const footprint = tractor.children[before] as Mesh;
  assert.ok(footprint.material.map.image.data.some((a: number) => a > 128));
  release();
  assert.equal(tractor.children.length, before);
  dispose();
  dispose();
  assert.equal(freed, meshes);
  assert.equal(finishes, paints.size);
  assert.equal(finishes, 3);
});

test('只精化当前展台，整机位置、接地点和拨禾轮轴线不跳变', async () => {
  const load = async (id: string) =>
    new Uint8Array(await readFile(new URL(id === 'diesel' ? '../public/models/tractor-parts/tractor_parts.glb'
      : '../public/models/campus/' + id + '.glb', import.meta.url))).buffer;
  const { models, dispose } = await decodeTour(await load('tour'));
  try {
    for (const [key, stand] of models) {
      const before = new Box3().setFromObject(stand, true);
      const { scene } = await decodeStudioModel(await load(key));
      const reel = stand.getObjectByName('reel');
      const model = standDetail(stand, scene);
      const after = new Box3().setFromObject(model.detail, true);
      for (const corner of ['min', 'max'] as const) {
        assert.ok(before[corner].distanceTo(after[corner]) < .026, key + ' ' + corner);
      }
      assert.ok(Math.abs(after.min.y) < .00001, key + ' floor');
      // Compare the real silhouette rather than the enclosing rectangle,
      // whose empty corners would exaggerate the width of a towed implement.
      const parked = initialDriveState();
      const [x, y, z] = key === 'diesel' ? [parked.x, 0, parked.z] : exhibitForDevice(key)!.position;
      model.detail.position.set(x, y, z);
      model.detail.rotation.y = key === 'diesel' ? parked.heading + Math.PI : standHeading(x, z);
      model.detail.updateMatrixWorld(true);
      for (const [width, height] of [[320, 544], [390, 230], [512, 512], [652, 600], [774, 586], [1110, 560]]) {
        const camera = new PerspectiveCamera(35, width / height, .1, 150);
        const pose = key === 'diesel' ? parkedCamera(parked, camera.aspect, width < 650) : equipmentCamera(key, width < 650, camera.aspect)!;
        camera.position.set(...pose.position);
        camera.lookAt(...pose.look);
        camera.updateMatrixWorld();
        const projected = new Box3(), point = new Vector3();
        const clip = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        model.detail.traverse(mesh => {
          if (!(mesh instanceof Mesh)) return;
          const screen = new Matrix4().multiplyMatrices(clip, mesh.matrixWorld);
          const position = mesh.geometry.getAttribute('position');
          for (let i = 0; i < position.count; i++) {
            projected.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(screen));
          }
        });
        const { min, max } = projected;
        assert.ok(min.x > -.92 && max.x < .92 && max.y < .85, key + ' framing ' + width);
        assert.ok(min.y > -.7, key + ' lower edge ' + width + ' ' + min.y);
      }
      const pivot = model.detail.getObjectByName('reel');
      assert.equal(Boolean(pivot), Boolean(reel));
      if (pivot && reel) {
        assert.ok(pivot.position.distanceTo(reel.position) < 1e-6);
        pivot.rotation.x = .78;
      }
      let meshes = 0, freed = 0;
      model.detail.traverse(mesh => {
        if (!(mesh instanceof Mesh)) return;
        meshes++;
        mesh.geometry.addEventListener('dispose', () => freed++);
      });
      model.dispose();
      if (reel) assert.equal(reel.rotation.x, .78);
      assert.ok(meshes > 0);
      assert.equal(freed, meshes);
    }
  } finally {
    dispose();
  }
});
