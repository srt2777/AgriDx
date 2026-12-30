/** Closed lookups with a known locator. These selectors contain neither
 * answers nor applicability decisions. The runtime verifies the text, scope,
 * review and edition of the immutable record before using it. */
const hydraulicPage = 'PDF物理第300页，印刷第300A-2页';
export const sixMTopics = {
  lift: { title: '外接油缸不能提升负荷', id: 'KB-JD-6M-20261013-093', locator: hydraulicPage, subject: '外置油缸不能提升负荷' },
  speed: { title: '外接油缸动作过慢或过快', id: 'KB-JD-6M-20261013-094', locator: hydraulicPage, subject: '外置油缸动作太快或太慢' },
  direction: { title: '外接油缸动作方向相反', id: 'KB-JD-6M-20261013-095', locator: hydraulicPage, subject: '外置油缸动作方向不正确' },
  filter: { title: '液压滤清器紧固力矩', id: 'KB-JD-6M-G4-R057-SVC-018', locator: 'PDF物理第290、291页，印刷第220E-8、220E-9页', subject: '筒式液压滤清器壳体与放油塞的扭矩' },
  distribution: { title: 'PLB-U 起动回路', id: 'KB-CNOM-R015-007',
    locator: 'PDF物理第269页，印刷第220B-8页；PDF物理第270页，印刷第220B-9页；PDF物理第271页，印刷第220B-10页',
    subject: '起动马达保险丝和起动机继电器在 PLB-U 哪里' },
  stopped: { title: '起动机不转', id: 'KB-JD-6M-20261013-108', locator: 'PDF物理第302页，印刷第300A-4页', subject: '起动电机失灵' },
  slow: { title: '起动机转得慢', id: 'KB-JD-6M-20261013-109', locator: 'PDF物理第302页，印刷第300A-4页', subject: '起动电机转动缓慢' },
  crank: { title: '发动机转动但没着火', id: 'KB-JD-6M-20261013-099', locator: 'PDF物理第300、301页，印刷第300A-2、300A-3页', subject: '发动机困难起动或不能起动' },
  hot: { title: '发动机高温', id: 'KB-JD-6M-20261013-101', locator: 'PDF物理第301页，印刷第300A-3页', subject: '发动机过热' },
};

// The August table and the September cross-reference reuse entry IDs.
// Maintain separate source and page checks, including the SCV distinction.
export const augustSource = 'SRC-JD-6M-OMAL232272-03AUG2026';
const augustHydraulics = ['253', '300A-2'] as const;
const augustStarting = ['255', '300A-4'] as const;
export const augustPages: Partial<Record<keyof typeof sixMTopics, readonly [string, string]>> = {
  lift: augustHydraulics, speed: augustHydraulics, direction: augustHydraulics,
  stopped: augustStarting, slow: augustStarting, crank: ['253、254', '300A-2、300A-3'], hot: ['254', '300A-3'],
};
export function augustLocator(key: keyof typeof sixMTopics) {
  const pages = augustPages[key];
  return pages && 'PDF物理第' + pages[0] + '页，印刷第' + pages[1] + '页';
}

export const electricArticle = {
  id: 'SRC-HH-T70-20250414',
  date: '2025-04-14',
  publisher: '湖北省农业农村厅',
  profile: '报道第2～3段',
  limits: '报道中作业控制系统介绍；缺口为本批核验结果',
} as const;

export const electricEntries = { profile: 'HH-T70-001', limits: 'HH-T70-002' } as const;

export const serviceIds: ReadonlySet<string> = new Set([
  ...Object.values(sixMTopics).map(item => item.id), ...Object.values(electricEntries),
]);
