import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { N8AOPostPass } from 'n8ao';
import { FieldFocus } from '../src/pages/ShowroomPage/field-focus';
import { bindFieldOcclusion } from '../src/pages/ShowroomPage/field-occlusion';

test('高画质的玻璃与降采样阴影不会把旧画布挂在共享几何上', () => {
  const pass = new N8AOPostPass(new Scene(), new PerspectiveCamera(), 8, 8);
  const release = bindFieldOcclusion(pass);
  assert.ok(release);
  // The glass and depth buffers do not exist yet when the ref attaches.
  pass.configuration.halfRes = true;
  pass.configuration.transparencyAware = true;
  const geometry = pass.copyQuad._mesh.geometry;
  let listeners = 0;
  const releaseRenderer = () => {
    geometry.removeEventListener('dispose', releaseRenderer);
    listeners++;
  };
  geometry.addEventListener('dispose', releaseRenderer);
  const materials = [pass.depthCopyPass, pass.depthDownsampleQuad, pass.effectShaderQuad].map(quad => quad.material);
  let disposed = 0;
  for (const material of materials) material.addEventListener('dispose', () => disposed++);
  release();
  pass.dispose();
  assert.equal(listeners, 1);
  assert.equal(disposed, materials.length);
});

test('绕车时的远景虚化跟随镜头，切回驾驶后恢复清晰远景', () => {
  const lens = new FieldFocus();
  const edge = lens.uniforms.get('focusEdge')!;
  for (const distance of [2, 4.2, 9, 12.3]) {
    lens.focus(distance);
    assert.ok(edge.value > distance + 1.8);
    assert.ok(edge.value < distance + 2);
  }
  lens.focus(null);
  assert.equal(edge.value, 0);
  lens.dispose();
});
