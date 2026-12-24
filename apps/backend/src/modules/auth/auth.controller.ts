import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ClsService } from 'nestjs-cls';
import { SessionUser } from '../../common/dtos/session.dto.js';
import { AuditService } from '../audit/audit.service.js';
import { toView, UsersService } from '../users/users.service.js';
import { LoginDto, SetupDto } from './auth.dto.js';
import { matchTotp, verifyPassword } from './crypto.js';
import { LoginLimiter } from './login-limiter.js';
import { OidcFlow, OidcService } from './oidc.service.js';
import { Public } from './session.guard.js';
import { SessionService } from './session.service.js';

const OIDC_COOKIE = 'oj_oidc';

/** Sign-in, first-account setup, single sign-on and the current session */
@Controller('auth')
export class AuthController {
  private readonly _limiter = new LoginLimiter();

  constructor(
    private readonly _users: UsersService,
    private readonly _sessions: SessionService,
    private readonly _oidc: OidcService,
    private readonly _audit: AuditService,
    private readonly _cls: ClsService,
  ) {}

  /** What the sign-in page needs: first-run setup, SSO button */
  @Public()
  @Get('config')
  async config() {
    return {
      setup_required: await this._users.setupRequired(),
      oidc: { enabled: this._oidc.enabled, name: this._oidc.name },
    };
  }

  /** Creates the first admin with the setup token and signs it in */
  @Public()
  @Post('setup')
  async setup(
    @Body() dto: SetupDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const account = await this._users.setup(
      dto.token,
      dto.username,
      dto.password,
    );
    await this._sessions.start(res, {
      id: account.id,
      name: account.username,
      kind: 'local',
    });
    await this._audit.log(
      'admin.setup',
      account.username,
      undefined,
      account.username,
    );
    return toView(account);
  }

  /**
   * Password sign-in. With an authenticator, the first call (no code) answers
   * { totp_required: true } and the second call must include the code.
   */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const username = dto.username.toLowerCase();
    const ip = req.ip ?? 'unknown';
    const takeBack = this._limiter.attempt(ip, username);

    const account = await this._users.byUsername(username);
    // Same work and same message whether or not the account exists
    const ok = await verifyPassword(
      dto.password,
      account?.password_hash ??
        'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==',
    );
    if (!account || !ok) {
      await this._audit.log('auth.failed', username, { ip }, 'anonymous');
      throw new UnauthorizedException('Wrong username or password');
    }
    if (account.totp_secret && !dto.code) {
      takeBack();
      return { totp_required: true };
    }
    const step = account.totp_secret
      ? matchTotp(account.totp_secret, dto.code!)
      : null;
    let accepted = !account.totp_secret || step !== null;
    if (accepted)
      await this._users.modify(account.id, (a) => {
        // A code already used (replayed within its 30 s window) is refused too;
        // checked inside the write, so requests sent at once can't share a code
        if (step !== null) {
          accepted = step > (a.totp_last_step ?? -1);
          if (!accepted) return;
          a.totp_last_step = step;
        }
        a.last_login_at = new Date().toISOString();
      });
    if (!accepted) {
      await this._audit.log(
        'auth.failed',
        username,
        { ip, reason: '2-step code' },
        'anonymous',
      );
      throw new UnauthorizedException('Wrong 2-step code');
    }
    takeBack();
    this._limiter.succeed(ip, username);
    await this._sessions.start(res, {
      id: account.id,
      name: account.username,
      kind: 'local',
    });
    await this._audit.log(
      'auth.login',
      account.username,
      { ip },
      account.username,
    );
    return { totp_required: false };
  }

  /** Public: clearing the cookie is harmless, and works after a password change ended the session */
  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    this._sessions.end(res);
  }

  /** The signed-in user, or null (public: the app asks before anyone signs in) */
  @Public()
  @Get('me')
  async me() {
    const user = this._cls.get<SessionUser | undefined>('user');
    if (!user) return null;
    const account =
      user.kind === 'local' ? await this._users.byId(user.id) : undefined;
    return { ...user, totp_enabled: !!account?.totp_secret };
  }

  /** Redirects to the provider (GET: a plain link from the sign-in page; errors go back there) */
  @Public()
  @Get('oidc/start')
  async oidcStart(@Req() req: Request, @Res() res: Response) {
    try {
      const { url, flow } = await this._oidc.start(this.callbackUrl(req));
      // Lax: the provider sends the browser back with a top-level GET
      res.cookie(
        OIDC_COOKIE,
        this._sessions.sign(OIDC_COOKIE, flow),
        this._sessions.cookieOptions(600_000, 'lax'),
      );
      res.redirect(url);
    } catch (e: any) {
      this.loginError(res, e);
    }
  }

  /** Provider callback: signs in and returns to the app (errors go to /login?error=...) */
  @Public()
  @Get('oidc/callback')
  async oidcCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('error') error?: string,
  ) {
    const flow = this._sessions.verify<OidcFlow>(
      OIDC_COOKIE,
      req.cookies?.[OIDC_COOKIE],
    );
    res.clearCookie(
      OIDC_COOKIE,
      this._sessions.cookieOptions(undefined, 'lax'),
    );
    try {
      if (error) throw new Error(error);
      if (!flow || flow.exp < Date.now() / 1000)
        throw new Error('Sign-in took too long, please try again');
      const user = await this._oidc.finish(
        this.callbackUrl(req) + new URL(req.originalUrl, 'http://local').search,
        flow,
      );
      await this._sessions.start(res, user);
      await this._audit.log(
        'auth.login',
        user.name,
        { ip: req.ip, method: 'oidc' },
        user.name,
      );
      res.redirect('/');
    } catch (e: any) {
      this.loginError(res, e);
    }
  }

  /** Back to the sign-in page, which shows the reason */
  private loginError(res: Response, e: any) {
    res.redirect(
      `/login?error=${encodeURIComponent(e?.message || 'Single sign-on failed')}`,
    );
  }

  /** https://<admin domain>/api/auth/oidc/callback (from the proxy's forwarded host) */
  private callbackUrl(req: Request) {
    return `${req.protocol}://${req.get('host')}/api/auth/oidc/callback`;
  }
}
