import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import type { OrbitControls } from 'three-stdlib';
import { glideView, type CameraPose } from '@/lib/glide-view';
import { fitPerspective } from '@/features/campus-equipment/camera-fit';
import type { TractorComponent } from './tractor-model-info';
import { getComponentBounds, getComponentMeshes } from './tractor-component-utils';
import { TRACTOR_VIEWS, type TractorView } from './tractor-view-config';

/** Project the assembled or separated geometry into the requested view.
 * Imported meshes use box corners to cap CPU work for arbitrary local files. */
function vertices(model: THREE.Object3D, component: TractorComponent, original: boolean) {
  if (!original) {
    const { min, max } = getComponentBounds(model, 'all');
    const xyz = new Float32Array(24);
    for (let i = 0; i < 8; i++) xyz.set([i & 1 ? min.x : max.x, i & 2 ? min.y : max.y, i & 4 ? min.z : max.z], i * 3);
    return [{ xyz, shift: new THREE.Vector3() }];
  }
  model.updateWorldMatrix(true, true);
  const point = new THREE.Vector3();
  return getComponentMeshes(model, component).map(mesh => {
    const pos = mesh.geometry.getAttribute('position');
    const xyz = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray(xyz, 3 * i);
    return { xyz, shift: new THREE.Vector3() };
  });
}

export default function TractorFraming({ model, component, view, request, layoutRevision, original }: {
  model: THREE.Object3D | null;
  component: TractorComponent;
  view: TractorView;
  request: number;
  layoutRevision: number;
  original: boolean;
}) {
  const { camera, controls, size, invalidate } = useThree();
  const reduced = useReducedMotion();
  const framed = useRef<THREE.Object3D | null>(null);
  const motion = useRef<{ from: CameraPose; to: CameraPose; time: number } | null>(null);
  useLayoutEffect(() => {
    if (!model || !(camera instanceof THREE.PerspectiveCamera) || !controls || !size.width || !size.height) return;
    const orbit = controls as OrbitControls;
    const direction = new THREE.Vector3(...TRACTOR_VIEWS.find(item => item.id === view)!.direction).normalize();
    if (!original && view !== 'top') direction.x *= -1;
    const whole = getComponentBounds(model, 'all');
    if (whole.isEmpty()) return;
    const data = vertices(model, component, original);
    const goal = fitPerspective(data, direction, size.width / size.height, camera.fov, component === 'all' ? .845 : .74);
    const from = { target: orbit.target.clone(), orbit: new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)) };
    if (!Number.isFinite(goal.orbit.radius)) return;
    orbit.minDistance = Math.max(.1, goal.orbit.radius * .14);
    orbit.maxDistance = Math.max(whole.getSize(new THREE.Vector3()).length() * 5.5, goal.orbit.radius * 1.8);
    motion.current = { from, to: goal, time: reduced || framed.current !== model ? 1 : 0 };
    framed.current = model;
    const stop = () => { motion.current = null; };
    orbit.addEventListener('start', stop);
    invalidate();
    return () => { stop(); orbit.removeEventListener('start', stop); };
  }, [camera, controls, model, component, view, request, layoutRevision, size.width, size.height, invalidate, original, reduced]);
  useFrame((state, dt) => {
    const go = motion.current;
    if (!go || !controls) return;
    go.time = Math.min(1, go.time + Math.min(.1, dt) / .52);
    const pose = glideView(go.from, go.to, go.time);
    const orbit = controls as OrbitControls;
    camera.position.setFromSpherical(pose.orbit).add(pose.target);
    orbit.target.copy(pose.target);
    camera.lookAt(orbit.target);
    if (go.time === 1) motion.current = null;
    state.invalidate();
  }, -.5);
  return null;
}
