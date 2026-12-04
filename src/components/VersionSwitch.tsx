import { useId } from 'react';
import { LayoutGroup } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { useLang } from '@/hooks/useLang';
import { setUiVersion, useUiVersion, type UiVersion } from '@/hooks/useUiVersion';
import { LiquidSelection } from '@/components/ui/liquid-selection';
import { preloadPage } from '@/lib/page-loaders';
import './version-switch.css';

export default function VersionSwitch({ exhibition = false }: { exhibition?: boolean }) {
  const version = useUiVersion();
  const lang = useLang();
  const groupId = useId();
  const { pathname } = useLocation();
  const items: { id: UiVersion; zh: string; en: string }[] = [
    { id: 'new', zh: '新版', en: 'New' }, { id: 'old', zh: '旧版', en: 'Classic' },
  ];
  return <LayoutGroup id={groupId}><div className={`ui-version-switch${exhibition ? ' is-exhibition' : ''}`} role="group" aria-label={lang === 'zh' ? '切换界面版本' : 'Interface version'}>
    {items.map(item => <button type="button" key={item.id} aria-pressed={version === item.id} onPointerEnter={() => preloadPage(pathname, item.id)} onFocus={() => preloadPage(pathname, item.id)} onClick={() => setUiVersion(item.id)}>
      {version === item.id && <LiquidSelection className="ui-version-indicator" />}
      <span className="ui-version-label">{lang === 'zh' ? item.zh : item.en}</span>
    </button>)}
  </div></LayoutGroup>;
}
