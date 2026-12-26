import { useEffect, useRef, useState } from 'react';
import { publicAsset } from '@/lib/public-asset';
import { Globe, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useLang, setLang } from '@/hooks/useLang';
import { CommandButton } from '@/components/CommandPalette';
import { SiteStatusBar } from '@/components/SiteStatusBar';
import { PrimaryNavigation } from './PrimaryNavigation';
import { PREMIUM_MOTION_ENABLED } from '@/components/motion/flag';
import { modernLocation } from '@/lib/modern-navigation';
import './new-version-shell.css';

const mobileQuery = '(max-width: 900px)';

const sidebarPreference = 'agridx-modern-sidebar-collapsed';
function sidebarCollapsed() {
  try {
    return (localStorage.getItem(sidebarPreference) ?? localStorage.getItem('agridx-classic-sidebar-collapsed')) === 'true';
  } catch { return false; }
}

export function NewVersionShell() {
  const [collapsed, setCollapsed] = useState(sidebarCollapsed);
  const [mobile, setMobile] = useState(() => window.matchMedia(mobileQuery).matches);
  const [menuOpen, setMenuOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const lang = useLang();
  const location = useLocation();
  const place = modernLocation(location.pathname);
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const navigationCollapsed = mobile ? !menuOpen : collapsed;
  useEffect(() => {
    try { localStorage.setItem(sidebarPreference, String(collapsed)); } catch { /* Storage is optional. */ }
  }, [collapsed]);
  useEffect(() => {
    const query = window.matchMedia(mobileQuery);
    const resize = () => { setMenuOpen(false); setMobile(query.matches); };
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  useEffect(() => { setMenuOpen(false); }, [location.key]);
  useEffect(() => {
    const dialog = drawer.current;
    if (!menuOpen || !dialog) return;
    // A native modal keeps tab focus inside the menu and makes the page inert.
    dialog.showModal();
    const releaseForSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') setMenuOpen(false);
    };
    const releaseForHelp = () => setMenuOpen(false);
    window.addEventListener('agridx-shortcuts-open', releaseForHelp);
    window.addEventListener('keydown', releaseForSearch);
    return () => {
      window.removeEventListener('agridx-shortcuts-open', releaseForHelp);
      window.removeEventListener('keydown', releaseForSearch);
      dialog.close();
    };
  }, [menuOpen]);
  const navigation = <PrimaryNavigation collapsed={navigationCollapsed} onFollow={() => setMenuOpen(false)} />;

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
          <button type="button" className="new-version-language" onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')} aria-label={t('切换语言', 'Switch language')}>
            <Globe size={16} />
            <span>{lang === 'zh' ? 'EN' : '中'}</span>
          </button>
        </div>
      </div></div></header>
      <button ref={trigger} type="button" className="new-version-nav-toggle"
        data-collapsed={navigationCollapsed} aria-expanded={!navigationCollapsed}
        aria-controls="modern-primary-navigation" aria-haspopup={mobile ? 'dialog' : undefined}
        aria-label={navigationCollapsed ? t('展开导航', 'Show navigation') : t('收起导航', 'Hide navigation')}
        onClick={() => mobile ? setMenuOpen(true) : setCollapsed(value => !value)}>
        {navigationCollapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
      </button>
      <div className={`new-version-workspace${navigationCollapsed ? ' is-nav-collapsed' : ''}`}>
        {mobile ? <dialog ref={drawer} id="modern-primary-navigation" className="navigation-drawer"
          aria-label={t('导航菜单', 'Navigation menu')}
          onCancel={() => setMenuOpen(false)}
          onClose={() => { if (!drawer.current?.open) { setMenuOpen(false); trigger.current?.focus({ preventScroll: true }); } }}
          onClick={event => { if (event.target === event.currentTarget) setMenuOpen(false); }}>
          <div className="navigation-drawer-sheet">
            <div className="navigation-drawer-heading">
              <strong>司稼</strong>
              <button type="button" aria-label={t('关闭导航', 'Close navigation')} onClick={() => setMenuOpen(false)}><X size={19} /></button>
            </div>
            {navigation}
          </div>
        </dialog> : <aside id="modern-primary-navigation" className="new-version-navigation-rail" hidden={collapsed}>{navigation}</aside>}
        <div className="new-version-content">
          <nav className="new-version-breadcrumb" aria-label={t('当前位置', 'Breadcrumb')}><ol>{place.breadcrumbs.map((crumb, index) => <li key={crumb.path}>{index === place.breadcrumbs.length - 1 ? <span aria-current="page">{t(crumb.zh, crumb.en)}</span> : <Link to={crumb.path}>{t(crumb.zh, crumb.en)}</Link>}</li>)}</ol></nav>
          <main id="main-content" className="new-version-main" tabIndex={-1}><Outlet /></main>
          <SiteStatusBar />
        </div>
      </div>
    </div>
  );
}
