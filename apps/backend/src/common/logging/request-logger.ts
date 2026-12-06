import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';
import { SessionUser } from '../dtos/session.dto.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';

const logger = new Logger('HTTP');

/** Reuse an incoming request id (e.g. from a proxy) or create a new one */
export const requestIdGenerator = (req: Request) =>
  (req.headers[REQUEST_ID_HEADER.toLowerCase()] as string) || randomUUID();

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
      req.originalUrl,
      res.statusCode,
      `${Date.now() - start}ms`,
      who,
    ].join(' ');
    if (res.statusCode >= 500) logger.error(message);
    else if (res.statusCode >= 400) logger.warn(message);
    else logger.log(message);
  });
};
