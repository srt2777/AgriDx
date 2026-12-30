import { useEffect, useLayoutEffect, useRef } from 'react';
import { InstancedMesh, Object3D } from 'three';
import { useThree } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import {
  HALL_IDLE_INTERVAL_MS,
  STATUS_HALO,
  exhibitStatus,
  idleMotionAllowed,
  type ExhibitKind,
} from './hall-machines';

function Metal({ color, glow = 0, metal = 0.45, rough = 0.32 }: { color: string; glow?: number; metal?: number; rough?: number }) {
  return (
    <meshStandardMaterial
      color={color}
      metalness={metal}
      roughness={rough}
      envMapIntensity={0.42}
      emissive={glow > 0 ? color : '#000000'}
      emissiveIntensity={glow}
      toneMapped={glow < 0.9}
    />
  );
}

function Wheel({ position, large = false }: { position: [number, number, number]; large?: boolean }) {
  const radius = large ? 0.42 : 0.3;
  return (
    <group name="wheel" position={position} rotation={[Math.PI / 2, 0, 0]}>
      <mesh castShadow>
        <cylinderGeometry args={[radius, radius, large ? 0.22 : 0.16, 12]} />
        <meshStandardMaterial color="#1a232c" roughness={0.72} metalness={0.18} />
      </mesh>
      <mesh position={[0, large ? 0.02 : 0.01, 0]}>
        <cylinderGeometry args={[radius * 0.46, radius * 0.46, large ? 0.24 : 0.18, 8]} />
        <meshStandardMaterial color="#d5dee6" metalness={0.62} roughness={0.28} />
      </mesh>
    </group>
  );
}

export function Tractor({ accent = '#d94a3a' }: { accent?: string }) {
  return (
    <group>
      <mesh position={[0.15, 0.58, 0]} castShadow>
        <boxGeometry args={[1.35, 0.28, 0.72]} />
        <Metal color="#e7eef4" metal={0.32} rough={0.4} />
      </mesh>
      <mesh position={[0.55, 0.82, 0]} castShadow>
        <boxGeometry args={[0.7, 0.32, 0.62]} />
        <Metal color={accent} glow={0.18} metal={0.22} rough={0.42} />
      </mesh>
      <group name="cab">
        <mesh position={[-0.28, 1.05, 0]} castShadow>
          <boxGeometry args={[0.62, 0.58, 0.7]} />
          <Metal color="#d7e8f4" metal={0.16} rough={0.2} />
        </mesh>
        <mesh position={[-0.28, 1.08, 0]}>
          <boxGeometry args={[0.48, 0.36, 0.72]} />
          <meshStandardMaterial color="#9fd4ef" transparent opacity={0.45} roughness={0.05} metalness={0.4} envMapIntensity={1.3} />
        </mesh>
        <mesh position={[-0.28, 1.38, 0]} castShadow>
          <boxGeometry args={[0.7, 0.06, 0.78]} />
          <Metal color="#243240" metal={0.4} rough={0.35} />
        </mesh>
      </group>
      <mesh name="exhaust" position={[0.42, 1.15, 0.28]} castShadow>
        <cylinderGeometry args={[0.045, 0.05, 0.72, 8]} />
        <Metal color="#2c3a46" metal={0.7} rough={0.28} />
      </mesh>
      <mesh position={[0.42, 1.52, 0.28]}>
        <cylinderGeometry args={[0.06, 0.045, 0.06, 8]} />
        <Metal color="#1b2630" metal={0.5} rough={0.4} />
      </mesh>
      <Wheel position={[-0.48, 0.42, 0.42]} large />
      <Wheel position={[-0.48, 0.42, -0.42]} large />
      <Wheel position={[0.62, 0.32, 0.4]} />
      <Wheel position={[0.62, 0.32, -0.4]} />
    </group>
  );
}

