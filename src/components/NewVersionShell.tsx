import { useEffect, useState, type Ref } from 'react';
import { publicAsset } from '@/lib/public-asset';
import { Globe, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useLang, setLang } from '@/hooks/useLang';
import { CommandButton } from '@/components/CommandPalette';
import { SiteStatusBar } from '@/components/SiteStatusBar';
import VersionSwitch from '@/components/VersionSwitch';
import { PrimaryNavigation } from './PrimaryNavigation';
import { PREMIUM_MOTION_ENABLED } from '@/components/motion/flag';
import { modernLocation } from '@/lib/modern-navigation';
import './new-version-shell.css';

const mobileQuery = '(max-width: 900px)';

function sidebarCollapsed() {
  if (window.matchMedia(mobileQuery).matches) return true;
  try { return localStorage.getItem('agridx-modern-sidebar-collapsed') === 'true'; }
  catch { return false; }
}

/** Shared chrome for the modern workspace. */
export function NewVersionShell({ mainContentRef }: { mainContentRef?: Ref<HTMLElement> }) {
  const [navigationCollapsed, setNavigationCollapsed] = useState(sidebarCollapsed);
  useEffect(() => {
    if (window.matchMedia(mobileQuery).matches) return;
    try { localStorage.setItem('agridx-modern-sidebar-collapsed', String(navigationCollapsed)); } catch { /* Storage is optional. */ }
  }, [navigationCollapsed]);
  useEffect(() => {
    const mobile = window.matchMedia(mobileQuery);
    const syncLayout = () => setNavigationCollapsed(sidebarCollapsed());
    mobile.addEventListener('change', syncLayout);
    return () => mobile.removeEventListener('change', syncLayout);
  }, []);
  const lang = useLang();
  const location = useLocation();
  const place = modernLocation(location.pathname);
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;

  return (
    <div className="new-version-shell" data-ui-version="new" data-route={location.pathname}>
      <a className="new-version-skip-link" href="#main-content" onClick={event => { event.preventDefault(); const main = document.getElementById('main-content'); main?.focus(); main?.scrollIntoView({ block: 'start' }); }}>{t('跳到主要内容', 'Skip to content')}</a>
      <header className="new-version-header"><div className="new-version-header-glass"><div className="new-version-header-content">
        <div className="new-version-brand">
          <a href="https://coe.njau.edu.cn/" target="_blank" rel="noopener noreferrer" className="new-version-college-mark" aria-label={t('南京农业大学工学院官网首页', 'College of Engineering, NAU official homepage')}>
            <img src={publicAsset('images/njau-engineering-mark.jpg')} alt={t('南京农业大学工学院院徽', 'College of Engineering, NAU emblem')} width="857" height="411" />
          </a>
          <Link to="/" className="new-version-wordmark" aria-label={t('司稼大厅', 'Sijia hub')}>
            <strong>司稼</strong>
          </Link>
        </div>

        <div className="new-version-tools">
          <CommandButton className={PREMIUM_MOTION_ENABLED ? 'glass-press' : undefined} />
          <VersionSwitch exhibition />
          <button type="button" className="new-version-language" onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')} aria-label={t('切换语言', 'Switch language')}>
            <Globe size={16} />
            <span>{lang === 'zh' ? 'EN' : '中'}</span>
          </button>
        </div>
      </div></div></header>
      <button type="button" className="new-version-nav-toggle" data-collapsed={navigationCollapsed} aria-expanded={!navigationCollapsed} aria-controls="modern-primary-navigation" aria-label={navigationCollapsed ? t('展开导航', 'Show navigation') : t('收起导航', 'Hide navigation')} title={navigationCollapsed ? t('展开导航', 'Show navigation') : t('收起导航', 'Hide navigation')} onClick={() => setNavigationCollapsed(value => !value)}>
        {navigationCollapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
      </button>
      <div className={`new-version-workspace${navigationCollapsed ? ' is-nav-collapsed' : ''}`}>
        <aside id="modern-primary-navigation" className="new-version-navigation-rail" hidden={navigationCollapsed}>
          <PrimaryNavigation collapsed={navigationCollapsed} onFollow={() => {
            if (window.matchMedia(mobileQuery).matches) setNavigationCollapsed(true);
          }} />
        </aside>
        <div className="new-version-content">
          <nav className="new-version-breadcrumb" aria-label={t('当前位置', 'Breadcrumb')}><ol>{place.breadcrumbs.map((crumb, index) => <li key={crumb.path}>{index === place.breadcrumbs.length - 1 ? <span aria-current="page">{t(crumb.zh, crumb.en)}</span> : <Link to={crumb.path}>{t(crumb.zh, crumb.en)}</Link>}</li>)}</ol></nav>
          <main id="main-content" className="new-version-main" tabIndex={-1} ref={mainContentRef}>{!mainContentRef && <Outlet />}</main>
          <SiteStatusBar />
        </div>
      </div>
    </div>
  );
}
