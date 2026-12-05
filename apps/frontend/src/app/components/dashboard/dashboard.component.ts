import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleAlert,
  lucideCircleCheck,
  lucideCircleX,
  lucideRefreshCw,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@hyperultima/ui/badge';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmCardImports } from '@hyperultima/ui/card';
import { HlmSkeletonImports } from '@hyperultima/ui/skeleton';
import { firstValueFrom } from 'rxjs';
import { EngineStatus, VpnStatus } from '../../common/dtos/status.dto';
import { AgoPipe } from '../../common/pipes/ago.pipe';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { DashboardService } from './dashboard.service';

/** Health at a glance: services, configuration, certificates and VPN */
@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    NgIcon,
    AgoPipe,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmSkeletonImports,
  ],
  providers: [
    provideIcons({ lucideCircleCheck, lucideCircleAlert, lucideCircleX, lucideRefreshCw }),
  ],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  private readonly _service = inject(DashboardService);
  protected readonly status = signal<EngineStatus | null>(null);
  protected readonly reloading = signal(false);

  protected readonly services = computed(() => {
    const s = this.status();
    if (!s) return [];
    const list = [
      { name: 'nginx', ok: s.services.nginx },
      { name: 'Renewals (cron)', ok: s.services.cron },
      { name: 'Admin UI', ok: s.services.admin },
    ];
    if (this.vpn()?.dns) list.push({ name: 'VPN DNS', ok: s.services.vpn_dns });
    if (this.vpn()) list.push({ name: 'WireGuard', ok: !!this.vpn()?.up });
    return list;
  });

  protected readonly vpn = computed(() => {
    const v = this.status()?.vpn;
    return v?.enabled ? (v as VpnStatus) : null;
  });

  /** Files nginx refused (shown with the reason) */
  protected readonly skipped = computed(
    () => this.status()?.nginx?.files.filter((f) => !f.applied) ?? [],
  );
  protected readonly applied = computed(
    () => this.status()?.nginx?.files.filter((f) => f.applied).length ?? 0,
  );

  protected readonly certs = computed(() => {
    const domains = this.status()?.certificates.domains ?? [];
    return {
      total: domains.length,
      valid: domains.filter((d) => d.status === 'valid').length,
      attention: domains.filter((d) => d.status !== 'valid'),
    };
  });

  /** A peer counts as online after a handshake in the last 3 minutes */
  protected readonly online = computed(
    () =>
      this.vpn()?.peers.filter(
        (p) => p.latest_handshake && Date.now() - new Date(p.latest_handshake).getTime() < 180_000,
      ).length ?? 0,
  );

  async ngOnInit() {
    this.status.set(await firstValueFrom(this._service.status()));
  }

  async reload() {
    this.reloading.set(true);
    try {
      this.status.set(await firstValueFrom(this._service.reload()));
      toast.success(
        this.skipped().length
          ? `Reloaded, ${this.skipped().length} file(s) skipped`
          : 'Configuration reloaded',
      );
    } finally {
      this.reloading.set(false);
    }
  }
}
