import { augustPages, augustSource, electricArticle, sixMTopics } from '../../../shared/service-topics';
import type { Section, TextPair } from '../../../shared/section-parts';
import type { Point } from './geometry/tools';
export type { Section } from '../../../shared/section-parts';
export { choices, machineNames, titles, scopeNote, cutawayQuestion, type SectionMachine } from '../../../shared/cutaway-guide';

export const movingSections: readonly Section[] = ['engine', 'motor', 'valve', 'console', 'starter', 'cooling', 'fastener', 'cylinder'];

export type Source = {
  id: string;
  title: TextPair;
  pages: string;
  printed: string;
};
function jd(id: string, title: TextPair, pages: string, printed: string): Source {
  return { id, title, pages, printed };
}
const slow = jd('KB-JD-6M-20261013-109', ['起动电机转动缓慢', 'Slow cranking'], '302', '300A-4');
const stopped = jd('KB-JD-6M-20261013-108', ['起动电机不转', 'No crank'], '302', '300A-4');
const panel = jd('KB-JD-6M-OMAL249104-100001-CN-015', ['诊断屏故障码列表', 'Diagnostic display'], '304–306', '300B-1–3');
const connected = jd('KB-JD-6M-G4-R057-FAULT-001', ['外接农具工作异常', 'Implement response'], '300', '300A-2');

// These are pointers to relevant manual topics, never to a 3D parts
// catalogue. Reused entries must be read under their OMAL249104 evidence.
export const bookTopics: Partial<Record<Section, Source[]>> = {
  engine: [jd('KB-JD-6M-20261013-099', ['发动机困难起动或不能起动', 'Hard starting'], '300–301', '300A-2–3')],
  starter: [stopped, slow],
  distribution: [
    jd('KB-CNOM-R015-007', ['PLB-U 起动回路', 'PLB-U starter circuit'], '269–271', '220B-8–10'),
    jd('KB-CNOM-R015-008', ['大保险丝注意事项', 'Power fuse precautions'], '269, 271', '220B-8, 220B-10'),
  ],
  cooling: [jd('KB-JD-6M-20261013-101', ['发动机过热', 'Engine overheating'], '301', '300A-3'),
    jd('KB-CNOM-R013-005', ['组合冷却器与风扇', 'Cooler pack and fan'], '259', '220A-1')],
  filter: [jd('KB-JD-6M-G4-R057-SVC-018', ['可拆壳体式液压滤清器', 'Removable filter bowl'], '290–291', '220E-8–9')],
  valve: [jd('KB-JD-6M-20261013-094', ['油缸动作速度异常', 'Cylinder speed'], '300', '300A-2'), connected],
  cylinder: [jd('KB-JD-6M-20261013-093', ['油缸不能提升负荷', 'Cylinder will not lift'], '300', '300A-2'),
    jd('KB-JD-6M-20261013-095', ['油缸动作方向异常', 'Incorrect cylinder direction'], '300', '300A-2')],
  hub: [jd('KB2000-20261015-JD6M-110', ['钢制轮盘与铸件轮毂', 'Steel disc and cast hub'], '168, 277', '80C-2, 220C-1')],
  console: [panel], harness: [slow], board: [panel],
};
export const jdSource = 'SRC-JD-6M-OMAL249104-100001-CN';
const augustTopics = Object.entries(augustPages).map(([key, position]) => ({
  id: sixMTopics[key as keyof typeof sixMTopics].id, position,
}));
export function manualTopics(section: Section, source: string) {
  const records = bookTopics[section] ?? [];
  if (source === jdSource) return records;
  if (source !== augustSource) return [];
  return records.flatMap(item => {
    const pages = augustTopics.find(row => row.id === item.id)?.position;
    return pages ? [{ ...item, pages: pages[0].replace('、', '–'), printed: pages[1].replace('、', '–') }] : [];
  });
}
export const t70Source = electricArticle.id;
export const t70Article = 'https://nyt.hubei.gov.cn/bmdt/yw/szdt/202504/t20250414_5614333_slh.shtml';

export const sectionAngles: Partial<Record<Section, Point>> = {
  engine: [.49, .265, 1], filter: [.72, .48, 1], hub: [.75, .45, 1], wheel: [.75, .45, 1],
  console: [.23, .389, 1], motor: [.68, .49, 1], battery: [.52, .87, 1],
  navigation: [.61, .67, 1], board: [.32, .49, 1], distribution: [.17, .182, 1], cylinder: [.384, .411, 1],
};

export { symptoms, type Symptom } from '../../../shared/service-symptoms';
