import { lazy } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BookOpen, Box, ChevronRight, MessageCircle, Orbit, Scan, Tractor } from 'lucide-react';
import { useLang } from '@/hooks/useLang';
import { publicAsset } from '@/lib/public-asset';
import './field-desk.css';

const Campus = lazy(() => import('./ExhibitionPage'));

export default function FieldDesk() {
  const [params] = useSearchParams();
  const zh = useLang() === 'zh';
  if (params.get('view') === 'campus' || params.has('equipment')) return <Campus />;

  const tools = [
    { to: '/knowledge?view=machine', Icon: BookOpen, title: zh ? '查机型与手册' : 'Find a manual',
      copy: zh ? '按品牌、型号与部件查找原文' : 'Browse by make, model and part' },
    { to: '/knowledge?view=graph', Icon: Orbit, title: zh ? '探索知识图谱' : 'Knowledge graph',
      copy: zh ? '按品牌聚焦，点选条目看出处' : 'Focus on a brand and trace a source' },
    { to: '/models', Icon: Box, title: zh ? '拆看整机结构' : 'Explore a machine',
      copy: zh ? '旋转三维模型，查看零部件' : 'Rotate a model and inspect parts' },
  ];
  return <div className="expo-page field-desk" data-ui-version="new">
    <section className="field-hero" aria-labelledby="desk-heading">
      <img src={publicAsset('images/field-morning.webp')} fetchPriority="high" alt="" width="2172" height="724" />
      <div>
        <span className="field-eyebrow">SIJIA</span>
        <h1 id="desk-heading">{zh ? '农机工作台' : 'Field desk'}</h1>
        <p>{zh ? '从一个故障现象开始，逐步排查原因。' : 'Start with a symptom.'}</p>
        <div className="field-actions">
          <Link to="/chat"><MessageCircle size={17} />{zh ? '开始诊断' : 'Diagnose'}</Link>
          <Link to="/?view=campus"><Scan size={17} />{zh ? '三维漫游' : '3D tour'}</Link>
        </div>
      </div>
    </section>
    <section aria-labelledby="desk-tools">
      <div className="field-head">
        <h2 id="desk-tools">{zh ? '常用工具' : 'Tools'}</h2>
        <Link to="/knowledge">{zh ? '浏览知识库' : 'Knowledge base'}<ChevronRight size={15} /></Link>
      </div>
      <div className="field-tools">
        {tools.map(({ to, Icon, title, copy }) => <Link to={to} key={to}>
          <span><Icon size={23} strokeWidth={1.7} /><ArrowUpRight size={17}/></span>
          <strong>{title}</strong><small>{copy}</small>
        </Link>)}
      </div>
    </section>
    <div className="field-directory">
      <Tractor size={24} aria-hidden="true" />
      <div><h2>{zh ? '装备目录' : 'Equipment directory'}</h2>
        <p>{zh ? '在三维园区中定位示例农机' : 'Locate example machines on the 3D campus'}</p></div>
      <Link to="/?equipment=all">{zh ? '查看目录' : 'Open directory'}<ArrowRight size={16} /></Link>
    </div>
  </div>;
}
