import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideEllipsis,
  lucideInfo,
  lucidePlus,
  lucideRefreshCw,
  lucideShieldCheck,
  lucideTrash2,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmEmptyImports } from '@spartan-ng/helm/empty';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';
import { firstValueFrom } from 'rxjs';
import { DomainCertificate } from '../../common/dtos/status.dto';
import { ConfirmService } from '../../common/services/confirm/confirm.service';
import { CodeDialogComponent, CodeDialogContext } from '../code-dialog/code-dialog.component';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { CertificatesResponse, CertificatesService } from './certificates.service';
import { HlmButtonGroupImports } from '@spartan-ng/helm/button-group';

const STATUS: Record<
  DomainCertificate['status'],
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  valid: { label: 'Valid', variant: 'default' },
  expiring: { label: 'Expiring soon', variant: 'outline' },
  expired: { label: 'Expired', variant: 'destructive' },
  pending: { label: 'Requesting…', variant: 'secondary' },
  failed: { label: 'Failed', variant: 'destructive' },
};

const SOURCES: Record<DomainCertificate['source'], string> = {
  env: 'CB_DOMAINS',
  admin: 'Admin UI domain',
  ui: 'Site',
  extra: 'Added here',
};

const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

/** Certificates per domain: status, expiry, the CA's last error and actions; extra domains; every certificate present */
@Component({
  selector: 'app-certificates',
  imports: [
    HlmButtonGroupImports,
    HlmTableImports,
    DatePipe,
    HlmSkeletonImports,
    ReactiveFormsModule,
    NgIcon,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmDropdownMenuImports,
    HlmEmptyImports,
    HlmFieldImports,
    HlmInputImports,
    HlmTooltipImports,
  ],
  providers: [
    provideIcons({
      lucideRefreshCw,
      lucidePlus,
      lucideTrash2,
      lucideEllipsis,
      lucideInfo,
      lucideShieldCheck,
    }),
  ],
  templateUrl: './certificates.component.html',
})
export class CertificatesComponent implements OnInit {
  private readonly _service = inject(CertificatesService);
  private readonly _dialog = inject(HlmDialogService);
  private readonly _confirm = inject(ConfirmService);
  protected readonly data = signal<CertificatesResponse | null>(null);

  /** Where a domain comes from, as shown */
  protected sourceOf(c: DomainCertificate) {
    return SOURCES[c.source];
  }

  /** Label and badge variant of a domain's certificate status */
  protected statusOf(c: DomainCertificate) {
    return STATUS[c.status];
  }
  protected readonly busy = signal<string | null>(null);
  protected readonly domain = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(DOMAIN_RE)],
  });

  async ngOnInit() {
    this.data.set(await firstValueFrom(this._service.list()));
  }

  /** Runs an action with the row marked busy */
  private async run(key: string, action: () => Promise<void>) {
    this.busy.set(key);
    try {
      await action();
    } finally {
      this.busy.set(null);
    }
  }

  async issue(d: DomainCertificate) {
    await this.run(d.domain, async () => {
      await firstValueFrom(this._service.issue(d.domain));
      toast.info(`Requesting a certificate for ${d.domain}`, {
        description: 'This takes up to a minute. Refresh to see the result.',
      });
      setTimeout(() => void this.ngOnInit(), 15_000);
    });
  }

  async reissue(d: DomainCertificate) {
    const ok = await this._confirm.ask({
      title: `New certificate for ${d.domain}?`,
      description:
        'Requests a new certificate now with a new key (and the key type from Configuration). The current one keeps working until it is replaced.',
      warning: "Let's Encrypt allows 5 identical certificates per week.",
      action: 'Request',
    });
    if (!ok) return;
    await this.run(d.domain, async () => {
      await firstValueFrom(this._service.reissue(d.domain));
      toast.info(`Requesting a new certificate for ${d.domain}`, {
        description: 'Refresh in a minute to see the new expiry date.',
      });
      setTimeout(() => void this.ngOnInit(), 20_000);
    });
  }

  async renew() {
    await this.run('*', async () => {
      await firstValueFrom(this._service.renew());
      toast.info('Renewal started', {
        description: 'Certificates due within 30 days are renewed. Details in Logs → certbot.',
      });
    });
  }

  /** Shows subject, issuer, key and fingerprint of one certificate */
  async details(name: string) {
    const c = await firstValueFrom(this._service.details(name));
    this._dialog.open<void, CodeDialogContext>(CodeDialogComponent, {
      context: {
        title: `Certificate ${c.name}`,
        rows: [
          ['Domains', c.domains.join(', ')],
          ['Issuer', c.issuer],
          ['Subject', c.subject],
          ['Valid from', c.not_before],
          ['Valid until', c.not_after],
          ['Key', `${c.key.algorithm}${c.key.bits ? ` (${c.key.bits} bit)` : ''}`],
          ['Renews with', c.renewal_key_type ?? 'certbot default'],
          ['Serial', c.serial],
          ['SHA-256', c.sha256],
        ],
      },
      contentClass: 'sm:max-w-2xl',
    });
  }

  async revoke(name: string) {
    const ok = await this._confirm.ask({
      title: `Revoke ${name}?`,
      description:
        'The CA marks the certificate as no longer trusted and it is deleted here. Use this when its private key may have leaked.',
      warning:
        'Sites using it stop working until a new certificate is issued (requested automatically while the domain is in use).',
      action: 'Revoke',
      destructive: true,
    });
    if (!ok) return;
    await this.run(name, async () => {
      await firstValueFrom(this._service.revoke(name));
      toast.success(`${name} revoked`);
      await this.ngOnInit();
    });
  }

  async delete(name: string) {
    const ok = await this._confirm.ask({
      title: `Delete ${name}?`,
      description:
        'The certificate files are removed (it stays valid at the CA). A domain still in use gets a new one at the next request.',
      action: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await this.run(name, async () => {
      await firstValueFrom(this._service.delete(name));
      toast.success(`${name} deleted`);
      await this.ngOnInit();
    });
  }

  async addDomain() {
    if (this.domain.invalid) return this.domain.markAsTouched();
    const domain = this.domain.value.trim().toLowerCase();
    await this.run('+', async () => {
      this.data.set(await firstValueFrom(this._service.addDomain(domain)));
      this.domain.reset();
      toast.info(`Requesting a certificate for ${domain}`, {
        description: 'Use /var/lib/openjanus/certs/' + domain + '/fullchain.pem in your config.',
      });
    });
  }

  async removeDomain(domain: string) {
    await this.run(domain, async () => {
      await firstValueFrom(this._service.removeDomain(domain));
      toast.success(`${domain} removed`, {
        description: 'Its certificate stays until you delete it below.',
      });
      await this.ngOnInit();
    });
  }
}
