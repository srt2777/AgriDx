/** One order and one parent model for the entire modern workspace. */
export const MODERN_DESTINATIONS = [
  { path: '/', zh: '大厅', en: 'Hub' },
  { path: '/knowledge', zh: '知识库', en: 'Knowledge base' },
  { path: '/chat', zh: '司稼 · 智能诊断', en: 'Sijia · Diagnosis' },
  { path: '/models', zh: '模型工坊', en: 'Model studio' },
  { path: '/fault-detection', zh: '故障检测演示', en: 'Fault detection demo' },
  { path: '/workspace/overview', zh: '工作台总览', en: 'Workspace overview' },
  { path: '/workspace/assets', zh: '农机对象', en: 'Machine objects' },
  { path: '/workspace/data', zh: '数据中心', en: 'Data center' },
  { path: '/workspace/commands', zh: '指令与响应', en: 'Commands & responses' },
  { path: '/workspace/records', zh: '操作与检查记录', en: 'Activity & checks' },
  { path: '/showroom', zh: '3D 展示大厅', en: 'Showroom' },
] as const;
export interface ModernCrumb { path: string; zh: string; en: string }
export function modernLocation(pathname: string): { sectionPath: string; breadcrumbs: ModernCrumb[] } {
  const path = pathname.split(/[?#]/, 1)[0];
  const home = MODERN_DESTINATIONS[0];
  if (path === '/cognitive-twin') return { sectionPath: '/chat', breadcrumbs: [home, MODERN_DESTINATIONS[2], { path, zh: '发动机过热 · 认知孪生', en: 'Overheating cognitive twin' }] };
  const current = MODERN_DESTINATIONS.find(item => item.path === path || path === '/hall' && item.path === '/');
  if (current) return { sectionPath: current.path, breadcrumbs: current.path === '/' ? [home] : [home, current] };
  return { sectionPath: '/', breadcrumbs: [home, { path, zh: path === '/version-history' ? '版本历史记录' : '页面', en: path === '/version-history' ? 'Version history' : 'Page' }] };
}

const history = { path: '/version-history', zh: '版本历史', en: 'Version history' } as const;

/** Keep the full command palette and campus order independent of navigation groups. */
export const PRIMARY_LINKS = [
  { path: '/', zh: '首页', en: 'Home' },
  { path: '/chat', zh: '智能诊断', en: 'Diagnosis' },
  { path: '/knowledge', zh: '知识库', en: 'Knowledge base' },
] as const;

export const NAV_GROUPS = [
  { id: 'machines', zh: '农机管理', en: 'Machines', links: MODERN_DESTINATIONS.filter(item => item.path.startsWith('/workspace/')) },
  { id: 'more', zh: '更多', en: 'More', links: [
    ...MODERN_DESTINATIONS.filter(item => !item.path.startsWith('/workspace/') && !PRIMARY_LINKS.some(link => link.path === item.path)),
    history,
  ] },
] as const;
