import { useReducedMotion } from 'framer-motion';
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { useStudioModel } from '@/hooks/useStudioModel';
import { SkeletonUtils } from 'three-stdlib';
import * as THREE from 'three';

import { viewerLighting } from '@/lib/viewer-lighting';
import { finishSurface } from '@/lib/studio-finish';
import { partLabels, type LabelPoint } from '@/lib/part-labels';
import { finishT70Paint, partsFootprint } from './parts-tractor/studio-rendering';
import { dieselSystems, organizeDiesel, systemAnchor } from './tractor-systems';
import { HONGHU_T70_PARTS_URL, TRACTOR_MODEL_URL, type TractorComponent } from './tractor-model-info';

import { getComponentOwner, isTractorComponent } from './tractor-component-utils';
import { partOpacity, type StudioPresentation } from './studio-schematic';

interface TractorModelProps {
  modelUrl?: string;
  onLoaded?: (object: THREE.Object3D) => void;
  component?: TractorComponent;
  exploded?: boolean;
  interactive?: boolean;
  labels?: RefObject<HTMLDivElement | null>;
  showHotspots?: boolean;
  presentation?: StudioPresentation;
  onComponentSelect?: (component: TractorComponent) => void;
  onLayoutSettled?: (object: THREE.Object3D) => void;
}

export default function TractorModel({ modelUrl = TRACTOR_MODEL_URL, ...props }: TractorModelProps) {
  return modelUrl === TRACTOR_MODEL_URL || modelUrl === HONGHU_T70_PARTS_URL
    ? <PackagedTractor key={modelUrl} {...props} modelUrl={modelUrl} />
    : <ImportedTractor key={modelUrl} {...props} modelUrl={modelUrl} />;
}

function PackagedTractor(props: TractorModelProps & { modelUrl: string }) {
  const asset = useStudioModel(props.modelUrl);
  return asset ? <Systems {...props} scene={asset.source} /> : null;
}

function ImportedTractor(props: TractorModelProps & { modelUrl: string }) {
  const { scene } = useGLTF(props.modelUrl);
  return <Systems {...props} scene={scene} />;
}

