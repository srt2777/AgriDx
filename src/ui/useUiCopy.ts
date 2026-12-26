import { useCallback } from 'react';
import { useLang } from '@/hooks/useLang';

// Evidence, component names and version strings are displayed verbatim.
const format = (text: string) => text;

export function useUiCopy(language?: string) {
  const currentLang = useLang();
  const lang = language ?? currentLang;
  const t = useCallback((zh: string, en: string) => lang === 'zh' ? zh : en, [lang]);
  return { t, format, separator: ' · ' };
}
