import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Slice } from 'lucide-react';
import { sectionForPart, sectionLink } from './route';
import { titles, type SectionMachine } from './catalog';
import './section-link.css';

export default function SectionLink({ machine, part, zh }: { machine: SectionMachine; part?: string | null; zh: boolean }) {
  const [params] = useSearchParams();
  const section = sectionForPart(machine, part);
  return <Link className="section-entry" to={sectionLink(machine, section, { part, previous: params })}>
    <Slice size={18} strokeWidth={1.7} />
    <strong>{zh ? '部件剖面' : 'Cutaways'}</strong>
    <span>{titles[section][zh ? 0 : 1]}</span><ArrowUpRight size={16} />
  </Link>;
}
