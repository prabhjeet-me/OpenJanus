import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleCheck, lucideCircleX, lucideFileCode } from '@ng-icons/lucide';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { firstValueFrom } from 'rxjs';
import { CodeDialogComponent, CodeDialogContext } from '../code-dialog/code-dialog.component';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { SystemService, UpdateInfo, Versions } from './system.service';

/** Component names as shown */
const COMPONENTS: [keyof Versions, string][] = [
  ['openjanus', 'OpenJanus'],
  ['openresty', 'OpenResty'],
  ['nginx', 'nginx core'],
  ['certbot', 'Certbot'],
  ['wireguard_tools', 'WireGuard tools'],
  ['openssl', 'OpenSSL'],
  ['dnsmasq', 'dnsmasq (VPN DNS)'],
  ['node', 'Node.js (admin API)'],
  ['alpine', 'Alpine Linux'],
  ['kernel', 'Host kernel'],
];

/** Versions, update check, and the live nginx configuration (test and full view) */
@Component({
  selector: 'app-system',
  imports: [
    DatePipe,
    NgIcon,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
  ],
  providers: [provideIcons({ lucideCircleCheck, lucideCircleX, lucideFileCode })],
  templateUrl: './system.component.html',
})
export class SystemComponent implements OnInit {
  private readonly _service = inject(SystemService);
  private readonly _dialog = inject(HlmDialogService);
  protected readonly components = COMPONENTS;
  protected readonly versions = signal<Versions | null>(null);
  protected readonly update = signal<UpdateInfo | null>(null);
  protected readonly test = signal<{ ok: boolean; output: string } | null>(null);
  protected readonly busy = signal(false);

  async ngOnInit() {
    const info = await firstValueFrom(this._service.info());
    this.versions.set(info.versions);
    this.update.set(info.update);
  }

  async runTest() {
    this.busy.set(true);
    try {
      this.test.set(await firstValueFrom(this._service.test()));
    } finally {
      this.busy.set(false);
    }
  }

  async showConfig() {
    const { config } = await firstValueFrom(this._service.config());
    this._dialog.open<void, CodeDialogContext>(CodeDialogComponent, {
      context: {
        title: 'Live nginx configuration',
        description: 'Every file nginx loads (nginx -T), in order. Read-only.',
        text: config,
      },
      contentClass: 'sm:max-w-4xl',
    });
  }
}
