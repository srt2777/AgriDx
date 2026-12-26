import { lazy, Suspense, type ReactNode } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import PageLoading from '@/components/PageLoading';
import { pageLoaders } from '@/lib/page-loaders';
import AutoUpdateStatus from '@/features/updates/AutoUpdateStatus';
const WorkbenchPage = lazy(pageLoaders.workbench);
const ChatPage = lazy(pageLoaders.chat);
const CognitiveTwinPage = lazy(pageLoaders.cognitiveTwin);
const KnowledgePage = lazy(pageLoaders.knowledge);
const ModelPage = lazy(pageLoaders.models);
const VersionHistoryPage = lazy(pageLoaders.history);
const FaultDetectionPage = lazy(pageLoaders.faultDetection);
import NotFoundPage from '@/pages/NotFoundPage/NotFoundPage';
import CommandPalette from '@/components/CommandPalette';
import { NewVersionDelight } from '@/components/NewVersionDelight';
import { ThemedToaster } from '@/components/ThemedToaster';
const ExhibitionPage = lazy(pageLoaders.exhibition);
const ShowroomPage = lazy(pageLoaders.showroom);
const PreviewStatus = typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__
  ? lazy(() => import('./dev-preview/PreviewStatus')) : null;
const DeveloperPage = typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__
  ? lazy(() => import('./dev-preview/DeveloperPage')) : null;

function PageContent({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  // Reset only the content boundary: the header remains available during a slow route load.
  const reveal = pathname === '/' ? 'route-home-reveal' : 'route-shell-reveal';
  return <Suspense key={pathname} fallback={<PageLoading />}>
    <div className={reveal}>{children}</div>
  </Suspense>;
}

function LegacyDataRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/workspace/data${search}`} replace />;
}

export default function App() {
  return (
    <>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<PageContent><ExhibitionPage /></PageContent>} />
        {['overview', 'assets', 'data', 'commands', 'records'].map(section => <Route key={section} path={`workspace/${section}`} element={<PageContent><WorkbenchPage /></PageContent>} />)}
        <Route path="cognitive-twin" element={<PageContent><CognitiveTwinPage /></PageContent>} />
        <Route path="chat" element={<PageContent><ChatPage /></PageContent>} />
        <Route path="knowledge" element={<PageContent><KnowledgePage /></PageContent>} />
        <Route path="models" element={<PageContent><ModelPage /></PageContent>} />
        <Route path="fault-detection" element={<PageContent><FaultDetectionPage /></PageContent>} />
        <Route path="version-history" element={<PageContent><VersionHistoryPage /></PageContent>} />
        <Route path="workspace" element={<Navigate to="/workspace/overview" replace />} />
        <Route path="workspace/analytics" element={<LegacyDataRedirect />} />
        <Route path="field-overview" element={<Navigate to="/workspace/assets" replace />} />
        <Route path="hall" element={<Navigate to="/?equipment=all" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="showroom" element={<Suspense fallback={<PageLoading />}><ShowroomPage /></Suspense>} />
      {DeveloperPage && <Route path="developer" element={<PageContent><DeveloperPage /></PageContent>} />}
    </Routes>
    {PreviewStatus && <Suspense fallback={null}><PreviewStatus /></Suspense>}
    <CommandPalette />
    <NewVersionDelight />
    <ThemedToaster />
    <AutoUpdateStatus />
    </>
  );
}
