import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideLogOut, lucideMonitor, lucidePalette, lucideSettings } from '@ng-icons/lucide';
import { HlmAvatarImports } from '@spartan-ng/helm/avatar';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { AuthService } from '../../common/services/auth/auth.service';
import {
  THEME_COLORS,
  THEME_MODES,
  type ThemeMode,
  ThemeService,
} from '../../common/services/theme/theme.service';

/**
 * Top-right account menu: the admin (single sign-on or local account), their
 * settings, the theme mode and colour, and sign out.
 */
@Component({
  selector: 'app-account-menu',
  imports: [NgIcon, RouterLink, HlmAvatarImports, HlmButtonImports, HlmDropdownMenuImports],
  providers: [provideIcons({ lucideLogOut, lucideMonitor, lucidePalette, lucideSettings })],
  template: `
    @if (auth.me(); as me) {
      <button
        hlmBtn
        variant="ghost"
        size="icon"
        class="rounded-full"
        [hlmDropdownMenuTrigger]="menu"
        align="end"
        [attr.aria-label]="'Account: ' + me.name"
      >
        <hlm-avatar>
          <span hlmAvatarFallback>{{ initials() }}</span>
        </hlm-avatar>
      </button>

      <ng-template #menu>
        <hlm-dropdown-menu class="w-56">
          <hlm-dropdown-menu-label>
            {{ me.name }} · {{ me.kind === 'oidc' ? 'Single sign-on' : 'Local account' }}
          </hlm-dropdown-menu-label>
          <hlm-dropdown-menu-separator />
          <!-- The admin's own settings (password, 2-step sign-in) -->
          <a hlmDropdownMenuItem routerLink="/settings">
            <ng-icon name="lucideSettings" /> Settings
          </a>
          <button hlmDropdownMenuItem side="left" [hlmDropdownMenuSubTrigger]="modes">
            <ng-icon name="lucideMonitor" /> Theme
            <hlm-dropdown-menu-item-sub-indicator />
          </button>
          <button hlmDropdownMenuItem side="left" [hlmDropdownMenuSubTrigger]="palette">
            <ng-icon name="lucidePalette" /> Colour
            <hlm-dropdown-menu-item-sub-indicator />
          </button>
          <hlm-dropdown-menu-separator />
          <button hlmDropdownMenuItem variant="destructive" (click)="auth.logout()">
            <ng-icon name="lucideLogOut" /> Sign out
          </button>
        </hlm-dropdown-menu>
      </ng-template>

      <ng-template #modes>
        <hlm-dropdown-menu-sub>
          @for (m of themeModes; track m) {
            <button
              hlmDropdownMenuRadio
              [checked]="theme.mode() === m"
              (triggered)="theme.mode.set(m)"
            >
              <hlm-dropdown-menu-radio-indicator />
              {{ modeLabel[m] }}
            </button>
          }
        </hlm-dropdown-menu-sub>
      </ng-template>

      <ng-template #palette>
        <hlm-dropdown-menu-sub>
          @for (color of colors; track color) {
            <button
              hlmDropdownMenuRadio
              class="capitalize"
              [checked]="theme.color() === color"
              (triggered)="theme.setColor(color)"
            >
              <hlm-dropdown-menu-radio-indicator />
              {{ color }}
            </button>
          }
          <hlm-dropdown-menu-separator />
          <label class="flex cursor-pointer items-center gap-2 px-1.5 py-1 text-sm">
            <input
              type="color"
              class="size-5 cursor-pointer"
              [value]="theme.customColor()"
              (input)="theme.setCustom($any($event.target).value)"
            />
            Custom
          </label>
        </hlm-dropdown-menu-sub>
      </ng-template>
    }
  `,
})
export class AccountMenuComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);

  protected readonly colors = THEME_COLORS;
  protected readonly themeModes = THEME_MODES;
  protected readonly modeLabel: Record<ThemeMode, string> = {
    system: 'System',
    light: 'Light',
    dark: 'Dark',
  };

  /** Up to two letters for the avatar: first and last word of the name */
  protected readonly initials = computed(() => {
    const words = (this.auth.me()?.name ?? '').trim().split(/\s+/).filter(Boolean);
    const last = words.length > 1 ? words[words.length - 1][0] : '';
    return ((words[0]?.[0] ?? '?') + last).toUpperCase();
  });
}
