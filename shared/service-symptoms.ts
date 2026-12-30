import type { SectionMachine } from './cutaway-guide';
import type { Section, TextPair } from './section-parts';
import { anatomy } from './section-links';

// Both chat intake and the gallery use this bilingual list. Each question
// reports an observation only, without asserting a configuration or cause.
export interface Symptom {
  label: TextPair;
  section: Section;
  piece: string;
  question: TextPair;
}
export const symptoms: Record<SectionMachine, readonly Symptom[]> = {
  '6m': [
    { label: ['打不着', 'Hard starting'], ...anatomy.crank,
      question: ['约翰迪尔 6M-2104 打不着', 'My John Deere 6M-2104 will not start.'] },
    { label: ['马达不转', 'No crank'], ...anatomy.stopped,
      question: ['约翰迪尔 6M-2104 起动机不转', 'The starter on my John Deere 6M-2104 will not turn.'] },
    { label: ['马达转得慢', 'Slow crank'], ...anatomy.slow,
      question: ['约翰迪尔 6M-2104 马达转得慢', 'The John Deere 6M-2104 cranks slowly.'] },
    { label: ['找起动保险丝', 'Starter fuse'], ...anatomy.distribution,
      question: ['约翰迪尔 6M-2104 起动马达保险丝和继电器在哪？', 'Where is the starter fuse and relay on a John Deere 6M-2104?'] },
    { label: ['水温高', 'High temperature'], ...anatomy.hot,
      question: ['约翰迪尔 6M-2104 水温高', 'My John Deere 6M-2104 is running hot.'] },
    { label: ['核对滤清器扭矩', 'Filter torque'], ...anatomy.filter,
      question: ['约翰迪尔 6M-2104 液压滤清器拧多少牛米？', 'What are the hydraulic filter torques for a John Deere 6M-2104?'] },
    { label: ['油缸抬不动', 'Weak lift'], ...anatomy.lift,
      question: ['约翰迪尔 6M-2104 外接油缸抬不动农具', 'The external cylinder on my John Deere 6M-2104 will not lift the implement.'] },
    { label: ['油缸动作慢', 'Slow cylinder'], ...anatomy.speed,
      question: ['约翰迪尔 6M-2104 外接油缸动作慢', 'The external cylinder on my John Deere 6M-2104 moves slowly.'] },
    { label: ['油缸方向反了', 'Reversed motion'], ...anatomy.direction,
      question: ['约翰迪尔 6M-2104 外接油缸方向反了', 'My John Deere 6M-2104 external cylinder moves in reverse.'] },
  ],
  t70: [
    { label: ['上不了电', 'No power'], ...anatomy.power,
      question: ['鸿鹄 T70 上不了电', 'My Honghu T70 will not power on.'] },
    { label: ['充不进电', 'Not charging'], ...anatomy.charge,
      question: ['鸿鹄 T70 充不进去电', 'My Honghu T70 will not charge.'] },
    { label: ['有显示但不走', 'Display on, no drive'], ...anatomy.drive,
      question: ['鸿鹄 T70 屏幕亮着，车不走', 'My Honghu T70 display is on but the machine will not move.'] },
    { label: ['定位不准', 'Position drift'], ...anatomy.position,
      question: ['鸿鹄 T70 定位不准', 'My Honghu T70 position is drifting.'] },
    { label: ['避障异常', 'Obstacle warning'], ...anatomy.obstacle,
      question: ['鸿鹄 T70 避障异常', 'An obstacle warning appeared on my Honghu T70.'] },
  ],
};
