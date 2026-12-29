import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
let as: Awaited<ReturnType<TestApp['admin']>>['as'];
beforeAll(async () => {
  t = await startApp();
  ({ as } = await t.admin());
});
afterAll(() => t.close());
beforeEach(async () => {
  t.engine.reset();
  const { body } = await as.get('/api/sites');
  for (const s of body.sites) await as.delete(`/api/sites/${s.id}`);
  t.engine.reset();
});

const PROXY = {
  type: 'proxy',
  domain: 'app.example.test',
  upstream: 'http://app:8080',
  access: 'public',
};
const STREAM = {
  type: 'stream',
  upstream: 'db:5432',
  listen_port: 5432,
  access: 'vpn',
};
const post = (over: object = {}) =>
  as.post('/api/sites', { ...PROXY, ...over });
const add = async (over: object = {}): Promise<any> =>
  (await post(over).expect(201)).body;
const saved = () => t.file('state/sites.json');

describe('a site', () => {
  it('is saved with its defaults, applied and gets a certificate', async () => {
    const site = await add({ domain: ' App.Example.test ' });
    expect(site).toMatchObject({
      domain: 'app.example.test',
      state: 'applied',
      error: null,
      enabled: true,
      error_pages: true,
      max_body_size: '10m',
      rate_limit: null,
      basic_auth: null,
      allow: [],
      routes: [],
    });
    expect(t.engine.ran()).toEqual([
      'status',
      'apply',
      'certs ensure --async',
      'status',
    ]);
    const { body } = await as.get('/api/sites').expect(200);
    expect(body.sites).toMatchObject([{ id: site.id }]);
    expect(body.files).toMatchObject([{ file: 'conf/own.conf' }]);
    expect(t.audit().at(-1)).toMatchObject({
      action: 'site.created',
      target: 'app.example.test',
      details: { type: 'proxy', basic_auth: false },
    });
  });

  it('keeps only the options of its type', async () => {
    const redirect = await add({
      type: 'redirect',
      redirect_to: 'https://new.example.test/x',
      root: 'www',
    });
    expect(redirect).toMatchObject({ redirect_code: 301, preserve_path: true });
    expect(redirect).not.toHaveProperty('root');
    expect(redirect).not.toHaveProperty('upstream');
    expect(
      await add({ type: 'static', domain: 's.example.test', root: 'shop' }),
    ).toMatchObject({ root: 'shop', spa: false, autoindex: false });
    t.engine.reset();
    const stream = await add({ ...STREAM, domain: undefined });
    expect(stream).toMatchObject({ listen_port: 5432, protocol: 'tcp' });
    expect(stream).not.toHaveProperty('domain');
    expect(t.engine.ran()).not.toContain('certs ensure --async');
  });

  it('is changed, switched off and on, and deleted', async () => {
    const { id, created_at } = await add();
    const path = `/api/sites/${id}`;
    const { body } = await as
      .put(path, {
        ...PROXY,
        domain: 'new.example.test',
        routes: [{ path: '/api', upstream: 'http://api:1' }],
      })
      .expect(200);
    expect(body).toMatchObject({
      id,
      created_at,
      domain: 'new.example.test',
      routes: [{ path: '/api', strip_path: false, public: false }],
    });
    await as.patch(path, { enabled: false }).expect(200);
    expect((await as.get('/api/sites')).body.sites[0].state).toBe('disabled');
    expect((await as.patch(path, { enabled: true })).body.state).toBe(
      'applied',
    );
    const { body: config } = await as.get(`${path}/config`).expect(200);
    expect(config.conf).toBe(`nginx show site:${id}\n`);
    await as.delete(path).expect(204);
    expect(t.engine.ran().at(-1)).toBe('apply');
    await as.delete(path).expect(404);
    await as.patch(path, { enabled: true }).expect(404);
    await as.put(path, PROXY).expect(404);
    await as.get(`${path}/config`).expect(404);
  });

  it('says why it is not live', async () => {
    const { id } = await add();
    const state = async () => {
      const { body } = await as.get('/api/sites');
      return [body.sites[0].state, body.sites[0].error];
    };
    t.engine.skipped[`site:${id}`] = 'unknown directive';
    expect(await state()).toEqual(['skipped', 'unknown directive']);
    t.engine.domains = [
      { domain: PROXY.domain, source: 'ui', status: 'failed' },
    ];
    expect(await state()).toEqual(['pending', null]);
    t.engine.on(/^status$/, () =>
      JSON.stringify({
        nginx: null,
        sites: { errors: [{ id, error: 'bad upstream' }] },
        certificates: { domains: [] },
        admin: {},
      }),
    );
    expect(await state()).toEqual(['invalid', 'bad upstream']);
  });

  it('is previewed without being saved', async () => {
    const { body } = await as
      .post('/api/sites/preview?id=abcdef123456', {
        ...PROXY,
        basic_auth: { users: [{ username: 'a', password: 'secret-pass' }] },
      })
      .expect(200);
    expect(JSON.parse(body.conf)).toMatchObject({
      id: 'abcdef123456',
      domain: PROXY.domain,
    });
    expect(body.conf).not.toContain('secret-pass');
    const odd = await as.post('/api/sites/preview?id=../x', PROXY);
    expect(JSON.parse(odd.body.conf).id).toBe('preview000');
    expect(saved()).toEqual([]);
  });
});

