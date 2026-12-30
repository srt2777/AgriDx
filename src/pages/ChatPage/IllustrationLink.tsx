import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { machineNames, titles } from '../../../shared/cutaway-guide';
import { parseIllustration } from '../../../shared/section-links';
import { partGuide } from '../../../shared/section-parts';
import { sectionLink } from '../../features/sections/route';
import { still } from '../../features/sections/stills';

export function IllustrationLink({ value, t, source }: {
  value: unknown;
  source?: string;
  t: (zh: string, en: string) => string;
}) {
  const target = parseIllustration(value);
  if (!target) return null;
  const { machine, section, piece } = target;
  const part = Object.values(partGuide[section]).find(p => p.id === piece);
  const label = t(...titles[section]) + (part ? ' · ' + t(...part.label) : '');
  return <Link className="chat-illustration" to={sectionLink(machine, section, { piece })}
    state={{ sectionOrigin: 'chat', illustrationSource: source }} aria-label={t('查看剖面', 'Explore cutaway') + ' · ' + label}>
    <img src={still(section)} alt="" width={90} height={60} loading="lazy" decoding="async" />
    <span><strong>{label}</strong>
      <small>{t(...machineNames[machine])} · {t('原理示意', 'Illustrative model')}</small>
    </span>
    <ArrowUpRight size={18} aria-hidden="true" />
  </Link>;
}
