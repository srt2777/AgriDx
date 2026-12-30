import { useEffect, useLayoutEffect } from 'react';
import { bindContextLoss } from '../../lib/webgl';
import { useThree } from '@react-three/fiber';
import type { StudioLight } from '../studio-schematic';
import { reflectionCards } from '../../lib/studio-environment';
import { studioBackdrop } from './studio-rendering';

export function StudioBackground({ light, onLost }: { light: StudioLight; onLost: () => void }) {
  const { scene, invalidate, gl } = useThree();
  useEffect(() => bindContextLoss(gl.domElement, onLost), [gl, onLost]);
  useLayoutEffect(() => {
    const ramp = light === 'studio' ? studioBackdrop('#f2f3f3', '#aab3ba') :
      light === 'day' ? studioBackdrop('#faf9f3', '#d5e0d9') : studioBackdrop('#384857', '#0e151b');
    scene.background = ramp;
    invalidate();
    return () => {
      scene.background = null;
      ramp.dispose();
    };
  }, [light, invalidate, scene]);
  return null;
}

export function EnvironmentLight({ pixels, size }: { pixels: Uint16Array | null; size: number }) {
  const { scene, gl, invalidate } = useThree();
  useLayoutEffect(() => {
    const environment = reflectionCards(gl, pixels, size);
    scene.environment = environment?.texture ?? null;
    invalidate();
    return () => {
      scene.environment = null;
      environment?.dispose();
    };
  }, [scene, gl, invalidate, pixels, size]);
  return null;
}
