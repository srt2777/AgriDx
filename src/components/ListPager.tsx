import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLang } from '@/hooks/useLang';

interface Props {
  count: number;
  page: number;
  size: number;
  label: string;
  onChange: (page: number) => void;
}

export default function ListPager({ count, page, size, label, onChange }: Props) {
  const zh = useLang() === 'zh';
  const pages = Math.ceil(count / size);
  if (pages < 2) return null;
  return <nav className="list-pager" aria-label={label}>
    <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}
      aria-label={zh ? '上一页' : 'Previous page'}><ChevronLeft size={17} aria-hidden="true" /></button>
    <select value={page} aria-label={zh ? '跳到指定页' : 'Go to page'} onChange={event => onChange(Number(event.target.value))}>
      {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>
        {zh ? `第 ${i + 1} / ${pages} 页` : `Page ${i + 1} of ${pages}`}
      </option>)}
    </select>
    <button type="button" disabled={page === pages} onClick={() => onChange(page + 1)}
      aria-label={zh ? '下一页' : 'Next page'}><ChevronRight size={17} aria-hidden="true" /></button>
  </nav>;
}
