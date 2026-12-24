import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadGatewayException, ValidationPipe, type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { vi } from 'vitest';
import { FakeEngine } from './engine.js';

/** Waits until `check` stops throwing (work that runs after the response) */
export async function eventually<T>(
  check: () => T | Promise<T>,
  ms = 5000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

const FATAL = ['uncaughtException', 'unhandledRejection'] as const;

/** Runs `fn` and returns the errors nobody handled: in production each one ends the process */
export async function crashes(fn: () => Promise<unknown>) {
  const errors: string[] = [];
  const others = FATAL.map((e) => process.listeners(e as never));
  for (const e of FATAL) {
    process.removeAllListeners(e);
    process.on(e, (error: Error) => errors.push(error.message));
  }
  try {
    await fn();
    await new Promise((r) => setTimeout(r, 100));
  } finally {
    FATAL.forEach((e, i) => {
      process.removeAllListeners(e);
      for (const l of others[i]) process.on(e, l as never);
    });
  }
  return errors;
}

export const PASSWORD = 'correct horse battery';

/**
 * Boots the real AppModule, set up like main.ts, on its own state folder,
 * listening on a free port. The engine command is replaced (see engine.ts).
 */
export async function startApp(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'openjanus-'));
  // process.env wins over apps/backend/.env, so a developer's settings never leak in
  Object.assign(process.env, {
    TZ: 'UTC',
    NODE_ENV: 'test',
    ADMIN_HOST: '127.0.0.1',
    ADMIN_PORT: '8090',
    ADMIN_DOMAIN: 'admin.test',
    OJ_VAR_DIR: dir,
    ENGINE_COMMAND: 'no-such-engine',
    ADMIN_SESSION_HOURS: '12',
    ADMIN_COOKIE_SECURE: 'false',
    ADMIN_UPDATE_CHECK: 'false',
    ADMIN_OIDC_ISSUER: '',
    ADMIN_OIDC_CLIENT_ID: '',
    ADMIN_OIDC_CLIENT_SECRET: '',
    ADMIN_OIDC_NAME: '',
    ADMIN_OIDC_ALLOWED: '',
    ADMIN_OIDC_ROLE: '',
    ...env,
  });

  // Imported after process.env is set: the module reads it on import
  const load = {
    app: await import('../../src/app.module.js'),
    engine: await import('../../src/modules/engine/engine.service.js'),
    users: await import('../../src/modules/users/users.service.js'),
  };
  const engine = new FakeEngine(dir);
  const exec = vi
    .spyOn(load.engine.EngineService.prototype, 'exec')
    .mockImplementation(async (args, { input } = {}) => {
      try {
        return await engine.run(args, input);
      } catch (e) {
        throw new BadGatewayException((e as Error).message);
      }
    });
  const module = await Test.createTestingModule({
    imports: [load.app.AppModule],
  }).compile();
  const app = module.createNestApplication<NestExpressApplication>({
    logger: process.env.TEST_LOGS ? undefined : false,
  });
  // Same as bootstrap() in main.ts
  app.set('trust proxy', 'loopback');
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  // Closed at the end even when a test left one hanging
  const sockets = new Set<Socket>();
  app.getHttpServer().on('connection', (s: Socket) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  /** supertest, with a cookie, from its own address and with the CSRF header */
  let n = 0;
  const http = (
    cookie = '',
    ip = `198.51.${n >> 8}.${n++ & 255}`,
    headers: Record<string, string> = {},
  ) => {
    const call =
      (method: 'get' | 'post' | 'put' | 'patch' | 'delete') =>
      (path: string, body?: object) => {
        const r = request(app.getHttpServer())
          [method](path)
          .set({ 'X-OpenJanus': '1', 'X-Forwarded-For': ip, ...headers });
        if (cookie) r.set('Cookie', cookie);
        return body === undefined ? r : r.send(body);
      };
    return {
      get: call('get'),
      post: call('post'),
      put: call('put'),
      patch: call('patch'),
      delete: call('delete'),
    };
  };
  /** The cookie an answer sets, as the browser sends it back */
  const cookie = (
    res: { headers: Record<string, any> },
    name = 'oj_session',
  ): string =>
    (res.headers['set-cookie'] ?? [])
      .map((c: string) => c.split(';')[0])
      .findLast((c: string) => c.startsWith(`${name}=`)) ?? '';

  /** A local admin, signed in */
  const admin = async (username = `admin${n++}`) => {
    const users = app.get(load.users.UsersService);
    const { id } = await users.create(username, PASSWORD);
    const login = await http()
      .post('/api/auth/login', { username, password: PASSWORD })
      .expect(200);
    const session = cookie(login);
    return { id, username, session, as: http(session) };
  };

  return {
    app,
    url,
    dir,
    engine,
    get: <T>(type: Type<T>) => app.get<T>(type),
    http,
    cookie,
    admin,
    /** A JSON file of the state folder */
    file: (...path: string[]) =>
      JSON.parse(readFileSync(join(dir, ...path), 'utf8')),
    /** The audit log, oldest first */
    audit: (): any[] =>
      readFileSync(join(dir, 'admin/audit.log'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l)),
    async close() {
      for (const s of sockets) s.destroy();
      await app.close();
      exec.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;
