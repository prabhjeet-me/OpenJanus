import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { SessionUser } from '../../common/dtos/session.dto.js';
import { StateService } from '../state/state.service.js';

export interface AuditEntry {
  at: string;
  /** Username, or "system" outside a request */
  actor: string;
  action: string;
  target: string | null;
  details?: Record<string, unknown>;
  request_id?: string;
}

/** Who changed what in the admin UI: one JSON line per action in admin/audit.log */
@Injectable()
export class AuditService {
  constructor(
    private readonly _state: StateService,
    private readonly _cls: ClsService,
  ) {}

  private get file() {
    return this._state.path('admin', 'audit.log');
  }

  /** Records one action; `details` must not contain secrets */
  async log(
    action: string,
    target: string | null,
    details?: Record<string, unknown>,
    actor?: string,
  ) {
    const active = this._cls.isActive();
    const entry: AuditEntry = {
      at: new Date().toISOString(),
      actor:
        actor ??
        (active
          ? this._cls.get<SessionUser | undefined>('user')?.name
          : undefined) ??
        'system',
      action,
      target,
      ...(details ? { details } : {}),
      ...(active && this._cls.getId() ? { request_id: this._cls.getId() } : {}),
    };
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    await appendFile(this.file, JSON.stringify(entry) + '\n', { mode: 0o600 });
  }

  /** Newest first */
  async list(limit = 200): Promise<AuditEntry[]> {
    let text = '';
    try {
      text = await readFile(this.file, 'utf8');
    } catch {
      return [];
    }
    return text
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .reverse()
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as AuditEntry];
        } catch {
          return [];
        }
      });
  }
}
