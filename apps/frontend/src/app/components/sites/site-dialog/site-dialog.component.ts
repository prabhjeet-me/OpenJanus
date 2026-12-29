import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideX } from '@ng-icons/lucide';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { HlmToggleGroupImports } from '@spartan-ng/helm/toggle-group';
import { firstValueFrom, startWith } from 'rxjs';
import { SitesService } from '../sites.service';
import {
  Access,
  Header,
  Route,
  SiteInput,
  SitePreview,
  SiteType,
  SiteView,
} from '../sites.service.dto';

/** Same patterns as the API and the engine (container/lib/site.jq) */
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const UPSTREAM_RE = /^https?:\/\/[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?$/;
const HOSTPORT_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,252}):[0-9]{1,5}$/;
const REDIRECT_RE =
  /^https?:\/\/[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?(\/[A-Za-z0-9._~/%&=+-]*)?$/;
const CIDR_RE = /^([0-9]{1,3}(\.[0-9]{1,3}){3}|[0-9a-fA-F:]{2,39})(\/[0-9]{1,3})?$/;
const HEADER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const HEADER_VALUE_RE = /^[ !#%-[\]-~]{1,2048}$/;
const HIDE_HEADER_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}\*?$/;
const PATH_RE = /^\/[A-Za-z0-9._~/-]{1,200}$/;
const FOLDER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const USER_RE = /^[A-Za-z0-9._-]{1,64}$/;

export interface SiteDialogContext {
  site?: SiteView;
}

const CODES = [
  { value: 301, label: '301 · Moved permanently' },
  { value: 302, label: '302 · Found (temporary)' },
  { value: 307, label: '307 · Temporary, keeps method' },
  { value: 308, label: '308 · Permanent, keeps method' },
];

type RateMode = 'global' | 'off' | 'custom';

/** One header row (response or request headers) */
const headerGroup = (h?: Header) =>
  new FormGroup({
    name: new FormControl(h?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(HEADER_NAME_RE)],
    }),
    value: new FormControl(h?.value ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(HEADER_VALUE_RE)],
    }),
  });

/** One route row: path -> another app */
const routeGroup = (r?: Route) =>
  new FormGroup({
    path: new FormControl(r?.path ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(PATH_RE)],
    }),
    upstream: new FormControl(r?.upstream ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(UPSTREAM_RE)],
    }),
    strip_path: new FormControl(r?.strip_path ?? false, { nonNullable: true }),
    websocket: new FormControl(r?.websocket ?? false, { nonNullable: true }),
    public: new FormControl(r?.public ?? false, { nonNullable: true }),
  });

/** One basic auth user; the password is required only for new users */
const userGroup = (username = '', existing = false) =>
  new FormGroup({
    username: new FormControl(username, {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(USER_RE)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: existing
        ? [Validators.minLength(8), Validators.maxLength(128)]
        : [Validators.required, Validators.minLength(8), Validators.maxLength(128)],
    }),
    existing: new FormControl(existing, { nonNullable: true }),
  });

/** Text area (one entry per line, commas too) <-> list */
const lines = (list?: string[]) => (list ?? []).join('\n');
const toList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((v) => v.trim())
    .filter(Boolean);

/**
 * Add / edit a site: reverse proxy, static files, redirect or TCP/UDP stream;
 * who may reach it (IPs, VPN, passwords); headers; routes and timeouts; and a
 * preview of the nginx configuration it becomes. Saves through the API, which
 * applies it at once; closes with the saved site (or nothing when cancelled).
 */
@Component({
  selector: 'app-site-dialog',
  imports: [
    ReactiveFormsModule,
    NgIcon,
    HlmButtonImports,
    HlmDialogImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmSwitchImports,
    HlmTabsImports,
    HlmTextareaImports,
    HlmToggleGroupImports,
  ],
  providers: [provideIcons({ lucidePlus, lucideX })],
  templateUrl: './site-dialog.component.html',
  host: { class: 'grid gap-4 min-w-0' },
})
export class SiteDialogComponent {
  private readonly _ref = inject<BrnDialogRef<SiteView | undefined>>(BrnDialogRef);
  private readonly _service = inject(SitesService);
  protected readonly site = injectBrnDialogContext<SiteDialogContext>().site;
  protected readonly codes = CODES;
  protected readonly saving = signal(false);
  protected readonly tab = signal('site');
  protected readonly preview = signal<SitePreview | null>(null);
  readonly codeLabel = (v: number) => CODES.find((c) => c.value === v)?.label ?? String(v);
  readonly protocolLabel = (v: string) => v.toUpperCase();
  readonly rateLabel = (v: RateMode) =>
    ({ global: 'Global limit (settings)', off: 'No limit', custom: 'Custom' })[v];

