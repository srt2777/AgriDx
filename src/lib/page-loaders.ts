export const pageLoaders = {
  cognitiveTwin: () => import('@/pages/CognitiveTwinPage/CognitiveTwinPage'),
  faultDetection: () => import('@/pages/FaultDetectionPage/FaultDetectionPage'),
  history: () => import('@/pages/VersionHistoryPage/VersionHistoryPage'),
  workbench: () => import('@/pages/WorkbenchPage/WorkbenchPage'),
  exhibition: () => import('@/pages/ExhibitionPage/FieldDesk'),
  knowledge: () => import('@/pages/KnowledgePage/KnowledgePage'),
  chat: () => import('@/pages/ChatPage/ChatPage'),
  models: () => import('@/pages/ModelPage/ModelPage'),
  showroom: () => import('@/pages/ShowroomPage/ShowroomPage'),
};

const prefetched = new Set<keyof typeof pageLoaders>();

/** Only warm lightweight destinations on hover or keyboard focus. */
export function preloadPage(path: string) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')) return;
  const requested = path.split(/[?#]/, 1)[0];
  const pathname = requested === '/hall' ? '/' : requested;
  const page = pathname === '/' ? 'exhibition'
    : pathname === '/version-history' ? 'history' : null;
  if (!page || prefetched.has(page)) return;
  prefetched.add(page);
  void pageLoaders[page]().catch(() => prefetched.delete(page));
}