function SeedOpeners() {
  const disks = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!disks.current) return;
    const pose = new Object3D();
    for (let i = 0; i < 24; i++) {
      pose.position.set(.78 + i % 2 * .14, .22, (i - 11.5) * .08);
      pose.rotation.x = Math.PI / 2;
      pose.updateMatrix();
      disks.current.setMatrixAt(i, pose.matrix);
    }
    disks.current.instanceMatrix.needsUpdate = true;
  }, []);
  return <instancedMesh ref={disks} args={[undefined, undefined, 24]} castShadow name="opener">
    <cylinderGeometry args={[.137, .137, .036, 16]} />
    <meshStandardMaterial color="#485d58" metalness={.46} roughness={.42} />
  </instancedMesh>;
}

export function Seeder({ accent }: { accent?: string }) {
  return (
    <group>
      <mesh position={[-0.85, 0.42, 0]} castShadow>
        <boxGeometry args={[1.15, 0.08, 0.16]} />
        <Metal color="#9aa8b5" metal={0.7} rough={0.25} />
      </mesh>
      <group name="hopper">
        {accent ? <RoundedBox args={[.72, .58, 1.92]} position={[.19, .78, 0]} radius={.044} castShadow>
          <Metal color={accent} />
        </RoundedBox> : [-.355, .355].map(z => <mesh key={z} position={[.05, .92, z]} castShadow>
          <cylinderGeometry args={[.283, .321, .71, 20]} /><Metal color="#f4f7fb" metal={.22} />
        </mesh>)}
      </group>
      <mesh position={[.18, accent ? 1.091 : 1.307, 0]} castShadow>
        <boxGeometry args={[.76, .071, accent ? 1.93 : 1.307]} />
        <Metal color={accent ? '#eab13e' : '#368461'} />
      </mesh>
      <mesh position={[0.72, 0.38, 0]} castShadow>
        <boxGeometry args={[0.16, 0.1, 2.05]} />
        <Metal color="#2c3d4d" metal={0.55} rough={0.35} />
      </mesh>
      <SeedOpeners />
      <Wheel position={[-0.15, 0.28, 0.48]} />
      <Wheel position={[-0.15, 0.28, -0.48]} />
    </group>
  );
}

