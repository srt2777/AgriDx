import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { buildCutaway } from './cutaway';
import { smoothstep } from '../parts-tractor/parts-motion';

/** Both views use the same progress as the parent assembly. Keep the exact
 * crank angle when the user pauses, changes the speed or changes camera. */
export default function EngineMechanism({ running, speed, spread }: {
  running: boolean; speed: number; spread: RefObject<number>;
}) {
  const angle = useRef(.62);
  const drive = useMemo(() => buildCutaway(), []);
  useLayoutEffect(() => () => drive.dispose(), [drive]);
  useFrame((_, delta) => {
    if (running) angle.current = (angle.current + Math.min(delta, .08) * speed) % (Math.PI * 2);
    drive.pose(angle.current, smoothstep(spread.current));
  });
  return <primitive object={drive.group} dispose={null} />;
}
