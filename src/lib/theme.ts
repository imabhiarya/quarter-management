/** App themes chosen in Settings → Appearance; applied as <html data-theme data-motion>. Styles: src/themes.css. */
export const THEMES = [
  { id: 'classic', name: 'Classic', tagline: 'The original AWAS look – maroon header, colourful menu', swatches: ['#6b0d2e', '#f8fafc', '#ec4899', '#8b5cf6'] },
  { id: 'aurora', name: 'Aurora Glass', tagline: 'Dark, frosted glass, floating neon lights', swatches: ['#070b19', '#7c3aed', '#22d3ee', '#f472b6'] },
  { id: 'tiranga', name: 'Tiranga Sunrise', tagline: 'Light and warm – saffron, white, green with maroon', swatches: ['#ff9933', '#fffaf2', '#138808', '#7a1338'] },
  { id: 'bento', name: 'Bento Colour', tagline: 'Bright and clean – indigo with pastel colours', swatches: ['#f5f6fb', '#6366f1', '#10b981', '#f59e0b'] },
  { id: 'midnight', name: 'Midnight Maroon', tagline: 'Deep maroon, premium, gold accents', swatches: ['#12050b', '#7a1040', '#f5c26b', '#8b5cf6'] },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];

const KEY = 'awas.theme';

export function applyTheme(theme: string | undefined, motion: boolean | undefined) {
  const t = THEMES.some((x) => x.id === theme) ? (theme as ThemeId) : 'classic';
  const root = document.documentElement;
  if (t === 'classic') delete root.dataset.theme;
  else root.dataset.theme = t;
  root.dataset.motion = motion === false ? 'off' : 'on';
  try {
    localStorage.setItem(KEY, JSON.stringify({ theme: t, motion: motion !== false }));
  } catch {
    /* not remembered – the server value is applied after loading */
  }
}

/** Applies the last known theme straight away (before the server answers), so the page does not flash. */
export function applyCachedTheme() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (c) applyTheme(c.theme, c.motion);
  } catch {
    /* nothing cached */
  }
}
