import './campus-equipment.css';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { CAMPUS_EXHIBITS, exhibitForDevice, standHeading } from './campus-layout';
import { HALL_EXAMPLE_DEVICES } from './hall-example-data';
import { ExhibitModel, HallIdle, StatusHalo } from './hall-exhibits';
import type { TourModels } from './tour-models';

/** All stands share the existing campus Canvas, reflections and camera. */
export default function CampusEquipment({ selected, onSelect, moving, reduced, models }: {
  selected: string | null; onSelect: (id: string) => void; moving: boolean; reduced: boolean;
  models: TourModels | null | undefined;
}) {
  const invalidate = useThree(state => state.invalidate);
  useEffect(() => { invalidate(); }, [invalidate, selected, moving, reduced, models]);
  const active = exhibitForDevice(selected)?.id;
  return <group name="campus-equipment">
    {CAMPUS_EXHIBITS.map(exhibit => {
      const device = HALL_EXAMPLE_DEVICES.find(item => item.id === exhibit.id)!;
      const model = models?.get(exhibit.id);
      const [x, , z] = exhibit.position;
      // Front points down +Z on the inspected models. Present each from a
      // three-quarter angle when approaching its stand on either side.
      const angle = standHeading(x, z);
      return <group key={exhibit.id} name={`campus-exhibit-${exhibit.id}`} position={exhibit.position}
        onClick={event => { event.stopPropagation(); onSelect(exhibit.id); }}>
        <mesh position={[0, -.06, 0]} receiveShadow>
          <cylinderGeometry args={[1.35, 1.4, .12, 72]} />
          <meshStandardMaterial color={active === exhibit.id ? '#dce5e2' : '#aebbc1'} roughness={.49} metalness={.23} />
        </mesh>
        {model && <primitive object={model} rotation-y={angle} dispose={null} />}
        {models === null && <group rotation={[0, exhibit.rotation, 0]} scale={exhibit.scale}>
          <ExhibitModel kind={exhibit.kind} accent={exhibit.accent} moving={moving && !reduced && device.status !== 'offline'} />
        </group>}
        <StatusHalo id={exhibit.id} />
      </group>;
    })}
    <HallIdle enabled={moving} reduced={reduced} />
  </group>;
}
