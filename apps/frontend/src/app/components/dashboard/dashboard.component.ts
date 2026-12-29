import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideCircleCheck, lucideRefreshCw } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmAlertImports } from '@spartan-ng/helm/alert';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { firstValueFrom } from 'rxjs';
import { DomainCertificate, EngineStatus, VpnStatus } from '../../common/dtos/status.dto';
import { AgoPipe } from '../../common/pipes/ago.pipe';
import { BytesPipe } from '../../common/pipes/bytes.pipe';
import { CertificatesService } from '../certificates/certificates.service';
import { AuditEntry, LogsService } from '../logs/logs.service';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { SitesService } from '../sites/sites.service';
import { SiteView } from '../sites/sites.service.dto';
import { DashboardService } from './dashboard.service';

/** Shortest pause between two reads; it grows to ten times a slow read's duration */
const REFRESH_MS = 30_000;

/** Rows of each list */
const ROWS = 5;

/** One thing that is wrong, with where to fix it */
interface Problem {
  title: string;
  detail: string | null;
  /** Button that opens the page where it is fixed */
  link?: { label: string; url: string; query?: Record<string, string> };
  /** Domain of a "Request now" button (instead of a link) */
  request?: string;
}

/**
 * What is wrong first (with a way to fix it), then sites, certificates and
 * devices at a glance and the latest changes. Refreshes itself.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    NgIcon,
    AgoPipe,
    BytesPipe,
    PageHeaderComponent,
    HlmAlertImports,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmSkeletonImports,
    HlmTableImports,
  ],
  providers: [provideIcons({ lucideCircleAlert, lucideCircleCheck, lucideRefreshCw })],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  private readonly _service = inject(DashboardService);
  private readonly _sites = inject(SitesService);
  private readonly _certificates = inject(CertificatesService);
  private readonly _logs = inject(LogsService);
  protected readonly status = signal<EngineStatus | null>(null);
  protected readonly sites = signal<SiteView[]>([]);
  protected readonly activity = signal<AuditEntry[]>([]);
  protected readonly reloading = signal(false);
  protected readonly requesting = signal<string | null>(null);
  private readonly _destroy = inject(DestroyRef);
  private _timer?: ReturnType<typeof setTimeout>;

  constructor() {
    this._destroy.onDestroy(() => clearTimeout(this._timer));
  }

  protected readonly vpn = computed(() => {
    const v = this.status()?.vpn;
    return v?.enabled ? (v as VpnStatus) : null;
  });

  /** Names of the services that should run and do */
  private readonly _services = computed(() => {
    const s = this.status();
    if (!s) return [];
    const list = [
      { name: 'nginx', ok: s.services.nginx },
      { name: 'renewals', ok: s.services.cron },
      { name: 'admin UI', ok: s.services.admin },
    ];
    const vpn = this.vpn();
    if (vpn) list.push({ name: 'VPN', ok: vpn.up });
    if (vpn?.dns) list.push({ name: 'VPN DNS', ok: s.services.vpn_dns });
    return list;
  });

  protected readonly running = computed(() =>
    this._services()
      .filter((s) => s.ok)
      .map((s) => s.name)
      .join(', '),
  );

  protected readonly siteCounts = computed(() => {
    const count = (...states: SiteView['state'][]) =>
      this.sites().filter((s) => states.includes(s.state)).length;
    return {
      live: count('applied'),
      failing: count('skipped', 'invalid'),
      pending: count('pending'),
    };
  });

  private readonly _domains = computed(() => this.status()?.certificates.domains ?? []);

  protected readonly certs = computed(() => {
    const domains = this._domains();
    const days = domains.flatMap((d) => (d.days_left === null ? [] : [d.days_left]));
    return {
      total: domains.length,
      valid: domains.filter((d) => d.status === 'valid').length,
      next: days.length ? Math.min(...days) : null,
    };
  });

  /** Certificates closest to their expiry date */
  protected readonly expiring = computed(() =>
    this._domains()
      .filter((d) => d.days_left !== null)
      .sort((a, b) => a.days_left! - b.days_left!)
      .slice(0, ROWS),
  );

  protected readonly onlineCount = computed(
    () => this.vpn()?.peers.filter((p) => this.online(p.latest_handshake)).length ?? 0,
  );

  /** Most recently seen first */
  protected readonly devices = computed(() =>
    [...(this.vpn()?.peers ?? [])]
      .sort((a, b) => (b.latest_handshake ?? '').localeCompare(a.latest_handshake ?? ''))
      .slice(0, ROWS),
  );

  /** Everything that needs the admin, worst first */
  protected readonly problems = computed<Problem[]>(() => {
    const s = this.status();
    if (!s) return [];
    const sites = this.sites();
    const logs = { label: 'View logs', url: '/logs' };
    return [
      ...this._services()
        .filter((svc) => !svc.ok)
        .map((svc) => ({ title: `${svc.name} is down`, detail: null, link: logs })),
      ...sites
        .filter((site) => site.state === 'skipped' || site.state === 'invalid')
        .map((site) => ({
          title: `Site ${this.siteName(site)} is not live`,
          detail: site.error,
          link: { label: 'Edit site', url: '/sites', query: { site: site.id } },
        })),
      // Entries the engine could not read as a site at all, so they are not in the list
      ...(s.sites?.errors ?? [])
        .filter((e) => !sites.some((site) => site.id === e.id))
        .map((e) => ({
          title: 'A saved site is not live',
          detail: e.error,
          link: { label: 'View sites', url: '/sites' },
        })),
      // Files of admin UI sites are covered above
      ...(s.nginx?.files ?? [])
        .filter((f) => !f.applied && f.source !== 'ui')
        .map((f) => ({
          title: `${f.file} was skipped by nginx`,
          detail: f.error,
          link:
            f.source === 'raw'
              ? { label: 'Edit file', url: '/raw' }
              : { label: 'View files', url: '/sites' },
        })),
      ...(this.vpn()?.errors ?? []).map((e) => ({
        title: `VPN peer ${e.name} was skipped`,
        detail: e.error,
        link: { label: 'View peers', url: '/vpn' },
      })),
      ...this._domains().flatMap((d) => this.certificateProblem(d)),
    ];
  });

  ngOnInit() {
    return this.load();
  }

  async reload() {
    this.reloading.set(true);
    try {
      await firstValueFrom(this._service.reload());
      await this.load();
      toast.success('Configuration reloaded');
    } finally {
      this.reloading.set(false);
    }
  }

  /** Asks for a certificate now; the next refresh shows the result */
  async request(domain: string) {
    this.requesting.set(domain);
    try {
      await firstValueFrom(this._certificates.issue(domain));
      toast.info(`Requesting a certificate for ${domain}`, {
        description: 'This takes up to a minute.',
      });
    } finally {
      this.requesting.set(null);
    }
  }

  /** Reads everything, then plans the next read */
  private async load() {
    const started = Date.now();
    try {
      const [status, sites, activity] = await Promise.all([
        firstValueFrom(this._service.status()),
        firstValueFrom(this._sites.list()),
        firstValueFrom(this._logs.audit(ROWS)),
      ]);
      this.status.set(status);
      this.sites.set(sites.sites);
      this.activity.set(activity);
    } finally {
      this.schedule(Math.max(REFRESH_MS, 10 * (Date.now() - started)));
    }
  }

  /**
   * Online devices and new certificates show up on their own. A timer set after
   * each read (not an interval) so slow reads never pile up; hidden tabs wait.
   */
  private schedule(delay: number) {
    clearTimeout(this._timer);
    if (this._destroy.destroyed) return;
    this._timer = setTimeout(
      () => (document.hidden ? this.schedule(delay) : void this.load()),
      delay,
    );
  }

  /** Handshake in the last 3 minutes */
  protected online(handshake: string | null) {
    return !!handshake && Date.now() - new Date(handshake).getTime() < 180_000;
  }

  /** "app.example.com" or ":5432/tcp" */
  private siteName(s: SiteView) {
    return s.type === 'stream' ? `:${s.listen_port}/${s.protocol}` : s.domain;
  }

  /** A certificate still being requested for the first time is not a problem yet */
  private certificateProblem(d: DomainCertificate): Problem[] {
    if (d.status === 'valid' || (d.status === 'pending' && !d.last_error)) return [];
    const title = `${d.domain}: certificate ${d.status === 'expiring' ? 'expiring soon' : d.status}`;
    const detail = d.last_error?.error ?? null;
    return d.status === 'expiring'
      ? [{ title, detail, link: { label: 'View certificates', url: '/certificates' } }]
      : [{ title, detail, request: d.domain }];
  }
}
