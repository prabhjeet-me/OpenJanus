import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMonitor, lucideMoon, lucideSettings, lucideSun } from '@ng-icons/lucide';
import { type AccountMenuLink, HlmAccountMenuImports } from '@hyperultima/ui/account-menu';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmPopoverImports } from '@hyperultima/ui/popover';
import type { HlmThemeMode } from '@hyperultima/ui/theme-toggle';
import { HlmToggleGroupImports } from '@hyperultima/ui/toggle-group';
import { HlmTooltipImports } from '@hyperultima/ui/tooltip';
import { AuthService } from '../../common/services/auth/auth.service';
import { THEME_COLORS, ThemeService } from '../../common/services/theme/theme.service';

/**
 * Top-right account button: the admin (single sign-on or local account), one
 * Theme row (System / Light / Dark, and a swatch opening the colour presets
 * and a custom colour picker), their own settings and sign out.
 */
@Component({
  selector: 'app-account-menu',
  imports: [
    NgIcon,
    HlmAccountMenuImports,
    HlmButtonImports,
    HlmPopoverImports,
    HlmToggleGroupImports,
    HlmTooltipImports,
  ],
  providers: [provideIcons({ lucideMonitor, lucideMoon, lucideSettings, lucideSun })],
  template: `
    @if (auth.me(); as me) {
      <hlm-account-menu
        [user]="{ name: me.name, email: me.kind === 'oidc' ? 'Single sign-on' : 'Local account' }"
        [links]="links"
        (signOut)="auth.logout()"
      >
        <!-- Appearance in one row: mode switch, then the colour (presets + custom in a popover) -->
        <div class="flex h-10 items-center justify-between gap-2 border-t px-4">
          <span class="text-muted-foreground text-xs font-medium">Theme</span>
          <div class="flex items-center gap-1.5">
            <hlm-toggle-group
              type="single"
              variant="outline"
              size="sm"
              aria-label="Theme"
              [nullable]="false"
              [value]="theme.mode.mode()"
              (valueChange)="theme.mode.set($any($event))"
            >
              @for (m of theme.mode.modes; track m) {
                <button
                  hlmToggleGroupItem
                  [value]="m"
                  [attr.aria-label]="modeLabel[m]"
                  [hlmTooltip]="modeLabel[m]"
                >
                  <ng-icon [name]="modeIcon[m]" />
                </button>
              }
            </hlm-toggle-group>
            <hlm-popover sideOffset="6" align="end">
              <!-- Same height as the mode buttons; a small dot of the current colour -->
              <button
                hlmPopoverTrigger
                hlmBtn
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Colour"
                hlmTooltip="Colour"
              >
                <span
                  class="ring-foreground/15 size-3.5 rounded-full ring-1"
                  [style.background]="current()"
                ></span>
              </button>
              <div hlmPopoverContent class="grid w-56 gap-3 p-3" *hlmPopoverPortal>
                <p class="text-xs font-medium">Colour</p>
                <div class="grid grid-cols-6 gap-2">
                  @for (color of colors; track color) {
                    <button
                      type="button"
                      class="ring-offset-popover size-6 rounded-full ring-offset-2 transition-transform hover:scale-110"
                      [attr.aria-label]="color"
                      [attr.aria-pressed]="theme.color() === color"
                      [hlmTooltip]="color"
                      [style.background]="swatch[color]"
                      [class.ring-2]="theme.color() === color"
                      [class.ring-foreground]="theme.color() === color"
                      (click)="theme.setColor(color)"
                    ></button>
                  }
                </div>
                <label
                  class="hover:bg-muted/60 flex cursor-pointer items-center gap-2 rounded-md border p-1.5 text-xs transition-colors"
                  [class.border-foreground]="theme.color() === 'custom'"
                >
                  <input
                    type="color"
                    class="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
                    aria-label="Custom colour"
                    [value]="theme.customColor()"
                    (input)="theme.setCustom($any($event.target).value)"
                  />
                  <span class="flex-1">Custom</span>
                  <code class="text-muted-foreground uppercase">{{ theme.customColor() }}</code>
                </label>
              </div>
            </hlm-popover>
          </div>
        </div>
      </hlm-account-menu>
    }
  `,
})
export class AccountMenuComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly _router = inject(Router);

  protected readonly colors = THEME_COLORS;
  protected readonly swatch: Record<(typeof THEME_COLORS)[number], string> = {
    zinc: 'oklch(0.21 0 0)',
    blue: 'oklch(0.546 0.245 262.881)',
    emerald: 'oklch(0.596 0.145 163.225)',
    rose: 'oklch(0.586 0.253 17.585)',
    amber: 'oklch(0.666 0.179 58.318)',
    violet: 'oklch(0.541 0.281 293.009)',
  };

  protected readonly modeIcon: Record<HlmThemeMode, string> = {
    system: 'lucideMonitor',
    light: 'lucideSun',
    dark: 'lucideMoon',
  };
  protected readonly modeLabel: Record<HlmThemeMode, string> = {
    system: 'System',
    light: 'Light',
    dark: 'Dark',
  };
  /** Colour of the trigger swatch: the preset's, or the custom hex */
  protected readonly current = computed(() => {
    const c = this.theme.color();
    return c === 'custom' ? this.theme.customColor() : this.swatch[c];
  });

  /** The admin's own settings (password, 2-step sign-in) */
  protected readonly links: AccountMenuLink[] = [
    {
      label: 'Settings',
      action: () => this._router.navigate(['/settings']),
      icon: 'lucideSettings',
    },
  ];
}
