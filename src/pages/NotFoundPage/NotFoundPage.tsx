import { Link } from 'react-router-dom';
import { useLang } from '@/hooks/useLang';
import { COMMAND_ROUTES, notFoundCopy } from '@/lib/command-routes';
import './not-found.css';

export default function NotFoundPage() {
  const lang = useLang();
  const copy = notFoundCopy(lang);
  return (
    <section className="not-found-card" aria-labelledby="not-found-title">
      <p>{copy.kicker}</p>
      <strong>404</strong>
      <h1 id="not-found-title">{copy.title}</h1>
      <p>{copy.note}</p>
      <nav aria-label={lang === 'zh' ? '可前往的页面' : 'Available pages'}>
        {COMMAND_ROUTES.map((item) => (
          <Link key={item.id} to={item.path}>{lang === 'zh' ? item.zh : item.en}</Link>
        ))}
      </nav>
    </section>
  );
}