  protected readonly form = new FormGroup({
    type: new FormControl<SiteType>(this.site?.type ?? 'proxy', { nonNullable: true }),
    domain: new FormControl(this.site?.domain ?? '', { nonNullable: true }),
    aliases: new FormControl(lines(this.site?.aliases), { nonNullable: true }),
    upstream: new FormControl(this.site?.upstream ?? '', { nonNullable: true }),
    redirect_to: new FormControl(this.site?.redirect_to ?? '', { nonNullable: true }),
    redirect_code: new FormControl<301 | 302 | 307 | 308>(this.site?.redirect_code ?? 301, {
      nonNullable: true,
    }),
    preserve_path: new FormControl(this.site?.preserve_path ?? true, { nonNullable: true }),
    root: new FormControl(this.site?.root ?? '', { nonNullable: true }),
    spa: new FormControl(this.site?.spa ?? false, { nonNullable: true }),
    autoindex: new FormControl(this.site?.autoindex ?? false, { nonNullable: true }),
    listen_port: new FormControl<number | null>(this.site?.listen_port ?? null),
    protocol: new FormControl<'tcp' | 'udp'>(this.site?.protocol ?? 'tcp', { nonNullable: true }),
    access: new FormControl<Access>(this.site?.access ?? 'public', { nonNullable: true }),
    allow: new FormControl(lines(this.site?.allow), { nonNullable: true }),
    deny: new FormControl(lines(this.site?.deny), { nonNullable: true }),
    auth: new FormControl(!!this.site?.basic_auth, { nonNullable: true }),
    users: new FormArray(
      (this.site?.basic_auth?.users ?? []).map((u) => userGroup(u.username, true)),
    ),
    rate_mode: new FormControl<RateMode>(
      this.site?.rate_limit == null ? 'global' : this.site.rate_limit === 0 ? 'off' : 'custom',
      { nonNullable: true },
    ),
    rate_limit: new FormControl<number | null>(this.site?.rate_limit || 30, [
      Validators.min(1),
      Validators.max(100000),
    ]),
    websocket: new FormControl(this.site?.websocket ?? false, { nonNullable: true }),
    timeout: new FormControl<number | null>(this.site?.timeout ?? null, [
      Validators.min(1),
      Validators.max(86400),
    ]),
    upstream_host: new FormControl(this.site?.upstream_host ?? false, { nonNullable: true }),
    intercept_errors: new FormControl(this.site?.intercept_errors ?? false, { nonNullable: true }),
    strict_headers: new FormControl(this.site?.strict_headers ?? false, { nonNullable: true }),
    error_pages: new FormControl(this.site?.error_pages ?? true, { nonNullable: true }),
    hsts_preload: new FormControl(this.site?.hsts_preload ?? false, { nonNullable: true }),
    no_cache: new FormControl(this.site?.no_cache ?? false, { nonNullable: true }),
    headers: new FormArray((this.site?.headers ?? []).map(headerGroup)),
    hide_headers: new FormControl(lines(this.site?.hide_headers), { nonNullable: true }),
    request_headers: new FormArray((this.site?.request_headers ?? []).map(headerGroup)),
    routes: new FormArray((this.site?.routes ?? []).map(routeGroup)),
    max_body_size: new FormControl(this.site?.max_body_size ?? '10m', {
      nonNullable: true,
      validators: [Validators.pattern(/^[0-9]{1,5}[kmgKMG]?$/)],
    }),
    enabled: new FormControl(this.site?.enabled ?? true, { nonNullable: true }),
  });

  private readonly _value = toSignal(this.form.valueChanges.pipe(startWith(this.form.value)), {
    initialValue: this.form.value,
  });
  protected readonly type = computed(() => this._value().type ?? 'proxy');
  protected readonly access = computed(() => this._value().access ?? 'public');
  protected readonly auth = computed(() => !!this._value().auth);
  protected readonly rateMode = computed(() => this._value().rate_mode ?? 'global');

  constructor() {
    // Validators follow the type: only the fields of that type are required
    this.form.controls.type.valueChanges
      .pipe(startWith(this.form.controls.type.value), takeUntilDestroyed())
      .subscribe((type) => this.applyValidators(type));
    // Turning basic auth on starts with one user
    this.form.controls.auth.valueChanges.pipe(takeUntilDestroyed()).subscribe((on) => {
      if (on && !this.form.controls.users.length) this.addUser();
    });
  }

