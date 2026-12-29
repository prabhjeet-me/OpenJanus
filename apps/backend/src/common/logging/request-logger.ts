import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';
import { SessionUser } from '../dtos/session.dto.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';

const logger = new Logger('HTTP');

/** Reuse an incoming request id (e.g. from a proxy) or create a new one; anything odd stays out of the log */
export const requestIdGenerator = (req: Request) => {
  const id = req.headers[REQUEST_ID_HEADER.toLowerCase()];
  return typeof id === 'string' && /^[\w.:-]{1,80}$/.test(id)
    ? id
    : randomUUID();
};

/** Sets the request id header and logs each request once it finishes */
export const requestLoggerSetup = (
  cls: ClsService,
  req: Request,
  res: Response,
) => {
  const id = cls.getId();
  const store = cls.get() as { user?: SessionUser };
  const start = Date.now();
  res.setHeader(REQUEST_ID_HEADER, id);
  res.on('finish', () => {
    const who = store.user ? `user=${store.user.name}` : 'anonymous';
    const message = [
      `[${id}]`,
      req.method,
      // The provider's answer carries a sign-in code
      req.originalUrl.replace(/^(\/api\/auth\/oidc\/callback)\?.*/i, '$1'),
      res.statusCode,
      `${Date.now() - start}ms`,
      who,
    ].join(' ');
    if (res.statusCode >= 500) logger.error(message);
    else if (res.statusCode >= 400) logger.warn(message);
    else logger.log(message);
  });
};