describe('names and ports', () => {
  it('belong to one site', async () => {
    const { id } = await add({ aliases: ['www.example.test'] });
    await post().expect(409);
    await post({ domain: 'www.example.test' }).expect(409);
    await post({ domain: 'b.test', aliases: [PROXY.domain] }).expect(409);
    await as.put(`/api/sites/${id}`, PROXY).expect(200);
    await add({ domain: 'www.example.test' });
    await add(STREAM);
    await post(STREAM).expect(409);
    await add({ ...STREAM, protocol: 'udp' });
    await post({ ...STREAM, listen_port: 443 }).expect(409);
  });

  it('of the server itself are taken', async () => {
    t.engine.domains = [
      { domain: 'env.test', source: 'env', status: 'valid' },
      { domain: 'extra.test', source: 'extra', status: 'valid' },
      { domain: 'old.test', source: 'ui', status: 'valid' },
    ];
    for (const domain of ['admin.test', 'env.test', 'extra.test'])
      await post({ domain }).expect(409);
    await add({ domain: 'old.test' });
  });

  it('go to one of two sites created at once', async () => {
    const answers = await Promise.all([post(), post(), post()]);
    expect(answers.map((a) => a.status).toSorted((a, b) => a - b)).toEqual([
      201, 409, 409,
    ]);
    expect(saved()).toHaveLength(1);
  });
});

describe('password protection', () => {
  const users = (...list: object[]) => ({ basic_auth: { users: list } });

  it('stores hashes, never shows them, and keeps those not changed', async () => {
    const site = await add(users({ username: 'a', password: 'password-a' }));
    expect(site.basic_auth).toEqual({ users: [{ username: 'a' }] });
    expect(JSON.stringify(t.engine.calls.map((c) => c.args))).not.toContain(
      'password-a',
    );
    await as
      .put(`/api/sites/${site.id}`, {
        ...PROXY,
        ...users({ username: 'a' }, { username: 'b', password: 'password-b' }),
      })
      .expect(200);
    expect(saved()[0].basic_auth.users).toEqual([
      { username: 'a', hash: '$6$hash$password-a' },
      { username: 'b', hash: '$6$hash$password-b' },
    ]);
    const { body } = await as.get('/api/sites');
    expect(JSON.stringify(body)).not.toContain('$6$');
    expect(JSON.stringify(t.audit())).not.toContain('$6$');
  });

  it('keeps a password changed at the same moment', async () => {
    const { id } = await add(
      users({ username: 'a', password: 'old-password' }),
    );
    const put = (user: object, rest: object = {}) =>
      as.put(`/api/sites/${id}`, { ...PROXY, ...rest, ...users(user) });
    let started = () => {};
    const hashing = new Promise<void>((r) => (started = r));
    t.engine.on(/^passwd$/, async () => {
      started();
      await new Promise((r) => setTimeout(r, 50));
      return '$6$hash$new';
    });
    const first = put({ username: 'a', password: 'new-password' }).then(
      (r) => r.status,
    );
    await hashing;
    // Read before the new password is saved, written after it
    const second = put({ username: 'a' }, { websocket: true }).then(
      (r) => r.status,
    );
    expect(await Promise.all([first, second])).toEqual([200, 200]);
    expect(saved()[0].basic_auth.users[0].hash).toBe('$6$hash$new');
  });

  it.each([
    users({ username: 'a' }),
    users({ username: 'a', password: 'short' }),
    users({ username: 'a', password: 'two\nlines-of' }),
    users({ username: 'a:b', password: 'password-a' }),
    users(),
    users(null as never),
    users(
      { username: 'a', password: 'password-a' },
      { username: 'a', password: 'password-b' },
    ),
  ])('refuses %j', async (over) => {
    await post(over).expect(400);
  });
});

it.each([
  { type: 'php' },
  { domain: undefined },
  { domain: '*.example.test' },
  { domain: 'a.test; }' },
  { upstream: 'http://app:80/path' },
  { upstream: 'http://$host' },
  { upstream: 'unix:/run/x' },
  { access: 'everyone' },
  { access: 'allowlist' },
  { access: 'allowlist', allow: [] },
  { access: 'allowlist', allow: ['example.test'] },
  { deny: ['1.2.3.4; allow all'] },
  { aliases: ['a b'] },
  { headers: [{ name: 'X-A', value: 'a"; return 200' }] },
  { headers: [{ name: 'X-A', value: '$host' }] },
  { headers: [{ name: 'Connection', value: 'x' }] },
  { headers: [{ name: 'X A', value: 'x' }] },
  { hide_headers: ['a*b'] },
  { routes: [{ path: '/', upstream: 'http://a' }] },
  { routes: [{ path: '/a b', upstream: 'http://a' }] },
  { max_body_size: '10 m' },
  { timeout: 0 },
  { rate_limit: -1 },
  { intercept_errors: true, error_pages: false },
  { type: 'redirect', redirect_to: 'javascript:x' },
  { type: 'static', root: '../etc' },
  { ...STREAM, upstream: 'http://db:1' },
  { ...STREAM, listen_port: 70000 },
  { id: 'x' },
])('refuses %j', async (over) => {
  await post(over).expect(400);
  expect(saved()).toEqual([]);
});
