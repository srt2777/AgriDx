import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { WorkbenchProvider } from '@/features/workbench/WorkbenchContext';
import { useLang } from '@/hooks/useLang';
import { NewVersionShell } from '@/components/NewVersionShell';

export function Layout() {
  const lang = useLang();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  return <MotionConfig reducedMotion="user">
    <WorkbenchProvider><NewVersionShell /></WorkbenchProvider>
  </MotionConfig>;
}
