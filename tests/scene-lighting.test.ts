import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Scene, Texture } from 'three';
import { installSceneLighting } from '../src/lib/scene-lighting';
import { viewerLighting } from '../src/lib/viewer-lighting';

function draw(scene: Scene, paint: MeshStandardMaterial, original: Texture) {
  const uniforms = { dfgLUT: { value: null as Texture | null } };
  scene.onBeforeRender(...[] as unknown as Parameters<typeof scene.onBeforeRender>);
  paint.onBeforeCompile({ uniforms } as Parameters<typeof paint.onBeforeCompile>[0], null!);
  uniforms.dfgLUT.value = original;
  return uniforms.dfgLUT.value;
}

test('each field and campus owns a lookup texture, including late additions, without replacing shaders', () => {
  const shared = new Texture();
  const first = new Scene(), second = new Scene();
  const end = installSceneLighting(first);
  const endSecond = installSceneLighting(second);
  const soil = new MeshStandardMaterial(), tree = new MeshStandardMaterial(), panel = new MeshBasicMaterial();
  const plain = panel.onBeforeCompile;
  const metal = new MeshStandardMaterial();
  let runs = 0;
  const compile = () => { runs++; };
  soil.onBeforeCompile = compile;
  const keys = [soil.customProgramCacheKey(), tree.customProgramCacheKey()];
  assert.notEqual(keys[0], keys[1]);
  first.add(new Mesh(new BoxGeometry(), [soil, panel]));
  second.add(new Mesh(new BoxGeometry(), metal));
  const own = draw(first, soil, shared);
  const other = draw(second, metal, shared);
  assert.ok(own && other);
  assert.notEqual(own, shared);
  assert.notEqual(other, own);
  assert.equal(shared.source, own.source);
  assert.equal(runs, 1);
  assert.equal(panel.onBeforeCompile, plain);
  first.add(new Mesh(new BoxGeometry(), tree));
  assert.equal(draw(first, tree, shared), own);
  assert.deepEqual([soil.customProgramCacheKey(), tree.customProgramCacheKey()], keys);
  let freed = 0;
  own.addEventListener('dispose', () => freed++);
  end();
  assert.equal(freed, 1);
  assert.equal(soil.onBeforeCompile, compile);
  assert.equal(draw(second, metal, shared), other);
  endSecond();
});

test('existing part lighting keeps its own texture, even after the scene unmounts', () => {
  const scene = new Scene(), shared = new Texture(), paint = new MeshStandardMaterial();
  const local = viewerLighting();
  paint.onBeforeCompile = local.bind;
  scene.add(new Mesh(new BoxGeometry(), paint));
  const release = installSceneLighting(scene);
  const own = draw(scene, paint, shared);
  let disposed = false;
  own.addEventListener('dispose', () => { disposed = true; });
  release();
  assert.equal(disposed, false);
  assert.equal(draw(scene, paint, shared), own);
  local.dispose();
  assert.equal(disposed, true);
});
