import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Download, Search, X } from 'lucide-react';
import type { ChatMessage } from '@/features/chat/session';
import { findInThread, threadReport } from '@/features/chat/thread-tools';

type Props = {
  messages: ChatMessage[];
  t: (zh: string, en: string) => string;
  thread: RefObject<HTMLElement | null>;
  busy: boolean;
};

export function ThreadTools({ messages, t, thread, busy }: Props) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [offset, setOffset] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = open ? findInThread(messages, term) : [];
  const index = matches.length ? offset % matches.length : 0;
  const active = matches[index];

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !form.current?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (active === undefined) return;
    const row = thread.current?.querySelector<HTMLElement>('[data-chat-index="' + active + '"]');
    if (!row) return;
    row.dataset.found = 'true';
    row.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    return () => { delete row.dataset.found; };
  }, [active, thread]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const move = (delta: number) => {
    if (matches.length) setOffset((index + delta + matches.length) % matches.length);
  };
  const save = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF', threadReport(messages, t)], { type: 'text/plain;charset=UTF-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AgriDx-' + new Date().toISOString().slice(0, 10) + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const label = t('查找或导出本次对话', 'Find or export this conversation');
  return <>
    <button type="button" ref={trigger} className="thread-find-trigger" onClick={() => setOpen(!open)}
      aria-label={label} title={label} aria-expanded={open} aria-controls={open ? 'thread-tools' : undefined}>
      <Search size={17} aria-hidden="true" />
    </button>
    {open && <div id="thread-tools" className="thread-tools" role="search" aria-label={label} ref={form}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        if (event.key === 'Enter' && event.target === input.current && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          move(event.shiftKey ? -1 : 1);
        }
      }}>
      <div className="thread-find-row">
        <input ref={input} type="search" value={term} maxLength={120} aria-label={t('查找本次对话', 'Search this conversation')}
          placeholder={t('查找问题、回答或条目编号', 'Search text or entry ID')}
          onChange={event => { setTerm(event.target.value); setOffset(0); }} />
        <output aria-live="polite">{term.trim() ? (matches.length ? index + 1 + ' / ' + matches.length : '0') : ''}</output>
        <button type="button" aria-label={t('上一条', 'Previous match')} onClick={() => move(-1)} disabled={!matches.length}><ChevronUp size={16} /></button>
        <button type="button" aria-label={t('下一条', 'Next match')} onClick={() => move(1)} disabled={!matches.length}><ChevronDown size={16} /></button>
        <button type="button" aria-label={t('关闭查找', 'Close search')} onClick={close}><X size={16} /></button>
      </div>
      <button type="button" className="thread-save" disabled={busy} onClick={save}>
        <Download size={15} aria-hidden="true" />{t('导出对话与来源', 'Export conversation and sources')}
      </button>
    </div>}
  </>;
}
