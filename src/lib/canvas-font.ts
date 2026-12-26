let family: string | undefined;

/** Canvas 2D does not resolve CSS variables. Read the immutable typeface once, outside the frame loop. */
export function canvasFont() {
  if (family) return family;
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return 'system-ui, sans-serif';
  family = getComputedStyle(document.documentElement).getPropertyValue('--ui-font').trim();
  return family || 'system-ui, sans-serif';
}
