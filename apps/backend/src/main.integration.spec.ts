import { createServer, type AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { PASSWORD, startApp, type TestApp } from '../test/support/harness.js';

/** The real main.ts: the other specs copy its set-up, this one checks the original */
let t: TestApp;
let app: INestApplication;
let url: string;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const port = await freePort();
  t = await startApp({ ADMIN_PORT: String(port), ADMIN_COOKIE_SECURE: '' });
  const create = NestFactory.create.bind(NestFactory);
  vi.spyOn(NestFactory, 'create').mockImplementation(
    (async (module: any, options: any) =>
      (app = await create(module, { ...options, logger: false }))) as never,
  );
  await import('./main.js');
  url = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await app?.close();
  await t.close();
});

it('serves the API as the other specs assume', async () => {
  const health = await request(url).get('/api/health').expect(200);
  expect(health.headers).not.toHaveProperty('x-powered-by');
  expect(health.headers).not.toHaveProperty('access-control-allow-origin');
  const { username } = await t.admin();
  const login = (body: object) =>
    request(url)
      .post('/api/auth/login')
      .set({ 'X-OpenJanus': '1', 'X-Forwarded-For': '203.0.113.8' })
      .send({ username, password: PASSWORD, ...body });
  await login({ unknown: 1 }).expect(400);
  const { headers } = await login({}).expect(200);
  // On HTTPS only, by default
  expect(headers['set-cookie'][0]).toContain('Secure');
  expect(t.audit().at(-1).details.ip).toBe('203.0.113.8');
  const [cookie] = headers['set-cookie'][0].split(';');
  await request(url).get('/api/admins').set('Cookie', cookie).expect(200);
});
