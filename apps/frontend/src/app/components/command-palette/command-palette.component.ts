import { Component, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCpu,
  lucideFileCode,
  lucideGlobe,
  lucideLayoutDashboard,
  lucidePlus,
  lucideScrollText,
  lucideSearch,
  lucideSettings,
  lucideShieldCheck,
  lucideSlidersHorizontal,
  lucideWaypoints,
} from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCommandImports } from '@spartan-ng/helm/command';
import { HlmKbdImports } from '@spartan-ng/helm/kbd';
import { MANAGE_NAV, SYSTEM_NAV } from '../shell/nav';
import { SitesService } from '../sites/sites.service';
import { SiteView } from '../sites/sites.service.dto';

/**
 * Top bar search: a search field (an icon on phones) that opens the command
 * palette with the pages, Add site and the sites (picking one opens its
 * form). Ctrl / ⌘ K opens it from anywhere.
 */
@Component({
  selector: 'app-command-palette',
  imports: [NgIcon, HlmButtonImports, HlmCommandImports, HlmKbdImports],
  providers: [
    provideIcons({
      lucideCpu,
      lucideFileCode,
      lucideGlobe,
      lucideLayoutDashboard,
      lucidePlus,
      lucideScrollText,
      lucideSearch,
      lucideSettings,
      lucideShieldCheck,
      lucideSlidersHorizontal,
      lucideWaypoints,
    }),
  ],
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    <button
      hlmBtn
      variant="outline"
      size="sm"
      class="text-muted-foreground hidden w-56 justify-between font-normal md:inline-flex lg:w-64"
      (click)="show()"
    >
      <span class="flex items-center gap-2"><ng-icon name="lucideSearch" /> Search…</span>
      <kbd hlmKbdGroup
        ><kbd hlmKbd>{{ mod }}</kbd
        ><kbd hlmKbd>K</kbd></kbd
      >
    </button>
    <button
      hlmBtn
      variant="ghost"
      size="icon"
      class="md:hidden"
      aria-label="Search"
      (click)="show()"
    >
      <ng-icon name="lucideSearch" />
    </button>

    <!-- Fixed size: filtering must not resize (and re-centre) the dialog -->
    <hlm-command-dialog
      dialogContentClass="w-[calc(100vw-2rem)] sm:w-lg"
      [state]="open() ? 'open' : 'closed'"
      (stateChange)="open.set($event === 'open')"
    >
      <hlm-command [(search)]="query">
        <hlm-command-input placeholder="Go to a page or a site…" />
        <hlm-command-list class="h-80 max-h-80">
          <div *hlmCommandEmptyState hlmCommandEmpty>No results found.</div>
          <hlm-command-group>
            <hlm-command-group-label>Pages</hlm-command-group-label>
            @for (item of pages; track item.url) {
              <button hlmCommandItem [value]="item.title" (selected)="go([item.url])">
                <ng-icon [name]="item.icon" /> {{ item.title }}
              </button>
            }
            <button hlmCommandItem value="Add site" (selected)="go(['/sites'], { new: '1' })">
              <ng-icon name="lucidePlus" /> Add site
            </button>
          </hlm-command-group>
          @if (sites().length) {
            <hlm-command-separator />
            <hlm-command-group>
              <hlm-command-group-label>Sites</hlm-command-group-label>
              @for (s of sites(); track s.id) {
                <button
                  hlmCommandItem
                  [value]="label(s) + ' ' + s.id"
                  (selected)="go(['/sites'], { site: s.id })"
                >
                  <ng-icon name="lucideGlobe" /> <span class="truncate">{{ label(s) }}</span>
                </button>
              }
            </hlm-command-group>
          }
        </hlm-command-list>
      </hlm-command>
    </hlm-command-dialog>
  `,
})
export class CommandPaletteComponent {
  private readonly _sites = inject(SitesService);
  private readonly _router = inject(Router);
  protected readonly open = signal(false);
  protected readonly query = signal('');
  /** Every opening starts with an empty search (the dialog keeps its content between openings) */
  private readonly _clearSearch = effect(() => {
    if (this.open()) this.query.set('');
  });
  protected readonly sites = signal<SiteView[]>([]);
  protected readonly pages = [...MANAGE_NAV, ...SYSTEM_NAV];
  /** Shortcut key shown in the field */
  protected readonly mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

  /** Opens the palette and refreshes the sites (the last list shows at once) */
  show() {
    this.open.set(true);
    this._sites.list().subscribe({ next: (r) => this.sites.set(r.sites), error: () => undefined });
  }

  /** Ctrl / ⌘ K toggles the palette */
  onKey(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (this.open()) this.open.set(false);
      else this.show();
    }
  }

  /** "app.example.com" or ":5432/tcp" */
  protected label(s: SiteView) {
    return s.type === 'stream' ? `:${s.listen_port}/${s.protocol}` : s.domain;
  }

  /** Closes the palette and navigates */
  go(commands: string[], queryParams: Record<string, string> = {}) {
    this.open.set(false);
    void this._router.navigate(commands, { queryParams });
  }
}
