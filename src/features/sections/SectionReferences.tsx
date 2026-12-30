import { archiveLink } from '../../../shared/library-citation';
import { augustSource } from '../../../shared/service-topics';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, BookOpen, ChevronDown, Newspaper } from 'lucide-react';
import { manualTopics, jdSource, t70Article, t70Source } from './catalog';
import type { SectionProps } from './SectionPage';

export function SectionReferences({ machine, section, zh }: SectionProps) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const electric = machine === 't70';
  const location = useLocation();
  const navigate = useNavigate();
  // Keep the reader's edition on the cutaway history entry, so opening an
  // evidence card and returning does not silently reset to September.
  function selectEdition(illustrationSource: string) {
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, preventScrollReset: true,
      state: { ...location.state, illustrationSource } });
  }
  const earlier = !electric && manualTopics(section, augustSource).length > 0;
  const august = earlier && location.state?.illustrationSource === augustSource;
  const edition = august ? augustSource : jdSource;
  const book = august ? 'OMAL232272' : 'OMAL249104';
  const pages = electric ? [] : manualTopics(section, edition);
  if (!pages.length && !electric) return null;
  return <details className="section-sources">
    <summary>{electric ? <Newspaper size={17} /> : <BookOpen size={17} />}
      <span>{electric ? t('报道与资料范围', 'Article and scope') : t('对应手册', 'Related manual')}</span>
      <small>{electric ? '2025.04.14' : book}</small><ChevronDown size={15} />
    </summary>
    {electric ? <>
      <p>{t('湖北省农业农村厅刊载的报道介绍了北斗定位和前置毫米波雷达。报道没有提供电池接线、电机图纸或电路板针脚。',
        'The public report describes BeiDou and a front radar. It supplies no battery wiring, motor drawings or PCB pinout.')}</p>
      <a href={t70Article} target="_blank" rel="noopener noreferrer">
        {t('查看报道第 6 段', 'Read paragraph 6')}<ArrowUpRight size={15} /></a>
      <Link to="/knowledge?collection=all&entry=HH-T70-002">
        {t('无人作业的资料边界', 'Autonomous operation limits')}<ArrowUpRight size={15} /></Link>
      <code>{t70Source}</code>
    </> : <>
      {earlier && <div className="section-edition" role="group" aria-label={t('手册版次', 'Manual edition')}>
        <button type="button" aria-pressed={!august} onClick={() => selectEdition(jdSource)}>OMAL249104</button>
        <button type="button" aria-pressed={august} onClick={() => selectEdition(augustSource)}>OMAL232272</button>
      </div>}
      <p>{august ? t('2026 年 8 月 3 日中国版，适用于 6M-2104(G4) 等机型。封面未列序列号段，请核对 PIN、发动机、变速箱和选装配置。剖面仅示意结构。',
        '3 Aug 2026 China edition, including the 6M-2104(G4). The cover gives no serial range. Verify the PIN, engine, transmission and options. The model is illustrative.')
        : t('手册为 6M-2104(G4) 等机型的 2026 年 9 月 15 日版，整机序列号从 100001 起。下列页码按这版查阅。剖面未按原厂零件图复刻。',
        '15 Sep 2026 edition, including the 6M-2104(G4) from serial 100001. Page numbers refer to this edition. The model is illustrative.')}</p>
      {pages.map(({ id, title, pages, printed }) => <Link to={archiveLink(id, edition)!} key={id} state={{ fromCutaway: true }}>
        <span>{title[zh ? 0 : 1]}<small>PDF {pages} · {printed}</small></span><ArrowUpRight size={15} />
      </Link>)}
      <code>{edition}</code>
    </>}
  </details>;
}
