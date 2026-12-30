import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import EngineMechanism from '@/components/engine-demo/EngineMechanism';
import type { PartRecord, PreparedTractor } from './load-parts-tractor';
import { fitEngineToPart } from './engine-fit';

/** Attach in engine-local coordinates, so the tractor's existing explode transform carries it. */
export default function IntegratedEngine({ lighting, record, running, speed, spread }: {
  lighting: PreparedTractor['lighting'];
  record: PartRecord; running: boolean; speed: number; spread: RefObject<number>;
}) {
  const { invalidate } = useThree();
  const host = useRef<THREE.Group>(null);
  const paints = useRef<THREE.MeshStandardMaterial[]>([]);
  const fit = useMemo(() => fitEngineToPart(record.object), [record]);
  useLayoutEffect(() => {
    const materials = new Set<THREE.MeshStandardMaterial>();
    host.current?.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.onBeforeCompile = lighting.bind;
          materials.add(material);
        }
      }
    });
    paints.current = [...materials];
    for (const slot of record.slots) slot.material.visible = false;
    record.setOutline(false);
    invalidate();
    return () => { for (const slot of record.slots) slot.material.visible = true; };
  }, [record, invalidate, lighting]);
  useFrame(() => {
    // Keep selection and example-fault lighting on the replacement geometry.
    const source = record.slots.find(slot => slot.paint)?.paint;
    if (!source) return;
    for (const material of paints.current) {
      material.emissive.copy(source.emissive);
      material.emissiveIntensity = source.emissiveIntensity;
    }
  });
  return createPortal(<group ref={host} position={fit.position} scale={fit.scale} userData={{ integratedEngine: true }}>
    <EngineMechanism running={running} speed={speed} spread={spread} />
  </group>, record.object);
}