/** Source geometry and textures are shared. Each display has independent materials. */
function Systems({ scene, onLoaded, component = 'all', exploded = false, modelUrl = TRACTOR_MODEL_URL, interactive = false, labels, showHotspots = false, presentation = 'solid', onComponentSelect, onLayoutSettled }: TractorModelProps & { scene: THREE.Group }) {
  const reducedMotion = useReducedMotion();
  const invalidate = useThree(state => state.invalidate);
  const originalModel = modelUrl === TRACTOR_MODEL_URL;
  const photoParts = modelUrl === HONGHU_T70_PARTS_URL;
  const callbacks = useRef({ onLoaded, onLayoutSettled });
  const pendingLayout = useRef(false);
  useEffect(() => {
    callbacks.current = { onLoaded, onLayoutSettled };
  }, [onLoaded, onLayoutSettled]);
  const lighting = useMemo(() => viewerLighting(), []);
  useEffect(() => () => lighting.dispose(), [lighting]);
  const model = useMemo(() => {
    const cloned = SkeletonUtils.clone(scene) as THREE.Group;
    if (originalModel) organizeDiesel(cloned);
    cloned.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      const copies = materials.map(material => {
        const copy = material.clone();
        copy.userData = { ...copy.userData, baseOpacity: material.opacity, baseTransparent: material.transparent, baseDepthWrite: material.depthWrite };
        if (copy instanceof THREE.MeshStandardMaterial) {
          if (photoParts) {
            copy.vertexColors = false;
            finishT70Paint(copy, node.name);
          } else if (originalModel) {
            finishSurface(copy, lighting);
          } else {
            copy.envMapIntensity = Math.max(copy.envMapIntensity, 1.25);
            copy.roughness = THREE.MathUtils.clamp(copy.roughness, 0.2, 0.88);
          }
        }
        return copy;
      });
      node.material = Array.isArray(node.material) ? copies : copies[0];
      node.castShadow = true;
      node.receiveShadow = true;
    });
    const box = new THREE.Box3().setFromObject(cloned);
    const size = box.getSize(new THREE.Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z);
    if (box.isEmpty() || !Number.isFinite(maxDimension) || maxDimension <= 0) {
      throw new Error('GLB contains no visible geometry');
    }
    cloned.scale.setScalar(2.8 / maxDimension);
    cloned.updateMatrixWorld(true);
    const scaled = new THREE.Box3().setFromObject(cloned);
    const center = scaled.getCenter(new THREE.Vector3());
    cloned.position.set(-center.x, -scaled.min.y - .4, -center.z);
    cloned.updateMatrixWorld(true);
    return cloned;
  }, [scene, photoParts, originalModel, lighting]);

  const footprint = useMemo(() => originalModel && interactive ? partsFootprint(model) : null, [model, originalModel, interactive]);
  useEffect(() => () => footprint?.dispose(), [footprint]);

  const componentGroups = useMemo(() => {
    const groups: { id: Exclude<TractorComponent, 'all'>; object: THREE.Object3D; basePosition: THREE.Vector3; target: THREE.Vector3 }[] = [];
    if (originalModel) model.traverse(object => {
      if (isTractorComponent(object.userData.component)) {
        groups.push({ id: object.userData.component, object, basePosition: object.position.clone(), target: object.position.clone() });
      }
    });
    return groups;
  }, [model, originalModel]);

  const spots = useMemo(() => componentGroups.map(({ id, object }) => ({
    id, object, local: systemAnchor(object, id),
  })), [componentGroups]);
  const point = useMemo(() => new THREE.Vector3(), []);
  const meshList = useMemo(() => {
    const meshes: THREE.Mesh[] = [];
    model.traverse(node => { if (node instanceof THREE.Mesh) meshes.push(node); });
    return meshes;
  }, [model]);

  // Keep component separation fluid when switching between overview and exploded
  // views. The previous implementation snapped every group to its offset, which
  // made the structure feel disconnected and could briefly occlude the chassis.
  useEffect(() => {
    componentGroups.forEach(group => {
      group.target.copy(group.basePosition);
      if (exploded) group.target.add(new THREE.Vector3(...dieselSystems[group.id].offset));
    });
    pendingLayout.current = true;
    invalidate();
  }, [componentGroups, exploded, invalidate]);

  useFrame((state, delta) => {
    const alpha = reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, .1) * 8);
    let geometryMoving = false;
    let materialMoving = false;
    componentGroups.forEach(({ object, target }) => {
      object.position.lerp(target, alpha);
      if (object.position.distanceToSquared(target) > 0.0004) geometryMoving = true;
      else object.position.copy(target);
    });
    lighting.exposed.value = component !== 'all' ? 1 : Math.min(1,
      Math.abs(componentGroups.find(g => g.id === 'body')?.object.position.y ?? 0) / 2.62);
    if (footprint) {
      const wheels = componentGroups.find(g => g.id === 'wheels');
      footprint.floor.position.y = -.4 + (wheels?.object.position.y ?? 0) * model.scale.y;
      footprint.floor.material.opacity = component === 'all' && presentation === 'solid' ? .88 : .16;
      footprint.floor.visible = presentation !== 'isolate' || component === 'all' || component === 'wheels';
    }
    if (showHotspots && labels?.current) {
      state.camera.updateMatrixWorld();
      const projected: LabelPoint[] = [];
      const container = labels.current;
      for (const { id, object, local } of spots) {
        const target = container.querySelector<HTMLElement>('[data-system="' + id + '"]');
        if (!target) continue;
        object.localToWorld(point.copy(local)).project(state.camera);
        const visible = Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) < 1;
        target.style.visibility = visible ? 'visible' : 'hidden';
        if (!visible) continue;
        const name = target.lastElementChild as HTMLElement;
        projected.push({ id, x: (1 + point.x) * state.size.width / 2, y: (1 - point.y) * state.size.height / 2,
          width: name.offsetWidth, height: name.offsetHeight });
      }
      for (const { id, x, y, center, row, end } of partLabels(projected, state.size.width, state.size.height, true)) {
        const target = container.querySelector<HTMLElement>('[data-system="' + id + '"]')!;
        const line = target.firstElementChild as HTMLElement, name = target.lastElementChild as HTMLElement;
        target.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        const dx = end - x, dy = row - y;
        line.style.transform = `rotate(${Math.atan2(dy, dx)}rad) scaleX(${Math.hypot(dx, dy)})`;
        name.style.transform = `translate3d(${center - x}px, ${dy}px, 0) translate(-50%, -50%)`;
      }
    }
    meshList.forEach(node => {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => {
        const targetOpacity = material.userData.targetOpacity as number | undefined;
        if (targetOpacity === undefined) return;
        material.opacity = THREE.MathUtils.lerp(material.opacity, targetOpacity, alpha);
        material.visible = material.opacity > .002;
        if (Math.abs(material.opacity - targetOpacity) > 0.002) materialMoving = true;
        else {
          material.opacity = targetOpacity;
          if (targetOpacity === material.userData.baseOpacity) {
            if (material.transparent !== material.userData.baseTransparent) material.needsUpdate = true;
            material.transparent = material.userData.baseTransparent;
            material.depthWrite = material.userData.baseDepthWrite;
          }
        }
      });
    });
    if (geometryMoving || materialMoving) state.invalidate();
    if (!geometryMoving && pendingLayout.current) {
      pendingLayout.current = false;
      model.updateWorldMatrix(true, true);
      callbacks.current.onLayoutSettled?.(model);
    }
  });

  useEffect(() => () => model.traverse(node => {
    if (node instanceof THREE.Mesh) {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material.dispose());
    }
  }), [model]);

  useEffect(() => {
    model.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const owner = getComponentOwner(node)?.userData.component;
      const selected = !originalModel || component === 'all' || owner === component;
      const viewingAll = !originalModel || component === 'all';
      const mode = originalModel ? presentation : 'solid';
      node.castShadow = selected && mode !== 'xray';
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => {
        const targetOpacity = partOpacity(mode, selected, viewingAll, material.userData.baseOpacity ?? 1);
        material.userData.targetOpacity = targetOpacity;
        material.transparent = material.userData.baseTransparent || material.opacity !== targetOpacity || targetOpacity < 1;
        material.visible = targetOpacity > 0 || material.opacity > .002;
        material.depthWrite = targetOpacity > 0.5 ? material.userData.baseDepthWrite : false;
        material.needsUpdate = true;
      });
    });
    invalidate();
  }, [model, component, originalModel, presentation, invalidate]);

  useEffect(() => { invalidate(); }, [showHotspots, invalidate]);

  useEffect(() => {
    model.updateWorldMatrix(true, true);
    callbacks.current.onLoaded?.(model);
  }, [model]);

  const handleMeshClick = (event: ThreeEvent<MouseEvent>) => {
    if (!originalModel || !interactive || event.delta > 4) return;
    const owner = getComponentOwner(event.object);
    if (!owner || (presentation === 'isolate' && component !== 'all' && owner.userData.component !== component)) return;
    event.stopPropagation();
    onComponentSelect?.(owner.userData.component as TractorComponent);
  };

  return <>
    <primitive object={model} onClick={originalModel && interactive ? handleMeshClick : undefined} dispose={null} />
    {footprint && <primitive object={footprint.floor} dispose={null} />}
  </>;
}
