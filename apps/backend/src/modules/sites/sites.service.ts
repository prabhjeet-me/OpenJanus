import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { EngineStatus, NginxStatus } from '../engine/engine.dto.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';
import { Site, SiteDto, SiteView } from './sites.dto.js';

/** Ports OpenJanus itself listens on */
const RESERVED_PORTS = [80, 443, 51820];

/** Stands in for password hashes in a preview (a valid SHA-512 crypt shape) */
const PREVIEW_HASH = `$6$preview$${'x'.repeat(86)}`;

type SiteFields = Omit<Site, 'id' | 'created_at' | 'updated_at'>;

/**
 * Sites managed in the admin UI. Stored in state/sites.json; the engine
 * validates and renders them (`openjanus apply`) next to hand-written configs.
 */
@Injectable()
export class SitesService {
  constructor(
    private readonly _state: StateService,
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  private get file() {
    return this._state.path('state', 'sites.json');
  }

  /** Sites as stored (password hashes included) */
  all() {
    return this._state.read<Site[]>(this.file, []);
  }

  /** Sites with their live state (applied / skipped / waiting for a certificate) */
  async list(): Promise<{ sites: SiteView[]; files: NginxStatus['files'] }> {
    const [sites, status] = await Promise.all([
      this.all(),
      this._engine.status(),
    ]);
    return {
      sites: sites.map((s) => this.view(s, status)),
      // Hand-written files, built-ins and raw files, read-only here
      files: (status.nginx?.files ?? []).filter((f) => f.source !== 'ui'),
    };
  }

  async create(dto: SiteDto) {
    const now = new Date().toISOString();
    const fields = await this.normalize(dto);
    const site = await this._state.update<Site[], Site>(
      this.file,
      [],
      async (sites) => {
        const created: Site = {
          ...fields,
          id: randomBytes(6).toString('hex'),
          created_at: now,
          updated_at: now,
        };
        await this.checkConflicts(created, sites);
        return [[...sites, created], created];
      },
    );
    await this._audit.log('site.created', this.label(site), this.summary(site));
    return this.applied(site);
  }

  async update(id: string, dto: SiteDto) {
    const current = (await this.all()).find((s) => s.id === id);
    if (!current) throw new NotFoundException('Site not found');
    const fields = await this.normalize(dto, current);
    const site = await this._state.update<Site[], Site>(
      this.file,
      [],
      async (sites) => {
        const existing = sites.find((s) => s.id === id);
        if (!existing) throw new NotFoundException('Site not found');
        const updated: Site = {
          ...fields,
          id,
          created_at: existing.created_at,
          updated_at: new Date().toISOString(),
        };
        await this.checkConflicts(updated, sites);
        return [sites.map((s) => (s.id === id ? updated : s)), updated];
      },
    );
    await this._audit.log('site.updated', this.label(site), {
      ...this.summary(site),
      enabled: site.enabled,
    });
    return this.applied(site);
  }

  async setEnabled(id: string, enabled: boolean) {
    const site = await this._state.update<Site[], Site>(
      this.file,
      [],
      (sites) => {
        const current = sites.find((s) => s.id === id);
        if (!current) throw new NotFoundException('Site not found');
        const updated = {
          ...current,
          enabled,
          updated_at: new Date().toISOString(),
        };
        return [sites.map((s) => (s.id === id ? updated : s)), updated];
      },
    );
    await this._audit.log(
      enabled ? 'site.enabled' : 'site.disabled',
      this.label(site),
    );
    return this.applied(site);
  }

  async remove(id: string) {
    const site = await this._state.update<Site[], Site>(
      this.file,
      [],
      (sites) => {
        const current = sites.find((s) => s.id === id);
        if (!current) throw new NotFoundException('Site not found');
        return [sites.filter((s) => s.id !== id), current];
      },
    );
    await this._audit.log('site.deleted', this.label(site));
    await this._engine.apply();
  }

  /**
   * The nginx configuration a site becomes, without saving it. Passwords are
   * not hashed for this (a placeholder hash stands in).
   */
  async preview(dto: SiteDto, id?: string) {
    const fields = this.fields(dto);
    if (dto.basic_auth)
      fields.basic_auth = {
        users: dto.basic_auth.users.map((u) => ({
          username: u.username,
          hash: PREVIEW_HASH,
        })),
      };
    return this._engine.previewSite({
      ...fields,
      id: id && /^[a-z0-9]{6,32}$/.test(id) ? id : 'preview000',
    });
  }

  /** The rendered configuration of a saved site */
  async config(id: string) {
    if (!(await this.all()).some((s) => s.id === id))
      throw new NotFoundException('Site not found');
    return { conf: await this._engine.nginxFile(`site:${id}`) };
  }

  /** Applies the change, requests a certificate if needed, returns the site's live state */
  private async applied(site: Site): Promise<SiteView> {
    await this._engine.apply();
    if (site.type !== 'stream' && site.enabled)
      await this._engine.ensureCertificates();
    return this.view(site, await this._engine.status());
  }

  /** Site fields from the form: only those of the site's type, defaults filled in */
  private fields(dto: SiteDto): SiteFields {
    const common = {
      type: dto.type,
      access: dto.access,
      allow: dto.access === 'allowlist' ? [...new Set(dto.allow ?? [])] : [],
      deny: [...new Set(dto.deny ?? [])],
      enabled: dto.enabled ?? true,
    };
    if (dto.type === 'stream') {
      return {
        ...common,
        upstream: dto.upstream,
        listen_port: dto.listen_port,
        protocol: dto.protocol ?? 'tcp',
      };
    }
    const web: Partial<Site> = {
      domain: dto.domain,
      aliases: [...new Set(dto.aliases ?? [])],
      error_pages: dto.error_pages ?? true,
      strict_headers: dto.strict_headers ?? false,
      hsts_preload: dto.hsts_preload ?? false,
      no_cache: dto.no_cache ?? false,
      headers: dto.headers ?? [],
      hide_headers: [...new Set(dto.hide_headers ?? [])],
      rate_limit: dto.rate_limit ?? null,
      basic_auth: null,
    };
    if (dto.type === 'redirect') {
      return {
        ...common,
        ...web,
        redirect_to: dto.redirect_to,
        redirect_code: dto.redirect_code ?? 301,
        preserve_path: dto.preserve_path ?? true,
      };
    }
    if (dto.type === 'static') {
      return {
        ...common,
        ...web,
        root: dto.root,
        spa: dto.spa ?? false,
        autoindex: dto.autoindex ?? false,
      };
    }
    if (dto.intercept_errors && dto.error_pages === false) {
      throw new BadRequestException(
        'Replacing app error pages needs the OpenJanus error pages',
      );
    }
    return {
      ...common,
      ...web,
      upstream: dto.upstream,
      websocket: dto.websocket ?? false,
      timeout: dto.timeout ?? null,
      upstream_host: dto.upstream_host ?? false,
      request_headers: dto.request_headers ?? [],
      routes: (dto.routes ?? []).map((r) => ({
        path: r.path,
        upstream: r.upstream,
        strip_path: r.strip_path ?? false,
        websocket: r.websocket ?? false,
        public: r.public ?? false,
      })),
      intercept_errors: dto.intercept_errors ?? false,
      max_body_size: dto.max_body_size ?? '10m',
    } as SiteFields;
  }

  /** fields() plus password hashes: new passwords are hashed by the engine, empty ones keep the current hash */
  private async normalize(dto: SiteDto, current?: Site): Promise<SiteFields> {
    const fields = this.fields(dto);
    if (dto.type === 'stream' || !dto.basic_auth) return fields;
    const usernames = dto.basic_auth.users.map((u) => u.username);
    if (new Set(usernames).size !== usernames.length)
      throw new BadRequestException('Basic auth: each user name once');
    const users = [];
    for (const user of dto.basic_auth.users) {
      const hash = user.password
        ? await this._engine.hashPassword(user.password)
        : current?.basic_auth?.users.find((u) => u.username === user.username)
            ?.hash;
      if (!hash)
        throw new BadRequestException(
          `Basic auth: set a password for ${user.username}`,
        );
      users.push({ username: user.username, hash });
    }
    return { ...fields, basic_auth: { users } };
  }

  /** One site per domain / alias / port; CB_DOMAINS, ADMIN_DOMAIN and extra certificate domains are taken */
  private async checkConflicts(site: Site, sites: Site[]) {
    const others = sites.filter((s) => s.id !== site.id);
    if (site.type === 'stream') {
      if (RESERVED_PORTS.includes(site.listen_port!))
        throw new ConflictException(
          `Port ${site.listen_port} is used by OpenJanus`,
        );
      const clash = others.find(
        (s) =>
          s.type === 'stream' &&
          s.listen_port === site.listen_port &&
          s.protocol === site.protocol,
      );
      if (clash)
        throw new ConflictException(
          `Port ${site.listen_port}/${site.protocol} is already used by another site`,
        );
      return;
    }
    const names = [site.domain!, ...(site.aliases ?? [])];
    const taken = new Set(
      others
        .filter((s) => s.type !== 'stream')
        .flatMap((s) => [s.domain!, ...(s.aliases ?? [])]),
    );
    const used = names.find((n) => taken.has(n));
    if (used) throw new ConflictException(`${used} already has a site`);
    const status = await this._engine.status();
    const admin = status.admin.domain?.toLowerCase();
    if (admin && names.includes(admin))
      throw new ConflictException(`${admin} is the admin UI's domain`);
    for (const d of status.certificates.domains) {
      if (!names.includes(d.domain)) continue;
      if (d.source === 'env') {
        throw new ConflictException(
          `${d.domain} is in CB_DOMAINS: it is served by a hand-written config in /etc/openjanus/conf`,
        );
      }
      if (d.source === 'extra')
        throw new ConflictException(
          `${d.domain} is an extra certificate domain (for a hand-written or raw config)`,
        );
    }
  }

  private view(site: Site, status: EngineStatus): SiteView {
    const file = status.nginx?.files.find((f) => f.file === `site:${site.id}`);
    const invalid = status.sites?.errors.find((e) => e.id === site.id);
    const names = site.domain ? [site.domain, ...(site.aliases ?? [])] : [];
    const certs = names
      .map((n) => status.certificates.domains.find((d) => d.domain === n))
      .filter((c) => !!c);
    const cert = certs[0];
    const waiting = certs.find((c) => ['pending', 'failed'].includes(c.status));
    let state: SiteView['state'];
    let error: string | null = null;
    if (!site.enabled) state = 'disabled';
    else if (invalid) [state, error] = ['invalid', invalid.error];
    else if (file?.applied) state = 'applied';
    else if (waiting)
      [state, error] = ['pending', waiting.last_error?.error ?? null];
    else [state, error] = ['skipped', file?.error ?? 'Not applied yet'];
    return {
      ...site,
      // Hashes never leave the server
      basic_auth: site.basic_auth
        ? {
            users: site.basic_auth.users.map((u) => ({ username: u.username })),
          }
        : null,
      state,
      error,
      certificate: cert
        ? {
            status: cert.status,
            not_after: cert.not_after,
            last_error: cert.last_error?.error ?? null,
          }
        : null,
    };
  }

  /** Audit details: what kind of site, never secrets */
  private summary(site: Site) {
    return {
      type: site.type,
      access: site.access,
      basic_auth: !!site.basic_auth,
      headers: site.headers?.length ?? 0,
      routes: site.routes?.length ?? 0,
    };
  }

  private label(site: Site) {
    return site.type === 'stream'
      ? `:${site.listen_port}/${site.protocol}`
      : site.domain!;
  }
}
