import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineStatus } from '../engine/engine.dto.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';
import { RAW_KINDS, RAW_NAME_RE, RawFileView, RawKind } from './raw.dto.js';

/**
 * Raw nginx files written in the admin UI (state/raw/<kind>/<name>.conf).
 * nginx runs them as root, so the engine only loads them when the operator
 * set ADMIN_RAW_CONFIG=true; without it they can't be written here either.
 * A file that fails `nginx -t` is skipped, like a hand-written one.
 */
@Injectable()
export class RawService {
  constructor(
    private readonly _state: StateService,
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  private path(kind: RawKind, name: string) {
    return this._state.path('state', 'raw', kind, `${name}.conf`);
  }

  /** Whether raw files are allowed, and every file with its state */
  async list(): Promise<{ enabled: boolean; files: RawFileView[] }> {
    const status = await this._engine.status();
    const files: RawFileView[] = [];
    for (const kind of RAW_KINDS) {
      for (const entry of (
        await this._state.list(this._state.path('state', 'raw', kind))
      ).sort()) {
        const name = entry.replace(/\.conf$/, '');
        if (!entry.endsWith('.conf') || !RAW_NAME_RE.test(name)) continue;
        files.push(
          this.view(
            kind,
            name,
            (await this._state.readText(this.path(kind, name))) ?? '',
            status,
          ),
        );
      }
    }
    return { enabled: status.admin.raw_config, files };
  }

  /** Creates or replaces a file and applies it; returns whether nginx took it */
  async save(kind: RawKind, name: string, content: string) {
    await this.ensureEnabled();
    const existed =
      (await this._state.readText(this.path(kind, name))) !== null;
    await this._state.writeText(
      this.path(kind, name),
      content.endsWith('\n') ? content : `${content}\n`,
    );
    await this._audit.log(
      existed ? 'raw.updated' : 'raw.created',
      `${kind}/${name}`,
      { bytes: content.length },
    );
    await this._engine.apply();
    return this.view(kind, name, content, await this._engine.status());
  }

  async remove(kind: RawKind, name: string) {
    await this.ensureEnabled();
    if ((await this._state.readText(this.path(kind, name))) === null)
      throw new NotFoundException('File not found');
    await this._state.remove(this.path(kind, name));
    await this._audit.log('raw.deleted', `${kind}/${name}`);
    await this._engine.apply();
  }

  private async ensureEnabled() {
    if (!(await this._engine.status()).admin.raw_config) {
      throw new ForbiddenException(
        'Raw nginx files are off: the operator must set ADMIN_RAW_CONFIG=true',
      );
    }
  }

  private view(
    kind: RawKind,
    name: string,
    content: string,
    status: EngineStatus,
  ): RawFileView {
    const file = status.nginx?.files.find(
      (f) => f.source === 'raw' && f.file === `raw:${kind}/${name}`,
    );
    return {
      kind,
      name,
      content,
      applied: !!file?.applied,
      error: file
        ? file.error
        : status.admin.raw_config
          ? 'Not applied yet'
          : 'Raw files are off (ADMIN_RAW_CONFIG)',
    };
  }
}
