import { DOCUMENT, effect, inject, Service, signal } from '@angular/core';
import { HlmThemeService } from '@hyperultima/ui/theme-toggle';

export const THEME_COLORS = ['zinc', 'blue', 'emerald', 'rose', 'amber', 'violet'] as const;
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
 * inline. Light / dark / system is the kit's HlmThemeService (localStorage
 * `theme`), switched in the account menu, started here so it applies on
 * every page. index.html applies all three keys before Angular boots (no
 * flash).
 */
@Service()
export class ThemeService {
  private readonly _root = inject(DOCUMENT).documentElement;
  /** Light / dark / system */
  readonly mode = inject(HlmThemeService);

  readonly color = signal<ThemeColor>(
    (localStorage.getItem('theme-color') as ThemeColor) || 'zinc',
  );
  /** The custom colour, `#rrggbb` */
  readonly customColor = signal(localStorage.getItem('theme-custom') || '#0ea5e9');

  constructor() {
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

  /** Switches the palette with the same short cross fade as the mode */
  setColor(color: ThemeColor) {
    this._root.classList.add('hlm-theme-transition');
    this.color.set(color);
    setTimeout(() => this._root.classList.remove('hlm-theme-transition'), 300);
  }

  /** Uses a custom colour (`#rrggbb`, from the colour picker) */
  setCustom(hex: string) {
    this.customColor.set(hex);
    this.color.set('custom');
  }
}
