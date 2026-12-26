import ListPager from '@/components/ListPager';
import { useUiCopy } from '@/ui/useUiCopy';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, ChevronDown, ExternalLink, History } from 'lucide-react';
import history from 'virtual:agridx-version-history';
import { version } from '../../../package.json';
import { useLang } from '@/hooks/useLang';
import { UI_RELEASE } from '@/lib/ui-versions';
import { gatewayHashStatus, gatewayMeetsRequirements, type GatewayIdentity } from '../../dev-preview/gateway-compat';
import './version-history.css';

const labels: Record<string, [string, string]> = {
  knowledge: ['知识更新', 'Knowledge'], fix: ['问题修复', 'Fix'],
  maintenance: ['架构与维护', 'Maintenance'], feature: ['新增功能', 'Feature'],
  breaking: ['不兼容更新', 'Breaking'],
};
function Markdown({ children }: { children: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => {
      const resolved = href && !/^[a-z]+:|^\/\/|^#/i.test(href)
        ? 'https://github.com/' + history.repository + '/blob/' + (typeof __AGRIDX_BUILD_COMMIT__ !== 'undefined' && __AGRIDX_BUILD_COMMIT__ || 'main') + '/' + href
        : href;
      return <a href={resolved} target="_blank" rel="noopener noreferrer">{children}</a>;
    },
  }}>{children}</ReactMarkdown>;
}

const HISTORY_PAGE_SIZE = 20;

