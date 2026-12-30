import ListPager from '@/components/ListPager';
import { useUiCopy } from '@/ui/useUiCopy';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, ChevronDown, ExternalLink, History, GitCommitHorizontal, Layers2, ListOrdered } from 'lucide-react';
import history from 'virtual:agridx-version-history';
import { version } from '../../../package.json';
import { useLang } from '@/hooks/useLang';
import { groupReleases, topics, type Release, type ReleaseGroup } from '@/features/updates/release-groups';
import { UI_RELEASE } from '@/lib/ui-versions';
import { gatewayHashStatus, gatewayCompatibility, type GatewayIdentity } from '../../dev-preview/gateway-compat';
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

const HISTORY_PAGE_SIZE = 16;

function ReleaseText({ item, nested = false }: { item: Release; nested?: boolean }) {
  const { t } = useUiCopy();
  const [open, setOpen] = useState(false);
  return <details className="history-details" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{nested ? <><b>v{item.version}</b><span>{item.summary || t('未记录摘要', 'No summary')}</span></> :
      <span>{t('改动和验证记录', 'Changes and verification')}</span>}
      <ChevronDown size={16} aria-hidden="true" /></summary>
    {open && <div className="history-detail-body history-markdown"><Markdown>{item.details}</Markdown></div>}
  </details>;
}

function RecordGroup({ group }: { group: ReleaseGroup }) {
  const { t } = useUiCopy();
  const { topic, records } = group;
  const latest = records[0];
  const one = records.length === 1;
  const [open, setOpen] = useState(false);
  const range = one ? 'v' + latest.version : 'v' + records[records.length - 1].version + ' – v' + latest.version;
  const label = latest.kind && labels[latest.kind] || (['类型未记录', 'Type not recorded'] as const);
  return <article className="history-entry" data-current={latest.version === version || undefined}>
    <div className="history-entry-heading">
      <h2>{!one && topic ? t(topics[topic][0], topics[topic][1]) : range}</h2>
      {latest.version === version && <span className="history-current">{t('当前构建', 'Current build')}</span>}
      <span className="history-kind">{one ? t(label[0], label[1]) : range}</span>
      {latest.date ? <time dateTime={latest.date}>{latest.date}</time> : <span>{t('日期未记录', 'Undated')}</span>}
    </div>
    {one ? <>
      <p className="history-summary">{latest.summary || t('摘要未记录', 'No summary')}</p>
      <ReleaseText item={latest} />
    </> : <>
      <ul className="history-highlights">{records.slice(0, 2).map(item =>
        <li key={item.id}>{item.summary || 'v' + item.version}</li>)}</ul>
      <details className="history-details history-series" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>{t('展开同组 ' + records.length + ' 个版本', 'View all ' + records.length + ' versions')}
          <ChevronDown size={16} aria-hidden="true" /></summary>
        {open && records.map(item => <ReleaseText key={item.id} item={item} nested />)}
      </details>
    </>}
  </article>;
}

function GatewayDetails({ gateway }: { gateway: GatewayIdentity | null }) {
  const { t } = useUiCopy();
  const requirements = typeof __AGRIDX_GATEWAY_REQUIRED__ === 'undefined' ? null : __AGRIDX_GATEWAY_REQUIRED__;
  if (!requirements || !gateway) return t('开发网关状态未验证。', 'Development gateway status is unverified.');
  const version = gateway.gatewayVersion || t('版本未知', 'version unknown');
  const result = gatewayCompatibility(gateway, requirements);
  if (result.status === 'unknown') return t('开发网关未返回完整的兼容信息。', 'Gateway compatibility details are incomplete.');
  if (result.status === 'schema') return t(
    `开发网关 ${version} 的接口版本为 ${gateway.schemaVersion}，此构建需要 ${requirements.minimumSchema} 或更高版本。`,
    `Development gateway ${version} uses schema ${gateway.schemaVersion}. This build requires ${requirements.minimumSchema} or later.`);
  if (result.status === 'missing') {
    const features = result.missing.map(name => name === 'customEndpoint' ? t('自定义模型接口', 'custom model endpoints') : name);
    return t(`开发网关 ${version} 暂不支持${features.join('、')}。`, `Development gateway ${version} does not support ${features.join(', ')}.`);
  }
  const hash = gatewayHashStatus(gateway, requirements.sourceHash);
  const source = hash === 'match' ? t('源码一致', 'source matches')
    : hash === 'mismatch' ? t('源码与此构建不同', 'source differs from this build') : t('源码未验证', 'source unverified');
  return t(`开发网关 ${version}，${source}。`, `Development gateway ${version}, ${source}.`);
}

