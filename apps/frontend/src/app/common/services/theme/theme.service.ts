import { DOCUMENT, effect, inject, Service, signal } from '@angular/core';

export const THEME_COLORS = ['zinc', 'blue', 'emerald', 'rose', 'amber', 'violet'] as const;
export const THEME_MODES = ['system', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
/** A preset palette, or `custom` (the hex in `customColor`) */
export type ThemeColor = (typeof THEME_COLORS)[number] | 'custom';

/** Tokens a custom colour sets on <html> (presets set them in styles.css) */
const CUSTOM_TOKENS = ['--primary', '--chart-1', '--sidebar-primary'];
const FOREGROUND_TOKENS = ['--primary-foreground', '--sidebar-primary-foreground'];

/**
 * Readable text on a colour: near-black on light colours, white on dark ones.
 * @param hex `#rrggbb`
 */
export const foregroundFor = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? 'oklch(0.205 0 0)' : 'oklch(0.985 0 0)';
};

/**
 * The colour palette (localStorage `theme-color`, `data-theme` on <html>);
 * `custom` stores its hex in `theme-custom` and sets the primary tokens
 * inline. Light / dark / system is `mode` (localStorage
 * `theme`). Both are switched in the account menu. index.html applies all three keys before Angular boots (no
 * flash).
 */
@Service()
export class ThemeService {
  private readonly _root = inject(DOCUMENT).documentElement;
  private readonly _media = inject(DOCUMENT).defaultView?.matchMedia?.(
    '(prefers-color-scheme: dark)',
  );
  private readonly _systemDark = signal(!!this._media?.matches);

  /** Light / dark / system (the `dark` class on <html>) */
  readonly mode = signal<ThemeMode>((localStorage.getItem('theme') as ThemeMode) || 'system');

  readonly color = signal<ThemeColor>(
    (localStorage.getItem('theme-color') as ThemeColor) || 'zinc',
  );
  /** The custom colour, `#rrggbb` */
  readonly customColor = signal(localStorage.getItem('theme-custom') || '#0ea5e9');

  constructor() {
    // Follows the operating system while on `system`
    this._media?.addEventListener('change', (e) => this._systemDark.set(e.matches));
    effect(() => {
      const mode = this.mode();
      localStorage.setItem('theme', mode);
      this._root.classList.toggle(
        'dark',
        mode === 'dark' || (mode === 'system' && this._systemDark()),
      );
    });
    effect(() => {
      const color = this.color();
      const custom = this.customColor();
      this._root.dataset['theme'] = color;
      localStorage.setItem('theme-color', color);
      localStorage.setItem('theme-custom', custom);
      for (const t of [...CUSTOM_TOKENS, ...FOREGROUND_TOKENS]) this._root.style.removeProperty(t);
      if (color !== 'custom') return;
      for (const t of CUSTOM_TOKENS) this._root.style.setProperty(t, custom);
      for (const t of FOREGROUND_TOKENS) this._root.style.setProperty(t, foregroundFor(custom));
    });
  }

  setColor(color: ThemeColor) {
    this.color.set(color);
  }

  /** Uses a custom colour (`#rrggbb`, from the colour picker) */
  setCustom(hex: string) {
    this.customColor.set(hex);
    this.color.set('custom');
  }
}