  private applyValidators(type: SiteType) {
    const c = this.form.controls;
    c.domain.setValidators(
      type === 'stream' ? [] : [Validators.required, Validators.pattern(DOMAIN_RE)],
    );
    c.upstream.setValidators(
      type === 'proxy'
        ? [Validators.required, Validators.pattern(UPSTREAM_RE)]
        : type === 'stream'
          ? [Validators.required, Validators.pattern(HOSTPORT_RE)]
          : [],
    );
    c.redirect_to.setValidators(
      type === 'redirect' ? [Validators.required, Validators.pattern(REDIRECT_RE)] : [],
    );
    c.root.setValidators(
      type === 'static' ? [Validators.required, Validators.pattern(FOLDER_RE)] : [],
    );
    c.listen_port.setValidators(
      type === 'stream' ? [Validators.required, Validators.min(1), Validators.max(65535)] : [],
    );
    Object.values(c).forEach((ctrl) => ctrl.updateValueAndValidity({ emitEvent: false }));
  }

  protected addHeader(list: 'headers' | 'request_headers') {
    this.form.controls[list].push(headerGroup());
  }

  protected addRoute() {
    this.form.controls.routes.push(routeGroup());
  }

  protected addUser() {
    this.form.controls.users.push(userGroup());
  }

  /** Text areas checked here: their entries are validated one by one */
  protected listInvalid(name: 'allow' | 'deny' | 'aliases' | 'hide_headers') {
    const re = { allow: CIDR_RE, deny: CIDR_RE, aliases: DOMAIN_RE, hide_headers: HIDE_HEADER_RE }[
      name
    ];
    const list = toList(this.form.controls[name].value);
    if (name === 'allow' && this.access() === 'allowlist' && !list.length) return true;
    return list.some((v) => !re.test(name === 'aliases' ? v.toLowerCase() : v));
  }

  /** The form as the API takes it */
  private input(): SiteInput {
    const v = this.form.getRawValue();
    return {
      type: v.type,
      domain: v.domain.trim().toLowerCase(),
      aliases: toList(v.aliases).map((a) => a.toLowerCase()),
      upstream: v.upstream.trim(),
      redirect_to: v.redirect_to.trim(),
      redirect_code: v.redirect_code,
      preserve_path: v.preserve_path,
      root: v.root.trim(),
      spa: v.spa,
      autoindex: v.autoindex,
      listen_port: v.listen_port ?? undefined,
      protocol: v.protocol,
      access: v.access,
      allow: v.access === 'allowlist' ? toList(v.allow) : [],
      deny: toList(v.deny),
      basic_auth: v.auth
        ? {
            users: v.users.map((u) => ({
              username: u.username.trim(),
              ...(u.password ? { password: u.password } : {}),
            })),
          }
        : null,
      rate_limit:
        v.rate_mode === 'global' ? null : v.rate_mode === 'off' ? 0 : (v.rate_limit ?? 30),
      websocket: v.websocket,
      timeout: v.timeout || null,
      upstream_host: v.upstream_host,
      intercept_errors: v.intercept_errors,
      strict_headers: v.strict_headers,
      error_pages: v.error_pages,
      hsts_preload: v.hsts_preload,
      no_cache: v.no_cache,
      headers: v.headers.map((h) => ({ name: h.name.trim(), value: h.value.trim() })),
      hide_headers: toList(v.hide_headers),
      request_headers:
        v.type === 'proxy'
          ? v.request_headers.map((h) => ({ name: h.name.trim(), value: h.value.trim() }))
          : [],
      routes:
        v.type === 'proxy'
          ? v.routes.map((r) => ({
              ...r,
              path: r.path.trim(),
              upstream: r.upstream.trim(),
              public: v.access !== 'public' && r.public,
            }))
          : [],
      max_body_size: v.max_body_size,
      enabled: v.enabled,
    };
  }

  private invalid() {
    const lists = (['allow', 'deny', 'aliases', 'hide_headers'] as const).some((n) =>
      this.listInvalid(n),
    );
    return this.form.invalid || lists;
  }

  /** Tab change: the preview tab renders the current form */
  async selectTab(tab: string) {
    this.tab.set(tab);
    if (tab !== 'preview') return;
    this.preview.set(null);
    if (this.invalid()) {
      this.form.markAllAsTouched();
      this.preview.set({ error: 'Fix the highlighted fields first.' });
      return;
    }
    try {
      this.preview.set(await firstValueFrom(this._service.preview(this.input(), this.site?.id)));
    } catch {
      this.preview.set({ error: 'The preview could not be rendered.' });
    }
  }

  async save() {
    if (this.invalid()) {
      this.form.markAllAsTouched();
      // The field may be on another tab
      toast.error('Some fields need attention', {
        description: 'Check the highlighted fields on each tab.',
      });
      return;
    }
    this.saving.set(true);
    try {
      const input = this.input();
      const saved = await firstValueFrom(
        this.site ? this._service.update(this.site.id, input) : this._service.create(input),
      );
      this._ref.close(saved);
    } finally {
      this.saving.set(false);
    }
  }

  close() {
    this._ref.close(undefined);
  }
}
