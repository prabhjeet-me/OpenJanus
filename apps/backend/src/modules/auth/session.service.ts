import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { CookieOptions, Request, Response } from 'express';
import { SessionPayload, SessionUser } from '../../common/dtos/session.dto.js';
import { EnvironmentVariables } from '../../common/environment/environment.validator.js';
import { StateService } from '../state/state.service.js';
import { UsersService } from '../users/users.service.js';
import { randomToken, safeEqual } from './crypto.js';

export const SESSION_COOKIE = 'oj_session';

/**
 * Stateless sessions: an HMAC-signed cookie (HttpOnly, SameSite=Strict,
 * Secure). Local sessions also carry the account's session_version, so a
 * password change or removal ends them. The signing key lives in
 * admin/secret.json and is created on first start.
 */
@Injectable()
export class SessionService implements OnModuleInit {
  private _key!: Buffer;

  constructor(
    private readonly _state: StateService,
    private readonly _users: UsersService,
    private readonly _config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async onModuleInit() {
    const file = this._state.path('admin', 'secret.json');
    let secret: { key: string } | null = null;
    try {
      secret = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      secret = null;
    }
    if (!secret?.key) {
      secret = { key: randomToken(48) };
      await this._state.write(file, secret, true);
    }
    this._key = Buffer.from(secret.key, 'base64url');
  }

  /**
   * "<payload>.<signature>" for any JSON value. The signature covers the
   * purpose (cookie name), so a value signed for one cookie is worth nothing in another.
   */
  sign(purpose: string, value: unknown): string {
    const body = Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${body}.${this.mac(purpose, body)}`;
  }

  /** The value if it was signed for `purpose`, else null (cookies can be objects: "j:{...}") */
  verify<T>(purpose: string, token: unknown): T | null {
    if (typeof token !== 'string') return null;
    const [body, mac] = token.split('.');
    if (!body || !mac || !safeEqual(mac, this.mac(purpose, body))) return null;
    try {
      return JSON.parse(Buffer.from(body, 'base64url').toString()) as T;
    } catch {
      return null;
    }
  }

  cookieOptions(
    maxAgeMs?: number,
    sameSite: 'strict' | 'lax' = 'strict',
  ): CookieOptions {
    return {
      httpOnly: true,
      secure: this._config.get('ADMIN_COOKIE_SECURE', { infer: true }),
      sameSite,
      path: '/',
      ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
    };
  }

  /** Starts a session for `user` */
  async start(res: Response, user: SessionUser) {
    const hours = this._config.get('ADMIN_SESSION_HOURS', { infer: true });
    let ver = 0;
    if (user.kind === 'local')
      ver = (await this._users.byId(user.id))?.session_version ?? 0;
    const payload: SessionPayload = {
      ...user,
      ver,
      exp: Math.floor(Date.now() / 1000) + hours * 3600,
    };
    res.cookie(
      SESSION_COOKIE,
      this.sign(SESSION_COOKIE, payload),
      this.cookieOptions(hours * 3600_000),
    );
  }

  end(res: Response) {
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  /** The signed-in user, or null (expired, tampered, account gone, password changed) */
  async read(req: Request): Promise<SessionUser | null> {
    const payload = this.verify<SessionPayload>(
      SESSION_COOKIE,
      req.cookies?.[SESSION_COOKIE],
    );
    if (!payload || !(payload.exp > Date.now() / 1000)) return null;
    if (payload.kind === 'local') {
      const account = await this._users.byId(payload.id);
      if (!account || account.session_version !== payload.ver) return null;
      return { id: account.id, name: account.username, kind: 'local' };
    }
    if (payload.kind !== 'oidc') return null;
    return { id: payload.id, name: payload.name, kind: 'oidc' };
  }

  private mac(purpose: string, body: string) {
    return createHmac('sha256', this._key)
      .update(`${purpose}.${body}`)
      .digest('base64url');
  }
}
