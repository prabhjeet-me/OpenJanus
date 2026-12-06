import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ClsService } from 'nestjs-cls';
import { SessionService } from './session.service.js';

const PUBLIC = 'openjanus:public';

/** Route reachable without a session (health, sign-in, setup) */
export const Public = () => SetMetadata(PUBLIC, true);

/** Every request that changes something must send this header (CSRF check) */
export const CSRF_HEADER = 'x-openjanus';

/**
 * Global guard: a valid session for every route not marked @Public(), and the
 * CSRF header on every non-GET request. Browsers can't add a custom header to
 * a cross-site request without CORS, which this API never allows.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly _sessions: SessionService,
    private readonly _reflector: Reflector,
    private readonly _cls: ClsService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers[CSRF_HEADER] !== '1'
    ) {
      throw new ForbiddenException('Missing X-OpenJanus header');
    }
    const isPublic = this._reflector.getAllAndOverride<boolean>(PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const user = await this._sessions.read(req);
    if (user) this._cls.set('user', user);
    if (isPublic) return true;
    if (!user) throw new UnauthorizedException('Please sign in');
    return true;
  }
}