export default function VersionHistoryPage() {
  const lang = useLang();
  const [includeLegacy, setIncludeLegacy] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [gateway, setGateway] = useState<GatewayIdentity | null>(null);
  useEffect(() => {
    if (typeof __AGRIDX_DEV_PREVIEW__ === 'undefined' || !__AGRIDX_DEV_PREVIEW__) return;
    const controller = new AbortController();
    void fetch('/api/health', { cache: 'no-store', signal: controller.signal }).then(response => response.ok ? response.json() : null).then(value => { if (!controller.signal.aborted) setGateway(value); }).catch(() => { if (!controller.signal.aborted) setGateway(null); });
    return () => controller.abort();
  }, []);
  const { t, format, separator } = useUiCopy(lang);
  const missing = t('未记录', 'Not recorded');
  const commit = typeof __AGRIDX_BUILD_COMMIT__ !== 'undefined' ? __AGRIDX_BUILD_COMMIT__ : '';
  const requirements = typeof __AGRIDX_GATEWAY_REQUIRED__ === 'undefined' ? { minimumSchema: 2, capabilities: ['onboarding', 'modelList', 'validationState', 'readiness', 'customEndpoint'], sourceHash: '' } : __AGRIDX_GATEWAY_REQUIRED__;
  const gatewayHash = gatewayHashStatus(gateway, requirements.sourceHash);
  const filter = search.trim().toLowerCase();
  const releases = history.releases.filter(item => !item.draft && (includeLegacy || !item.legacy) &&
    (!filter || [item.version, item.date, item.summary, item.details, item.knowledge, item.compatibility, item.verification,
      item.deployment, ...item.prs].some(text => text?.toLowerCase().includes(filter))));
  const active = Math.min(page, Math.max(1, Math.ceil(releases.length / HISTORY_PAGE_SIZE)));
  const offset = (active - 1) * HISTORY_PAGE_SIZE;
  const drafts = history.releases.filter(item => item.draft);
  return <section className="version-history-page" aria-labelledby="history-title">
    <Link className="history-back" to="/"><ArrowLeft size={18} />{t('返回首页', 'Back to home')}</Link>
    <header className="history-heading">
      <span className="history-eyebrow"><History size={16} />{format('SIJIA · CHANGELOG')}</span>
      <h1 id="history-title">{t('版本历史记录', 'Version history')}</h1>
      <p>{t('每次更新的内容、资料变化与验证记录，按版本完整保留。', 'Changes, knowledge updates and recorded verification for each version.')}</p>
    </header>
    <div className="history-build" aria-label={t('当前构建', 'Current build')}>
      <div><span>{t('当前界面版本', 'Current UI version')}</span><strong>{UI_RELEASE}</strong></div>
      <div><span>{t('当前项目构建版本', 'Project build version')}</span><strong>v{version}</strong></div>
      <div><span>{t('构建提交', 'Build commit')}</span>{commit
        ? <a href={'https://github.com/' + history.repository + '/commit/' + commit} target="_blank" rel="noopener noreferrer"><code>{commit}</code><ExternalLink size={14} /></a>
        : <strong>{missing}</strong>}</div>
      <p>{t('日期为日志记录日期（上海时区），不等同于实际上线时间。部署文字仅为当时记录；当前构建不证明正式站已更新。', 'Dates follow the recorded Shanghai date, not a verified go-live time. Deployment notes are historical evidence; this build does not prove production is updated.')}</p>
      {typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__ && <p>{!gateway
        ? t('开发网关状态未验证，请检查连接。', 'Development gateway status is unverified; check the connection.')
        : gatewayMeetsRequirements(gateway, requirements)
        ? t(`开发网关 ${gateway?.gatewayVersion || '版本未知'}；源码一致性：${gatewayHash === 'match' ? '一致' : gatewayHash === 'mismatch' ? '不一致，需重新部署网关' : '未验证'}。`, `Development gateway ${gateway?.gatewayVersion || 'unknown'}; source: ${gatewayHash === 'match' ? 'matches' : gatewayHash === 'mismatch' ? 'differs, redeploy gateway' : 'unverified'}.`)
        : t(`开发网关 ${gateway?.gatewayVersion || '版本未知'} 未满足前端要求（schema ≥ ${requirements.minimumSchema}），需重新部署网关。`, `Development gateway ${gateway?.gatewayVersion || 'unknown'} does not meet frontend requirements (schema ≥ ${requirements.minimumSchema}); redeploy the gateway.`)}</p>}
    </div>
    <div className="history-toolbar">
      <span role="status">{t('版本从新到旧', 'Newest first')}{separator}{releases.length}</span>
      <input type="search" value={search} maxLength={100} aria-label={t('搜索版本记录', 'Search version history')}
        onChange={event => { setSearch(event.target.value); setPage(1); }}
        placeholder={t('版本号、日期或改动', 'Version, date or change')} />
      <label><input type="checkbox" checked={includeLegacy} onChange={event => { setIncludeLegacy(event.target.checked); setPage(1); }} />{t('包含 v2 历史', 'Include v2 history')}</label>
      <ListPager label={t('版本记录分页', 'Version pages')} page={active} size={HISTORY_PAGE_SIZE} count={releases.length} onChange={setPage} />
    </div>
    {!releases.length && <p>{t('没有找到匹配的版本记录。', 'No matching version found.')}</p>}
    <div className="history-list">{releases.slice(offset, offset + HISTORY_PAGE_SIZE).map(item => <article className="history-entry" key={item.id}>
      <div className="history-entry-heading">
        <h2>{item.version}</h2>
        <div>{item.version === version && <span className="history-current">{t('当前构建', 'Current build')}</span>}<span className="history-kind">{item.kind ? labels[item.kind]?.[lang === 'zh' ? 0 : 1] || item.kind : t('类型未记录', 'Type not recorded')}</span></div>
        {item.date ? <time dateTime={item.date}>{item.date}</time> : <span className="history-date">{t('日期未记录', 'Date not recorded')}</span>}
      </div>
      <p className="history-summary">{item.summary || missing}</p>
      <details className="history-details" open={expanded.has(item.id)} onToggle={event => {
        const open = event.currentTarget.open;
        setExpanded(previous => { const next = new Set(previous); if (open) next.add(item.id); else next.delete(item.id); return next; });
      }}>
        <summary>{t('查看详细系统记录', 'View detailed record')}<ChevronDown size={18} /></summary>
        {expanded.has(item.id) && <div className="history-detail-body">
          <div className="history-markdown"><h3>{t('详细改动（日志原文）', 'Detailed changes (original log)')}</h3><Markdown>{item.details}</Markdown></div>
          {([
            ['knowledge', t('知识库变化', 'Knowledge changes')],
            ['compatibility', t('兼容性', 'Compatibility')],
            ['verification', t('验证结果', 'Verification')],
            ['deployment', t('部署记录（当时记录）', 'Deployment (historical record)')],
          ] as const).map(([field, label]) => <div className="history-markdown history-evidence" key={field}><h3>{label}</h3>{item[field] ? <Markdown>{item[field]}</Markdown> : <p>{missing}</p>}</div>)}
          <div className="history-prs"><h3>{t('关联 PR（日志中明确链接）', 'PR links recorded in the log')}</h3>{item.prs.length ? item.prs.map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{url.replace('https://github.com/', '')}<ExternalLink size={14} /></a>) : <p>{missing}</p>}</div>
        </div>}
      </details>
    </article>)}</div>
    <details className="history-archive">
      <summary>{t('历史编号说明与草稿', 'Historical numbering and drafts')}</summary>
      <p>{t('v2 是保留的前代项目记录。草稿分支不计入正式版本列表；版本协调及改号说明以 CHANGELOG 原文为准。', 'v2 records belong to the preceding project. Draft branches are excluded from the release list. See the original changelog for historical renumbering.')}</p>
      <a href={'https://github.com/' + history.repository + '/blob/' + (commit || 'main') + '/CHANGELOG.md'} target="_blank" rel="noopener noreferrer">{t('查看完整 CHANGELOG', 'Read full CHANGELOG')} <ExternalLink size={14} /></a>
      {drafts.map(item => <details key={item.id}><summary>{t('历史草稿', 'Historical draft')} {item.version}{separator}{item.date || missing}</summary><div className="history-markdown"><Markdown>{item.details}</Markdown></div></details>)}
    </details>
  </section>;
}

