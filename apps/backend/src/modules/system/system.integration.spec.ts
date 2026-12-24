import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
let as: Awaited<ReturnType<TestApp['admin']>>['as'];
beforeAll(async () => {
  t = await startApp({
    ADMIN_UPDATE_CHECK: 'true',
    ADMIN_SESSION_HOURS: '48',
  });
  ({ as } = await t.admin());
});
afterAll(() => t.close());
beforeEach(() => t.engine.reset());

it('looks for a newer image, seldom, but soon again after a failure', async () => {
  const hub = vi.spyOn(globalThis, 'fetch');
  const update = async () =>
    (await as.get('/api/system').expect(200)).body.update;
  const names = (...list: string[]) =>
    Response.json({ results: list.map((name) => ({ name })) });
  const later = (ms: number) =>
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });
  try {
    hub.mockResolvedValue(new Response('', { status: 503 }));
    expect(await update()).toMatchObject({
      current: '2.3.0',
      latest: null,
      available: false,
      error: 'Could not reach Docker Hub',
    });
    await update();
    expect(hub).toHaveBeenCalledTimes(1);
    later(11 * 60_000);
    hub.mockImplementation(async () =>
      names('latest', '2.9.1-alpine', '2.10.0-alpine', '3.0.0-rc.1-alpine'),
    );
    expect(await update()).toMatchObject({
      latest: '2.10.0',
      available: true,
      error: null,
    });
    later(3600_000);
    await update();
    expect(hub).toHaveBeenCalledTimes(2);
    later(6 * 3600_000);
    hub.mockImplementation(async () => names('latest'));
    expect(await update()).toMatchObject({ latest: null, available: false });
    later(6.1 * 3600_000);
    hub.mockImplementation(async () => names('2.3.0-alpine'));
    expect(await update()).toMatchObject({ available: false });
    t.engine.on(/^versions$/, () => '{"openjanus":"dev"}');
    expect(await update()).toMatchObject({ current: 'dev', available: false });
  } finally {
    vi.useRealTimers();
    hub.mockRestore();
  }
});

it('shows the live nginx configuration', async () => {
  await as.post('/api/system/nginx/test').expect(200, {
    ok: true,
    output: 'fine',
  });
  const dump = await as.get('/api/system/nginx/config').expect(200);
  expect(dump.body).toEqual({ config: 'nginx dump\n' });
  expect(t.audit().at(-1).action).toBe('nginx.config_viewed');
  const file = (origin: string) =>
    as.get(`/api/system/nginx/file?origin=${origin}`);
  expect((await file('conf/own.conf').expect(200)).body).toEqual({
    origin: 'conf/own.conf',
    content: 'nginx show conf/own.conf\n',
  });
  t.engine.reset();
  await file('a&origin=b').expect(400);
  await file('conf/a%00b').expect(400);
  await as.get('/api/system/nginx/file').expect(400);
  expect(t.engine.ran()).toEqual([]);
});

it('shows logs and the audit log', async () => {
  t.engine.on(/^logs/, (args) => `one\n\n${args.join(' ')}\n`);
  const logs = async (query = '') =>
    (await as.get(`/api/logs/nginx${query}`).expect(200)).body.lines;
  expect(await logs()).toEqual(['one', 'logs nginx 300']);
  expect(await logs('?lines=99999')).toEqual(['one', 'logs nginx 2000']);
  expect(await logs('?lines=-5')).toEqual(['one', 'logs nginx 1']);
  expect(await logs('?lines=x')).toEqual(['one', 'logs nginx 300']);
  await as.get('/api/logs/passwd').expect(404);
  const { body } = await as.get('/api/audit?limit=1').expect(200);
  expect(body).toHaveLength(1);
});

it('reloads and reports the status', async () => {
  expect((await as.get('/api/status').expect(200)).body.version).toBe('2.3.0');
  t.engine.reset();
  await as.post('/api/status/reload').expect(200);
  expect(t.engine.ran()).toEqual(['apply', 'status']);
  await t.http().get('/api/health').expect(200, { status: 'ok' });
});
