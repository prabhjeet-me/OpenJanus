import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { firstValueFrom } from 'rxjs';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { ConfigurationService, Setting, SettingsResponse } from './configuration.service';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';

interface Field {
  name: string;
  label: string;
  help: string;
  kind: 'text' | 'number' | 'bool' | 'select';
  options?: { value: string; label: string }[];
  placeholder?: string;
}

/** Settings by area, in the order the page shows them */
const GROUPS: { title: string; description: string; fields: Field[] }[] = [
  {
    title: 'Certificates',
    description: "Let's Encrypt account, CA and renewals.",
    fields: [
      {
        name: 'CB_EMAIL',
        label: 'Email',
        help: 'Expiry notices from the CA. Needed before any certificate can be requested.',
        kind: 'text',
        placeholder: 'admin@example.com',
      },
      {
        name: 'CB_TESTING',
        label: 'Test certificates (Let’s Encrypt staging)',
        help: 'Untrusted certificates without rate limits, for trying things out.',
        kind: 'bool',
      },
      {
        name: 'CB_SERVER',
        label: 'Other ACME CA',
        help: 'Directory URL of another CA (ZeroSSL, a private CA). Overrides the test switch.',
        kind: 'text',
        placeholder: 'https://acme.example.com/directory',
      },
      {
        name: 'CB_KEY_TYPE',
        label: 'Key type',
        help: 'For new certificates. Use “Renew now” on a certificate to switch an existing one.',
        kind: 'select',
        options: [
          { value: 'ecdsa', label: 'ECDSA (smaller, faster)' },
          { value: 'rsa-2048', label: 'RSA 2048' },
          { value: 'rsa-3072', label: 'RSA 3072' },
          { value: 'rsa-4096', label: 'RSA 4096' },
        ],
      },
      {
        name: 'CB_CRON_PATTERN',
        label: 'Renewal check schedule',
        help: 'Cron pattern (UTC): minute hour day month weekday.',
        kind: 'text',
        placeholder: '0 0 * * *',
      },
    ],
  },
  {
    title: 'VPN',
    description:
      'WireGuard server and what clients get in their configuration. Clients pick up changes when they import their config again.',
    fields: [
      {
        name: 'VPN_ENDPOINT',
        label: 'Endpoint',
        help: 'Public host name or IP clients connect to. Empty turns the VPN off.',
        kind: 'text',
        placeholder: 'vpn.example.com',
      },
      {
        name: 'VPN_PORT',
        label: 'Port',
        help: 'UDP port published for the container (inside it is always 51820).',
        kind: 'number',
        placeholder: '51820',
      },
      {
        name: 'VPN_DNS',
        label: 'VPN DNS',
        help: 'Clients resolve your domains to the VPN address (needed for VPN-only sites).',
        kind: 'bool',
      },
      {
        name: 'VPN_CLIENT_DNS',
        label: 'Client DNS without VPN DNS',
        help: 'Up to 4 resolvers, comma separated.',
        kind: 'text',
        placeholder: '1.1.1.1',
      },
      {
        name: 'VPN_KEEPALIVE',
        label: 'Keepalive (seconds)',
        help: 'Keeps clients behind NAT reachable. 0 turns it off.',
        kind: 'number',
        placeholder: '25',
      },
      {
        name: 'VPN_ROUTES',
        label: 'Extra networks through the VPN',
        help: 'CIDRs clients reach through the server, e.g. 192.168.1.0/24, or 0.0.0.0/0 for all traffic. Needs net.ipv4.ip_forward=1 on the container.',
        kind: 'text',
        placeholder: '192.168.1.0/24',
      },
    ],
  },
  {
    title: 'nginx',
    description: 'Defaults for every server. Sites can override the rate limit and upload size.',
    fields: [
      {
        name: 'NGINX_MAX_BODY_SIZE',
        label: 'Max upload size',
        help: 'Like 10m or 512k.',
        kind: 'text',
        placeholder: '10m',
      },
      {
        name: 'NGINX_RATE_LIMIT',
        label: 'Rate limit (requests/s per visitor)',
        help: 'With bursts of 60. Used by sites on the global limit.',
        kind: 'number',
        placeholder: '30',
      },
      {
        name: 'NGINX_TLS_MIN',
        label: 'Minimum TLS version',
        help: 'TLS 1.3 only drops very old clients.',
        kind: 'select',
        options: [
          { value: '1.2', label: 'TLS 1.2' },
          { value: '1.3', label: 'TLS 1.3' },
        ],
      },
      {
        name: 'NGINX_GZIP',
        label: 'Compression (gzip)',
        help: 'Text, JSON, JavaScript and SVG responses.',
        kind: 'bool',
      },
      {
        name: 'NGINX_ACCESS_LOG',
        label: 'Access log',
        help: 'One JSON line per request in the container log.',
        kind: 'bool',
      },
    ],
  },
  {
    title: 'Logs',
    description: 'OpenJanus log files in LOG_FILE_PATH.',
    fields: [
      {
        name: 'LOG_RETENTION_DAYS',
        label: 'Keep logs (days)',
        help: 'Older daily files are deleted at night.',
        kind: 'number',
        placeholder: '14',
      },
    ],
  },
];

