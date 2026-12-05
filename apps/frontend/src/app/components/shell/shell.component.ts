import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCpu,
  lucideFileCode,
  lucideGlobe,
  lucideSlidersHorizontal,
  lucideLayoutDashboard,
  lucideLogOut,
  lucideMoon,
  lucideScrollText,
  lucideSettings,
  lucideShieldCheck,
  lucideSun,
  lucideWaypoints,
} from '@ng-icons/lucide';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmSidebarImports } from '@hyperultima/ui/sidebar';
import { AuthService } from '../../common/services/auth/auth.service';

interface NavItem {
  title: string;
  url: string;
  icon: string;
  exact?: boolean;
}

/** Sidebar layout around every signed-in page */
@Component({
  selector: 'app-shell',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    NgIcon,
    HlmSidebarImports,
    HlmButtonImports,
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
      lucideLogOut,
      lucideMoon,
      lucideSun,
    }),
  ],
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly dark = signal(document.documentElement.classList.contains('dark'));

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

  /** Switches light / dark and remembers the choice */
  toggleTheme() {
    const dark = !this.dark();
    this.dark.set(dark);
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }
}
