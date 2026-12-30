import { lazy, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Link, useSearchParams } from 'react-router-dom';
import { machineNames, type Section, type SectionMachine } from './catalog';
import { tractorLink } from './route';

export type SectionProps = { machine: SectionMachine; section: Section; zh: boolean };
const SectionBench = lazy(() => import('./SectionBench'));

export default function SectionPage(props: SectionProps) {
  const [params] = useSearchParams();
  const { machine, section, zh } = props;
  const home = <Link to={tractorLink(machine, params)}>{machineNames[machine][zh ? 0 : 1]}</Link>;
  return <ErrorBoundary fallback={<p role="alert">{zh ? '剖面加载失败，请返回整机。' : 'Unable to load cutaway. Return to machine.'} {home}</p>}>
    <Suspense fallback={<p role="status">{home} · {zh ? '正在载入剖面…' : 'Loading cutaway…'}</p>}>
      <SectionBench key={machine + '/' + section} {...props} />
    </Suspense>
  </ErrorBoundary>;
}