function HeaderAndReel({ header, accent, moving }: { header: number; accent: string; moving: boolean }) {
  return (
    <group position={[1.15, 0.5, 0]}>
      <mesh name="header" castShadow>
        <boxGeometry args={[0.34, 0.28, header]} />
        <Metal color={accent} glow={0.2} metal={0.2} rough={0.4} />
      </mesh>
      <group name={moving ? 'reel' : undefined} position={[0.22, 0.28, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.08, 0.08, header - 0.2, 8]} />
          <Metal color="#243240" metal={0.45} rough={0.35} />
        </mesh>
        {[-0.7, -0.25, 0.25, 0.7].map((z) => (
          <mesh key={z} position={[0, 0, z * (header / 2.6)]} castShadow>
            <boxGeometry args={[0.36, 0.03, 0.04]} />
            <meshStandardMaterial color="#c5d2dc" metalness={0.4} roughness={0.35} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export function Harvester({ compact = false, moving = false, color }: { compact?: boolean; moving?: boolean; color?: string }) {
  const header = compact ? 1.85 : 2.45;
  const accent = color ?? (compact ? '#ed703c' : '#c4472e');
  return (
    <group>
      <RoundedBox args={compact ? [1.7, 0.58, 1.02] : [2.05, 0.66, 1.16]} position={[0, 0.7, 0]} radius={0.08} smoothness={2} castShadow>
        <Metal color="#f3f6fa" metal={0.3} rough={0.38} />
      </RoundedBox>
      <mesh position={compact ? [-0.35, 1.18, 0] : [-0.2, 1.24, 0]} castShadow>
        <boxGeometry args={compact ? [0.62, 0.36, 0.82] : [0.82, 0.4, 0.92]} />
        <Metal color={accent} glow={0.16} metal={0.15} rough={0.42} />
      </mesh>
      <mesh name="cab" position={compact ? [-0.85, 1.12, 0] : [-0.95, 1.18, 0]} castShadow>
        <boxGeometry args={[0.55, 0.48, 0.82]} />
        <Metal color="#d5e8f6" metal={0.12} rough={0.16} />
      </mesh>
      <HeaderAndReel header={header} accent={accent} moving={moving} />
      {compact ? <group name="tracks">{[-.52, .52].map(z => <group key={z}>
        <RoundedBox args={[1.67, .54, .29]} position={[.032, .284, z]} radius={.139} smoothness={3} castShadow>
          <Metal color="#1f2926" metal={.15} rough={.72} />
        </RoundedBox>
        {[-.53, -.16, .21, .59].map(x => <mesh key={x} position={[x,.263,z*1.278]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[.153,.153,.047,18]} /><Metal color="#839087" />
        </mesh>)}
      </group>)}</group> : <>
      <Wheel position={[-0.45, 0.4, 0.55]} large />
      <Wheel position={[-0.45, 0.4, -0.55]} large />
      <Wheel position={[0.5, 0.32, 0.5]} />
      <Wheel position={[0.5, 0.32, -0.5]} />
      </>}
    </group>
  );
}

export function Drone({ moving }: { moving: boolean }) {
  return (
    <group name={moving ? 'drone-body' : undefined} position={[0, 1.35, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.42, 0.1, 0.42]} />
        <Metal color="#1d2b38" metal={0.55} rough={0.28} />
      </mesh>
      <mesh position={[0, -0.14, 0]}>
        <boxGeometry args={[0.12, 0.1, 0.12]} />
        <Metal color="#49c2ff" glow={moving ? 0.7 : 0.15} metal={0.2} rough={0.3} />
      </mesh>
      {[0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].map((angle) => (
        <group key={angle} rotation={[0, angle, 0]}>
          <mesh position={[0.36, 0.04, 0]} castShadow>
            <boxGeometry args={[0.55, 0.03, 0.06]} />
            <Metal color="#d7e6f2" metal={0.6} rough={0.24} />
          </mesh>
          <mesh position={[.62, .046, 0]}>
            <cylinderGeometry args={[.068, .054, .101, 12]} />
            <Metal color="#303639" />
          </mesh>
          <group name={moving ? 'rotor' : undefined} position={[.62, .103, 0]}>
            <mesh>
              <boxGeometry args={[.665, .012, .042]} />
              <Metal color="#273137" metal={.18} rough={.45} />
            </mesh>
            {[-.343, .343].map(tip => <mesh key={tip} position={[tip, 0, 0]}>
              <boxGeometry args={[.024, .012, .042]} />
              <Metal color="#f3a427" />
            </mesh>)}
          </group>
        </group>
      ))}
    </group>
  );
}

export function Rover() {
  return (
    <group>
      <RoundedBox args={[1.25, 0.26, 0.72]} position={[0, 0.4, 0]} radius={0.05} smoothness={2} castShadow>
        <Metal color="#eef3f8" metal={0.35} rough={0.35} />
      </RoundedBox>
      <mesh position={[0.12, 0.72, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.05, 0.42, 8]} />
        <Metal color="#8ea0b0" metal={0.6} rough={0.25} />
      </mesh>
      <mesh name="sensor" position={[0.12, 0.98, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.16, 0.08, 12]} />
        <Metal color="#c9b6ff" glow={0.45} metal={0.25} rough={0.3} />
      </mesh>
      <mesh name="sensor" position={[-0.28, 0.62, 0.18]} castShadow>
        <boxGeometry args={[0.16, 0.1, 0.12]} />
        <Metal color="#2a3a4a" metal={0.4} rough={0.35} />
      </mesh>
      <mesh name="sensor" position={[-0.28, 0.66, 0.28]}>
        <sphereGeometry args={[0.05, 8, 6]} />
        <meshStandardMaterial color="#9fd4ff" emissive="#9fd4ff" emissiveIntensity={0.4} />
      </mesh>
      <Wheel position={[-0.38, 0.24, 0.36]} />
      <Wheel position={[-0.38, 0.24, -0.36]} />
      <Wheel position={[0.4, 0.24, 0.36]} />
      <Wheel position={[0.4, 0.24, -0.36]} />
    </group>
  );
}

export function ExhibitModel({ kind, accent, moving }: { kind: ExhibitKind; accent?: string; moving: boolean }) {
  if (kind === 'guidance') return <group>
    <mesh name="receiver" position={[-.441,1.37,0]}><cylinderGeometry args={[.245,.287,.188,32]} /><Metal color="#e7eee7" /></mesh>
    <mesh position={[-.441,.68,0]}><cylinderGeometry args={[.045,.045,1.36,16]} /><Metal color="#415a50" /></mesh>
    <mesh position={[.223,.35,0]}><cylinderGeometry args={[.085,.18,.66,16]} /><Metal color="#273c31" /></mesh>
    <RoundedBox name="display" args={[.96,.642,.114]} position={[.253,.778,0]} radius={.042} castShadow>
      <Metal color="#1b2b27" />
    </RoundedBox>
    <mesh position={[.253,.778,.06]}><boxGeometry args={[.87,.56,.021]} /><Metal color="#29624d" /></mesh>
    <mesh position={[.253,.778,.08]}><boxGeometry args={[.027,.49,.017]} /><Metal color="#f8c546" /></mesh>
  </group>;
  if (kind === 'seeder') return <Seeder accent={accent} />;
  if (kind === 'harvester') return <Harvester moving={moving} color={accent} />;
  if (kind === 'combine') return <Harvester compact moving={moving} />;
  if (kind === 'drone') return <Drone moving={moving} />;
  if (kind === 'rover') return <Rover />;
  return <Tractor accent={accent} />;
}

export function StatusHalo({ id }: { id: string }) {
  const status = exhibitStatus(id);
  const color = STATUS_HALO[status];
  return (
    <group>
      <mesh position={[0, .004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.273, 1.311, 80]} />
        <meshBasicMaterial color={color} transparent opacity={status === 'offline' ? 0.35 : 0.9} toneMapped={false} />
      </mesh>
      {status === 'online' && (
        <group name="beacon">
          <mesh position={[0, .005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.244, 1.31, 16, 1, 0, .38]} />
            <meshBasicMaterial color={color} toneMapped={false} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Slow optional loop. Hidden tabs and reduced motion never schedule the next tick. */
export function HallIdle({ enabled, reduced }: { enabled: boolean; reduced: boolean }) {
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const live = useRef({ scene, invalidate });
  useLayoutEffect(() => {
    live.current = { scene, invalidate };
  });
  useEffect(() => {
    if (!idleMotionAllowed({ enabled, reduced, hidden: false })) return undefined;
    let timer = 0;
    let alive = true;
    let pending = false;
    const loop = () => {
      pending = false;
      if (!alive || !idleMotionAllowed({ enabled: true, reduced: false, hidden: document.hidden })) return;
      const current = live.current;
      const t = performance.now() / 1000;
      current.scene.traverse((obj) => {
        if (obj.name === 'rotor') obj.rotation.y = t * 12;
        if (obj.name === 'beacon') obj.rotation.y = t * 2.2;
        if (obj.name === 'reel') obj.rotation.x = t * 0.9;
        if (obj.name === 'drone-body') {
          const base = typeof obj.userData.baseY === 'number' ? obj.userData.baseY : obj.position.y;
          obj.userData.baseY = base;
          obj.position.y = base + Math.sin(t * 1.6) * 0.045;
        }
      });
      try {
        current.invalidate();
      } catch {
        // A failed redraw must not cancel the next idle tick.
      }
      pending = true;
      timer = window.setTimeout(loop, HALL_IDLE_INTERVAL_MS);
    };
    const start = () => {
      if (!alive || pending || document.hidden) return;
      loop();
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        pending = false;
        return;
      }
      start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    start();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, reduced]);
  return null;
}
