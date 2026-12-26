export type FieldMode = 'diagnosis' | 'search';

// Only a library query belongs in the URL. A symptom is an editable chat draft.
export function fieldIntent(mode: FieldMode, input: string) {
  const text = input.trim();
  if (mode === 'search') {
    return { path: text ? '/knowledge?' + new URLSearchParams({ q: text }) : '/knowledge' };
  }
  return { path: '/chat', state: text ? { question: text } : undefined };
}
