import { NgTemplateOutlet } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCpu,
  lucideFileCode,
  lucideGlobe,
  lucideSlidersHorizontal,
  lucideLayoutDashboard,
  lucideScrollText,
  lucideSettings,
  lucideShieldCheck,
  lucideWaypoints,
} from '@ng-icons/lucide';
import { type AccountMenuLink, HlmAccountMenuImports } from '@hyperultima/ui/account-menu';
import { HlmSidebarImports, HlmSidebarService } from '@hyperultima/ui/sidebar';
import { HlmThemeToggleImports } from '@hyperultima/ui/theme-toggle';
import { AuthService } from '../../common/services/auth/auth.service';

interface NavItem {
  title: string;
  url: string;
  icon: string;
  exact?: boolean;
}

/** Sidebar layout around every signed-in page; theme and account at the top right */
@Component({
  selector: 'app-shell',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    NgIcon,
    HlmSidebarImports,
    HlmThemeToggleImports,
    HlmAccountMenuImports,
  ],
  providers: [
    provideIcons({
      lucideLayoutDashboard,
      lucideGlobe,
      lucideFileCode,
      lucideSlidersHorizontal,
      lucideCpu,
      lucideShieldCheck,
      lucideWaypoints,
      lucideScrollText,
      lucideSettings,
    }),
  ],
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  /** Closes the phone sidebar (a sheet) when a menu item is picked */
  protected readonly sidebar = inject(HlmSidebarService);
  protected readonly auth = inject(AuthService);
  private readonly _router = inject(Router);

  protected readonly manage: NavItem[] = [
    { title: 'Dashboard', url: '/', icon: 'lucideLayoutDashboard', exact: true },
    { title: 'Sites', url: '/sites', icon: 'lucideGlobe' },
    { title: 'Certificates', url: '/certificates', icon: 'lucideShieldCheck' },
    { title: 'VPN', url: '/vpn', icon: 'lucideWaypoints' },
    { title: 'Raw nginx', url: '/raw', icon: 'lucideFileCode' },
  ];

  protected readonly system: NavItem[] = [
    { title: 'Configuration', url: '/configuration', icon: 'lucideSlidersHorizontal' },
    { title: 'System', url: '/system', icon: 'lucideCpu' },
    { title: 'Logs & activity', url: '/logs', icon: 'lucideScrollText' },
    { title: 'Settings', url: '/settings', icon: 'lucideSettings' },
  ];

  /** Account menu: the admin's own settings (password, 2-step sign-in) */
  protected readonly links: AccountMenuLink[] = [
    { label: 'Settings', action: () => this._router.navigate(['/settings']), icon: 'lucideSettings' },
  ];
}
