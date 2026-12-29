import { NgTemplateOutlet } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideChevronLeft,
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
import { HlmBreadcrumbImports } from '@spartan-ng/helm/breadcrumb';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSeparatorImports } from '@spartan-ng/helm/separator';
import { HlmSidebarImports, HlmSidebarService } from '@spartan-ng/helm/sidebar';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { BreadcrumbService } from '../../common/services/breadcrumb/breadcrumb.service';
import { ThemeService } from '../../common/services/theme/theme.service';
import { AccountMenuComponent } from '../account-menu/account-menu.component';
import { CommandPaletteComponent } from '../command-palette/command-palette.component';
import { MANAGE_NAV, SYSTEM_NAV } from './nav';

/**
 * Sidebar layout around every signed-in page. Top bar: breadcrumbs (a back
 * button on phones), the command palette and the account menu.
 */
@Component({
  selector: 'app-shell',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    NgIcon,
    HlmSidebarImports,
    HlmBreadcrumbImports,
    HlmButtonImports,
    HlmSeparatorImports,
    HlmSkeletonImports,
    AccountMenuComponent,
    CommandPaletteComponent,
  ],
  providers: [
    provideIcons({
      lucideChevronLeft,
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

  protected readonly manage = MANAGE_NAV;
  protected readonly system = SYSTEM_NAV;
  protected readonly crumbs = inject(BreadcrumbService);

  constructor() {
    // Applies the saved colour on every page
    inject(ThemeService);
  }
}