export default function VersionHistoryPage() {
  const lang = useLang();
  const [includeLegacy, setIncludeLegacy] = useState(false);
  const [search, setSearch] = useState('');
  const [grouped, setGrouped] = useState(true);
  const [page, setPage] = useState(1);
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
  const groups = useMemo(() => groupReleases(history.releases, { grouped, search, includeLegacy }), [grouped, search, includeLegacy]);
  const count = groups.reduce((sum, group) => sum + group.records.length, 0);
  const active = Math.min(page, Math.max(1, Math.ceil(groups.length / HISTORY_PAGE_SIZE)));
  const offset = (active - 1) * HISTORY_PAGE_SIZE;
  const drafts = history.releases.filter(item => item.draft);
  const searching = Boolean(search.trim());
  return <section className="version-history-page" aria-labelledby="history-title">
    <Link className="history-back" to="/"><ArrowLeft size={18} />{t('返回首页', 'Back to home')}</Link>
    <header className="history-heading">
      <span className="history-eyebrow"><History size={16} />{format('SIJIA · CHANGELOG')}</span>
      <h1 id="history-title">{t('版本历史', 'Release history')}</h1>
      <p>{t('同一天的连续更新按功能归组。搜索版本号可查看原始记录。', 'Browse related changes from the same day or search individual releases.')}</p>
    </header>
    <details className="history-build">
      <summary><GitCommitHorizontal size={21} /><span>{t('当前项目', 'Current build')}</span><strong>v{version}</strong>
        <span>{t('界面', 'Interface')} {UI_RELEASE}</span>
        <span className="history-build-label">{t('构建详情', 'Build info')}</span><ChevronDown size={16} /></summary>
      <div>{t('构建提交', 'Commit')}{commit
        ? <a href={'https://github.com/' + history.repository + '/commit/' + commit} target="_blank" rel="noopener noreferrer"><code>{commit}</code><ExternalLink size={14} /></a>
        : <strong>{missing}</strong>}</div>
      <p>{t('日期采用上海时区。日志保留当时的部署记录，正式站状态需单独核对。', 'Log dates use Shanghai time. Historical deployment notes do not establish the current production version.')}</p>
      {typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__ && <p><GatewayDetails gateway={gateway} /></p>}
    </details>
    <div className="history-toolbar">
      <div className="history-switch" role="group" aria-label={t('查看方式', 'View')}>
        <button type="button" aria-pressed={grouped && !searching} disabled={searching} onClick={() => { setGrouped(true); setPage(1); }}>
          <Layers2 size={16} />{t('按功能', 'Grouped')}</button>
        <button type="button" aria-pressed={!grouped || searching} disabled={searching} onClick={() => { setGrouped(false); setPage(1); }}>
          <ListOrdered size={16} />{t('逐版', 'Each release')}</button>
      </div>
      <input type="search" value={search} maxLength={100} aria-label={t('搜索版本记录', 'Search version history')}
        onChange={event => { setSearch(event.target.value); setPage(1); }}
        placeholder={t('版本号、日期或改动', 'Version, date or change')} />
      <label><input type="checkbox" checked={includeLegacy} onChange={event => { setIncludeLegacy(event.target.checked); setPage(1); }} />{t('包含 v2', 'Include v2')}</label>
    </div>
    <div className="history-page-control">
      <span role="status">
        {t(count + ' 个版本', count === 1 ? '1 release' : count + ' releases')}
        {groups.length < count && separator + t(groups.length + ' 组', groups.length === 1 ? '1 group' : groups.length + ' groups')}
      </span>
      <ListPager label={t('版本记录分页', 'Version pages')} page={active} size={HISTORY_PAGE_SIZE} count={groups.length} onChange={setPage} />
    </div>
    {!groups.length && <p>{t('没有找到匹配的版本记录。', 'No matching version found.')}</p>}
    <div className="history-list">{groups.slice(offset, offset + HISTORY_PAGE_SIZE).map(group =>
      <RecordGroup key={group.records[0].id + '-' + group.records.length} group={group} />)}</div>
    <details className="history-archive">
      <summary>{t('历史编号说明与草稿', 'Historical numbering and drafts')}</summary>
      <p>{t('v2 是保留的前代项目记录。草稿分支不计入正式版本列表。版本协调及改号说明以 CHANGELOG 原文为准。', 'v2 records belong to the preceding project. Draft branches are excluded from the release list. See the original changelog for historical renumbering.')}</p>
      <a href={'https://github.com/' + history.repository + '/blob/' + (commit || 'main') + '/CHANGELOG.md'} target="_blank" rel="noopener noreferrer">{t('查看更新日志', 'Read full CHANGELOG')} <ExternalLink size={14} /></a>
      {drafts.map(item => <details key={item.id}><summary>{t('历史草稿', 'Historical draft')} {item.version}{separator}{item.date || missing}</summary><div className="history-markdown"><Markdown>{item.details}</Markdown></div></details>)}
    </details>
  </section>;
}
