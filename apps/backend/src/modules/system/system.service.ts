import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../../common/environment/environment.validator.js';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';

/** Where the image is published; only its public tag list is read */
const TAGS_URL =
  'https://hub.docker.com/v2/repositories/prabhjeetme/openjanus/tags?page_size=100';
const CHECK_EVERY_MS = 6 * 3600_000;
const RETRY_AFTER_MS = 10 * 60_000; // after a failed check

export interface UpdateInfo {
  enabled: boolean;
  current: string;
  latest: string | null;
  available: boolean;
  checked_at: string | null;
  error: string | null;
}

/** Versions, update check and the live nginx configuration (read-only) */
@Injectable()
export class SystemService {
  private readonly _logger = new Logger(SystemService.name);
  private _cache: {
    at: number;
    latest: string | null;
    error: string | null;
  } | null = null;

  constructor(
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
    private readonly _config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /** Component versions and whether a newer OpenJanus image is published */
  async info() {
    const versions = await this._engine.versions();
    return { versions, update: await this.update(versions.openjanus) };
  }

  nginxTest() {
    return this._engine.nginxTest();
  }

  /** The whole live configuration (nginx -T); audited, raw files may hold secrets */
  async nginxDump() {
    const config = await this._engine.nginxDump();
    await this._audit.log('nginx.config_viewed', null);
    return { config };
  }

  /** One configuration file (the engine checks the origin) */
  async nginxFile(origin: string) {
    return { origin, content: await this._engine.nginxFile(origin) };
  }

  /** Compares the running version with the newest x.y.z tag on Docker Hub (cached 6 h, a failure 10 min) */
  private async update(current: string): Promise<UpdateInfo> {
    const enabled = this._config.get('ADMIN_UPDATE_CHECK', { infer: true });
    if (!enabled)
      return {
        enabled,
        current,
        latest: null,
        available: false,
        checked_at: null,
        error: null,
      };
    const keep = this._cache?.error ? RETRY_AFTER_MS : CHECK_EVERY_MS;
    if (!this._cache || Date.now() - this._cache.at > keep) {
      try {
        const res = await fetch(TAGS_URL, {
          signal: AbortSignal.timeout(5000),
          headers: { 'User-Agent': 'openjanus-admin' },
        });
        if (!res.ok) throw new Error(`Docker Hub answered ${res.status}`);
        const body = (await res.json()) as { results?: { name: string }[] };
        const versions = (body.results ?? [])
          .map((t) => /^(\d+)\.(\d+)\.(\d+)-alpine$/.exec(t.name))
          .filter((m) => !!m);
        const newest = versions.sort((a, b) => compare(b, a))[0];
        this._cache = {
          at: Date.now(),
          latest: newest ? `${newest[1]}.${newest[2]}.${newest[3]}` : null,
          error: null,
        };
      } catch (e: any) {
        this._logger.warn(`Update check failed: ${e?.message}`);
        this._cache = {
          at: Date.now(),
          latest: null,
          error: 'Could not reach Docker Hub',
        };
      }
    }
    const parsed = /^(\d+)\.(\d+)\.(\d+)/.exec(current);
    const latest = this._cache.latest
      ? /^(\d+)\.(\d+)\.(\d+)/.exec(this._cache.latest)
      : null;
    return {
      enabled,
      current,
      latest: this._cache.latest,
      // Development builds ("dev", "lab") never claim an update
      available: !!parsed && !!latest && compare(latest, parsed) > 0,
      checked_at: new Date(this._cache.at).toISOString(),
      error: this._cache.error,
    };
  }
}

/** Compares two [_, major, minor, patch] matches */
function compare(a: RegExpExecArray, b: RegExpExecArray) {
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i]);
    if (d) return d;
  }
  return 0;
}
