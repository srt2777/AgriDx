import { lazy, useId, useState } from 'react';
import { LayoutGroup } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, MessagesSquare, Scan, Search, Tractor, Wheat } from 'lucide-react';
import { LiquidSelection } from '@/components/ui/liquid-selection';
import { MAX_QUESTION_LENGTH } from '@/features/chat/limits';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import { useLang } from '@/hooks/useLang';
import { publicAsset } from '@/lib/public-asset';
import { fieldIntent, type FieldMode } from './field-intent';
import { FieldArt } from './FieldArt';
import { deviceTitle, exhibit, exhibitPath } from '@/features/campus-equipment/inspection';
import './field-desk.css';

const Campus = lazy(() => import('./ExhibitionPage'));
const EquipmentGallery = lazy(() => import('@/features/campus-equipment/EquipmentGallery'));

function FieldPrompt({ zh }: { zh: boolean }) {
  const navigate = useNavigate();
  const group = useId();
  const [mode, setMode] = useState<FieldMode>('diagnosis');
  const [drafts, setDrafts] = useState({ diagnosis: '', search: '' });
  useUpdateBlocker('/', Boolean(drafts.diagnosis.trim() || drafts.search.trim()));
  const search = mode === 'search';
  const choices = [
    ['diagnosis', MessagesSquare, zh ? '智能诊断' : 'Diagnose'],
    ['search', Search, zh ? '查资料' : 'Search'],
  ] as const;
  const hint = search ? (zh ? '输入机型、部件或故障码' : 'Model or fault code')
    : (zh ? '例如，拖拉机启动后冒黑烟' : 'Black smoke on start');
  return <form className="field-prompt" onSubmit={event => {
    event.preventDefault();
    const { path, state } = fieldIntent(mode, drafts[mode]);
    navigate(path, { state });
  }}>
    <LayoutGroup id={group}>
      <div className="field-modes" role="group" aria-label={zh ? '选择任务' : 'Choose a task'}>
        {choices.map(([id, Icon, title]) => <button type="button" key={id} aria-pressed={mode === id}
          onClick={() => setMode(id)}>
          {mode === id && <LiquidSelection />}
          <Icon size={16} aria-hidden="true" /><span>{title}</span>
        </button>)}
      </div>
    </LayoutGroup>
    <div className="field-input">
      <input type={search ? 'search' : 'text'} enterKeyHint={search ? 'search' : 'go'}
        aria-label={search ? (zh ? '搜索知识库' : 'Search knowledge') : (zh ? '描述农机故障' : 'Describe the symptom')}
        value={drafts[mode]} autoComplete="off" placeholder={hint} maxLength={search ? 100 : MAX_QUESTION_LENGTH}
        onChange={event => setDrafts({ ...drafts, [mode]: event.currentTarget.value })} />
      <button type="submit">{search ? (zh ? '搜索' : 'Find') : (zh ? '去诊断' : 'Review')}
        <ChevronRight size={17} aria-hidden="true" /></button>
    </div>
  </form>;
}

export default function FieldDesk() {
  const [params] = useSearchParams();
  const zh = useLang() === 'zh';
  if (params.get('view') === 'campus') return <Campus />;
  if (params.has('equipment')) return <EquipmentGallery />;

  const tools = [
    { to: '/knowledge?view=machine', art: 'book', title: zh ? '机型手册' : 'Manuals',
      copy: zh ? '按品牌和型号查原文' : 'Find sources by model' },
    { to: '/knowledge?view=graph', art: 'orbit', title: zh ? '知识图谱' : 'Knowledge graph',
      copy: zh ? '从品牌星团探索知识点' : 'Explore points by brand' },
    { to: '/models', art: 'parts', title: zh ? '整机拆解' : 'Machine models',
      copy: zh ? '旋转模型，查看零部件' : 'Rotate and inspect parts' },
  ] as const;
  return <div className="expo-page field-desk" data-ui-version="new">
    <section className="field-hero" aria-labelledby="desk-heading">
      <img src={publicAsset('images/field-morning.webp')} fetchPriority="high" alt="" width="2172" height="724" />
      <div className="field-intro">
        <span className="field-eyebrow"><Wheat size={20} aria-hidden="true" />SIJIA</span>
        <h1 id="desk-heading">{zh ? '农机工作台' : 'Field desk'}</h1>
        <FieldPrompt zh={zh} />
      </div>
    </section>
    <section aria-labelledby="desk-tools">
      <div className="field-head">
        <h2 id="desk-tools">{zh ? '常用工具' : 'Tools'}</h2>
        <Link to="/knowledge">{zh ? '浏览知识库' : 'Knowledge base'}<ChevronRight size={15} /></Link>
      </div>
      <div className="field-tools">
        {tools.map(({ to, art, title, copy }) => <Link to={to} key={to} data-art={art}>
          <FieldArt kind={art} />
          <strong>{title}</strong><small>{copy}</small>
          <ArrowUpRight className="field-link-mark" size={18} aria-hidden="true" />
        </Link>)}
      </div>
    </section>
    <section aria-labelledby="field-machines">
      <div className="field-directory">
        <Tractor size={23} aria-hidden="true" />
        <h2 id="field-machines">{zh ? '农机展厅' : 'Gallery'}</h2>
        <Link to="/?equipment=all">{zh ? '全部展机' : 'All machines'}<ChevronRight size={16} /></Link>
        <Link to="/?view=campus"><Scan size={16} />{zh ? '园区漫游' : '3D tour'}</Link>
      </div>
      <div className="field-showcase">
        {['a1', 'c1', 'b3'].map(id => {
          const item = exhibit(id)!;
          return <Link key={id} to={'/?equipment=' + id}>
            <img loading="lazy" src={publicAsset(exhibitPath(item.id, 'webp'))} width="960" height="662" alt="" />
            <strong>{deviceTitle(item, zh)}</strong>
            <ArrowUpRight size={17} aria-hidden="true" />
          </Link>;
        })}
      </div>
    </section>
  </div>;
}
