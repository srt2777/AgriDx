import { useLang } from '@/hooks/useLang';

export default function PageLoading() {
  const lang = useLang();
  const label = lang === 'zh' ? '页面加载中…' : 'Loading page…';
  return <div className="nv-skeleton" role="status" aria-live="polite">
    <p>{label}</p>
    <div className="nv-skeleton-block" aria-hidden="true"><span /><span /><span /></div>
    <div className="nv-skeleton-grid" aria-hidden="true"><i /><i /><i /></div>
  </div>;
}