/**
 * Settings that used to need a container restart: certificates, VPN, nginx
 * defaults. A value set in the environment wins and is shown locked.
 */
@Component({
  selector: 'app-configuration',
  imports: [
    HlmSkeletonImports,
    ReactiveFormsModule,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSwitchImports,
    HlmTabsImports,
  ],
  templateUrl: './configuration.component.html',
})
export class ConfigurationComponent implements OnInit {
  private readonly _service = inject(ConfigurationService);
  protected readonly groups = GROUPS;
  /** The open tab, a group's title; one form spans all tabs, so Save applies every change */
  protected readonly tab = signal(GROUPS[0].title);
  protected readonly data = signal<SettingsResponse | null>(null);
  protected readonly saving = signal(false);
  protected readonly errors = signal<string[]>([]);
  protected form = new FormGroup<Record<string, FormControl<string>>>({});
  readonly optionLabel = (field: Field) => (v: string) =>
    field.options?.find((o) => o.value === v)?.label ?? v;

  async ngOnInit() {
    this.load(await firstValueFrom(this._service.get()));
  }

  /** One control per setting; locked ones are disabled */
  private load(data: SettingsResponse) {
    this.data.set(data);
    const controls: Record<string, FormControl<string>> = {};
    for (const s of data.settings) {
      controls[s.name] = new FormControl(
        { value: this.isBool(s.name) ? String(this.truthy(s.value)) : s.value, disabled: s.locked },
        { nonNullable: true },
      );
    }
    this.form = new FormGroup(controls);
  }

  protected setting(name: string): Setting | undefined {
    return this.data()?.settings.find((s) => s.name === name);
  }

  private isBool(name: string) {
    return GROUPS.some((g) => g.fields.some((f) => f.name === name && f.kind === 'bool'));
  }

  protected truthy(value: string) {
    return /^(1|true|yes|on)$/i.test(value);
  }

  protected setBool(name: string, on: boolean) {
    this.form.controls[name].setValue(String(on));
    this.form.markAsDirty();
  }

  async save() {
    this.saving.set(true);
    this.errors.set([]);
    try {
      // getRawValue would include locked fields; value leaves out disabled ones
      const values = this.form.value as Record<string, string>;
      this.load(await firstValueFrom(this._service.save(values)));
      toast.success('Settings applied');
    } catch (e) {
      // The engine's reasons, one per setting (also shown as a toast)
      const message: unknown = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.errors.set(
        Array.isArray(message) ? message.map(String) : message ? [String(message)] : [],
      );
    } finally {
      this.saving.set(false);
    }
  }
}
