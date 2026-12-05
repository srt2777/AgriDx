import { WorkbenchProvider } from '@/features/workbench/WorkbenchContext';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useOutlet } from 'react-router-dom';
import { useLang } from '@/hooks/useLang';
import { useUiVersion } from '@/hooks/useUiVersion';
import { NewVersionShell } from '@/components/NewVersionShell';
import { WorkspaceShell } from '@/ui/WorkspaceShell';

export function Layout() {
  const lang = useLang();
  const uiVersion = useUiVersion();
  const location = useLocation();
  const outlet = useOutlet();
  const knowledgeEdition = location.pathname === '/knowledge' ? uiVersion : undefined;
  const [knowledgeHost] = useState(() => {
    if (typeof document === 'undefined') return null;
    const host = document.createElement('div');
    host.style.display = 'contents';
    return host;
  });
  const attachKnowledge = useCallback((main: HTMLElement | null) => {
    if (!knowledgeHost) return;
    if (main) main.append(knowledgeHost);
    else knowledgeHost.remove();
  }, [knowledgeHost]);
  const knowledgeContent = knowledgeEdition && knowledgeHost;
  const mainContentRef = knowledgeContent ? attachKnowledge : undefined;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname, knowledgeEdition]);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  // The two shells share one mounted knowledge route. Moving its host keeps the
  // graph's graphics context and the page's current selection during a switch.
  return <WorkbenchProvider>
    {uiVersion === 'new' ? <NewVersionShell mainContentRef={mainContentRef} /> : <WorkspaceShell mainContentRef={mainContentRef} />}
    {knowledgeContent && createPortal(outlet, knowledgeContent)}
  </WorkbenchProvider>;
}
