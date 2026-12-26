import { useEffect, useId, useRef, useState } from 'react';
import { Activity, BookOpen, Boxes, ChevronDown, Database, Ellipsis, History, House, ListChecks, MessageSquare, SlidersHorizontal, Tractor, Wrench } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLang } from '@/hooks/useLang';
import { beginSharedTransition } from '@/lib/shared-transition';
import { modernLocation, NAV_GROUPS, PRIMARY_LINKS } from '@/lib/modern-navigation';
import { preloadPage } from '@/lib/page-loaders';
import { GlidingSelection } from './GlidingSelection';
import ThemeSwitch from './ThemeSwitch';
import DemoNote from './DemoNote';
import './primary-navigation.css';

const icons = {
  '/': House, '/knowledge': BookOpen, '/chat': MessageSquare, '/models': Wrench, '/fault-detection': Activity,
  '/workspace/assets': Tractor, '/workspace/data': Database, '/workspace/commands': SlidersHorizontal,
  '/workspace/records': ListChecks, '/showroom': Boxes, '/version-history': History,
};

export function PrimaryNavigation({ classic = false, collapsed = false, onFollow }: {
  classic?: boolean; collapsed?: boolean; onFollow: () => void;
}) {
  const lang = useLang();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const navRef = useRef<HTMLElement>(null);
  const prefix = useId();
  const section = pathname === '/version-history' ? pathname : modernLocation(pathname).sectionPath;
  const currentGroup = NAV_GROUPS.find(group => group.links.some(link => link.path === section))?.id;
  const [expanded, setExpanded] = useState(currentGroup);
  useEffect(() => { setExpanded(currentGroup); }, [currentGroup, pathname]);

  const row = classic ? 'fluid-row' : 'new-version-nav-item';
  const link = (item: { path: keyof typeof icons; zh: string; en: string }) => {
    const Icon = icons[item.path];
    const active = section === item.path;
    const preload = () => preloadPage(item.path, classic ? 'old' : 'new');
    return <Link key={item.path} to={item.path} className={row + (active ? ' is-active' : '')}
      aria-current={active ? pathname === item.path ? 'page' : 'location' : undefined}
      onPointerEnter={preload} onFocus={preload}
      onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        onFollow();
        if (classic || pathname === item.path) return;
        event.preventDefault();
        beginSharedTransition(null, () => navigate(item.path));
      }}>
      <Icon size={18} strokeWidth={1.65} aria-hidden="true" />
      <span className={classic ? undefined : 'new-version-nav-label'}>{item[lang]}</span>
    </Link>;
  };
  return <nav ref={navRef} className={classic ? 'fluid-nav' : 'new-version-navigation'} aria-label={lang === 'zh' ? '主要导航' : 'Main navigation'}>
    {!classic && <GlidingSelection rootRef={navRef} activeSelector=".new-version-nav-item.is-active" className="nv-nav-pill" watch={`${pathname}:${collapsed}:${expanded}:${lang}`} />}
    {PRIMARY_LINKS.map(link)}
    {NAV_GROUPS.map(group => {
      const open = expanded === group.id;
      const Icon = group.id === 'machines' ? Tractor : Ellipsis;
      const id = prefix + group.id;
      return <div className="primary-nav-group" key={group.id}>
        <button type="button" className={row + (!open && currentGroup === group.id ? ' is-active' : '')}
          aria-expanded={open} aria-controls={id} onClick={() => setExpanded(open ? undefined : group.id)}>
          <Icon size={18} strokeWidth={1.65} aria-hidden="true" />
          <span>{group[lang]}</span><ChevronDown size={15} aria-hidden="true" />
        </button>
        <div id={id} className="primary-nav-children" hidden={!open}>
          {group.links.map(link)}
          {group.id === 'more' && <>
            <div className="primary-nav-setting"><span>{lang === 'zh' ? '外观' : 'Theme'}</span><ThemeSwitch /></div>
            {!classic && open && !collapsed && <div className="primary-nav-setting"><span>{lang === 'zh' ? '使用说明' : 'Help'}</span><DemoNote /></div>}
          </>}
        </div>
      </div>;
    })}
  </nav>;
}
