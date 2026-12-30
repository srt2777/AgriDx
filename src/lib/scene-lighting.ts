import { Material, type Mesh, type MeshStandardMaterial, type Object3D, type Scene } from 'three';
import { viewerLighting } from './viewer-lighting';

/** A field or hall owns the materials in its scene. Ground, foliage and
 * buildings also use Three's shared BRDF texture. Guard them before their
 * first draw, including materials attached later by a lazy component. */
export function installSceneLighting(scene: Scene) {
  const lighting = viewerLighting();
  type Compile = Material['onBeforeCompile'];
  type Binding = { wrapped: Compile; restore(): void };
  const bindings = new WeakMap<Material, Binding>();
  function prepare(paint: Material) {
    if (!(paint as MeshStandardMaterial).isMeshStandardMaterial) return;
    const previous = bindings.get(paint);
    if (previous?.wrapped === paint.onBeforeCompile) return;
    previous?.restore();
    const compile = paint.onBeforeCompile;
    const programKey = paint.customProgramCacheKey;
    const wrapped: Compile = function(this: Material, shader, renderer) {
      compile.call(this, shader, renderer);
      lighting.bind(shader);
    };
    // Three uses the callback source to tell different shader variants
    // apart. Wrapping the grass and the vehicle must not merge their keys.
    const key = programKey === Material.prototype.customProgramCacheKey ? () => compile.toString() : programKey;
    paint.onBeforeCompile = wrapped;
    paint.customProgramCacheKey = key;
    bindings.set(paint, { wrapped, restore() {
      if (paint.onBeforeCompile === wrapped) paint.onBeforeCompile = compile;
      if (paint.customProgramCacheKey === key) paint.customProgramCacheKey = programKey;
    } });
  }
  function visit(object: Object3D) {
    const paint = (object as Mesh).material;
    if (Array.isArray(paint)) paint.forEach(prepare);
    else if (paint) prepare(paint);
  }
  const original = scene.onBeforeRender;
  const before: typeof original = function(this: Scene, ...args) {
    original.apply(this, args);
    scene.traverseVisible(visit);
  };
  scene.onBeforeRender = before;
  return () => {
    if (scene.onBeforeRender === before) scene.onBeforeRender = original;
    const restore = (paint: Material) => bindings.get(paint)?.restore();
    scene.traverse(object => {
      const paint = (object as Mesh).material;
      if (Array.isArray(paint)) paint.forEach(restore);
      else if (paint) restore(paint);
    });
    lighting.dispose();
  };
}
