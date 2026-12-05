import { Component, inject, OnInit, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideFileCode, lucidePencil, lucidePlus, lucideTrash2 } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@hyperultima/ui/badge';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmCardImports } from '@hyperultima/ui/card';
import { HlmDialogService } from '@hyperultima/ui/dialog';
import { HlmEmptyImports } from '@hyperultima/ui/empty';
import { HlmSwitchImports } from '@hyperultima/ui/switch';
import { HlmTableImports } from '@hyperultima/ui/table';
import { HlmTooltipImports } from '@hyperultima/ui/tooltip';
import { firstValueFrom } from 'rxjs';
import { ConfirmService } from '../../common/services/confirm/confirm.service';
import { CodeDialogComponent, CodeDialogContext } from '../code-dialog/code-dialog.component';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { SiteDialogComponent, SiteDialogContext } from './site-dialog/site-dialog.component';
import { SitesService } from './sites.service';
import { SitesResponse, SiteView } from './sites.service.dto';

/** Badge per live state */
const STATES: Record<
  SiteView['state'],
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  applied: { label: 'Live', variant: 'default' },
  pending: { label: 'Waiting for certificate', variant: 'outline' },
  skipped: { label: 'Skipped', variant: 'destructive' },
  invalid: { label: 'Invalid', variant: 'destructive' },
  disabled: { label: 'Disabled', variant: 'secondary' },
};

/** Sites managed here, plus the hand-written configuration files (read-only) */
@Component({
  selector: 'app-sites',
  imports: [
    NgIcon,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmEmptyImports,
    HlmSwitchImports,
    HlmTableImports,
    HlmTooltipImports,
  ],
  providers: [provideIcons({ lucidePlus, lucidePencil, lucideTrash2, lucideFileCode })],
  templateUrl: './sites.component.html',
})
export class SitesComponent implements OnInit {
  private readonly _service = inject(SitesService);
  private readonly _dialog = inject(HlmDialogService);
  private readonly _confirm = inject(ConfirmService);
  protected readonly data = signal<SitesResponse | null>(null);
  protected readonly states = STATES;

  async ngOnInit() {
    this.data.set(await firstValueFrom(this._service.list()));
  }

  /** "app.example.com" or ":5432/tcp" */
  protected label(s: SiteView) {
    return s.type === 'stream' ? `:${s.listen_port}/${s.protocol}` : s.domain;
  }

  protected target(s: SiteView) {
    if (s.type === 'redirect') return `${s.redirect_code} → ${s.redirect_to}`;
    if (s.type === 'static') return `/srv/www/${s.root}`;
    const routes = s.routes?.length
      ? ` (+${s.routes.length} route${s.routes.length > 1 ? 's' : ''})`
      : '';
    return `${s.upstream}${routes}`;
  }

  protected typeLabel(s: SiteView) {
    return {
      proxy: 'Reverse proxy',
      static: 'Static files',
      redirect: 'Redirect',
      stream: 'TCP / UDP stream',
    }[s.type];
  }

  /** Shows the nginx configuration the engine rendered for a site */
  async showConfig(site: SiteView) {
    const { conf } = await firstValueFrom(this._service.config(site.id));
    this._dialog.open<void, CodeDialogContext>(CodeDialogComponent, {
      context: {
        title: `nginx configuration of ${this.label(site)}`,
        description: 'Rendered by the engine from this site; read-only.',
        text: conf,
      },
      contentClass: 'sm:max-w-3xl',
    });
  }

  protected accessLabel(s: SiteView) {
    const base =
      s.access === 'vpn'
        ? 'VPN only'
        : s.access === 'allowlist'
          ? `${s.allow?.length ?? 0} IP rule(s)`
          : 'Everyone';
    return s.basic_auth ? `${base} + password` : base;
  }

  /** Opens the site form; refreshes after a save */
  async edit(site?: SiteView) {
    const ref = this._dialog.open<SiteView | undefined, SiteDialogContext>(SiteDialogComponent, {
      context: { site },
      contentClass: 'sm:max-w-2xl max-h-[90vh] overflow-y-auto',
    });
    const saved = await firstValueFrom(ref.closed$);
    if (!saved) return;
    this.report(saved);
    await this.ngOnInit();
  }

  async toggle(site: SiteView, enabled: boolean) {
    this.report(await firstValueFrom(this._service.setEnabled(site.id, enabled)));
    await this.ngOnInit();
  }

  async remove(site: SiteView) {
    const ok = await this._confirm.ask({
      title: `Delete ${this.label(site)}?`,
      description:
        'The site stops being served right away. Its certificate stays and expires on its own.',
      action: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await firstValueFrom(this._service.remove(site.id));
    toast.success(`${this.label(site)} deleted`);
    await this.ngOnInit();
  }

  /** Tells what happened after a change (live, waiting for its certificate, refused) */
  private report(site: SiteView) {
    const name = this.label(site);
    if (site.state === 'applied') toast.success(`${name} is live`);
    else if (site.state === 'pending')
      toast.info(`${name} saved`, {
        description: 'Requesting its certificate; it goes live when issued.',
      });
    else if (site.state === 'disabled') toast.success(`${name} disabled`);
    else toast.error(`${name} was not applied`, { description: site.error ?? undefined });
  }
}
