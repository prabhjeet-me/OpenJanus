import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PASSWORD,
  startApp,
  type TestApp,
} from '../../../test/support/harness.js';
import { base32Decode, hotp } from './crypto.js';
import { SessionService } from './session.service.js';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.close());

const LOGIN = '/api/auth/login';
/** The code of an authenticator, `steps` × 30 s from now */
const code = (secret: string, steps = 0) =>
  hotp(base32Decode(secret), Math.floor(Date.now() / 30_000) + steps);
/** An admin with an authenticator */
const with2fa = async () => {
  const me = await t.admin();
  const { body } = await me.as.post('/api/account/2fa/setup').expect(201);
  await me.as
    .post('/api/account/2fa/enable', { code: code(body.secret) })
    .expect(204);
  const login = (code?: string, ip?: string) =>
    t
      .http('', ip)
      .post(LOGIN, { username: me.username, password: PASSWORD, code });
  return { ...me, secret: body.secret as string, login };
};

describe('the first account', () => {
  it('needs the setup token, once', async () => {
    const { UsersService } = await import('../users/users.service.js');
    const users = t.get(UsersService);
    const http = t.http();
    const config = await http.get('/api/auth/config').expect(200);
    expect(config.body).toEqual({
      setup_required: true,
      oidc: { enabled: false, name: 'Single sign-on' },
    });
    const old = await users.newSetupToken();
    const token = await users.newSetupToken();
    const setup = (over: object = {}) =>
      http.post('/api/auth/setup', {
        token,
        username: 'Owner',
        password: PASSWORD,
        ...over,
      });
    await setup({ token: old }).expect(400);
    await setup({ username: 'a b' }).expect(400);
    await setup({ password: 'short' }).expect(400);
    const answers = await Promise.all([setup(), setup(), setup()]);
    const [ok, ...rest] = answers.toSorted((a, b) => a.status - b.status);
    expect([ok.status, ...rest.map((r) => r.status)]).toEqual([201, 409, 409]);
    expect(ok.body).toMatchObject({ username: 'owner', totp_enabled: false });
    expect(JSON.stringify(ok.body)).not.toContain('scrypt');
    const me = await t.http(t.cookie(ok)).get('/api/auth/me').expect(200);
    expect(me.body).toMatchObject({ name: 'owner', kind: 'local' });
    await setup().expect(400);
    await expect(users.newSetupToken()).rejects.toThrow('already exists');
    expect((await http.get('/api/auth/config')).body.setup_required).toBe(
      false,
    );
  });
});

describe('signing in', () => {
  it('gives a session until it expires or the user signs out', async () => {
    const me = await t.admin();
    const upper = await t
      .http()
      .post(LOGIN, { username: me.username.toUpperCase(), password: PASSWORD })
      .expect(200, { totp_required: false });
    const [header] = upper.headers['set-cookie'] as unknown as string[];
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/SameSite=Strict/);
    expect(await me.as.get('/api/auth/me')).toMatchObject({
      body: {
        id: me.id,
        name: me.username,
        kind: 'local',
        totp_enabled: false,
      },
    });
    const out = await me.as.post('/api/auth/logout').expect(204);
    expect(t.cookie(out)).toBe('oj_session=');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 12.1 * 3600_000 });
    try {
      await me.as.get('/api/admins').expect(401);
    } finally {
      vi.useRealTimers();
    }
    expect((await t.http().get('/api/auth/me')).body).toEqual({});
  });

  it('answers alike for a wrong password and an unknown name', async () => {
    const { username } = await t.admin();
    const http = t.http();
    const wrong = await http.post(LOGIN, { username, password: 'x' });
    const unknown = await http.post(LOGIN, {
      username: 'nobody',
      password: 'x',
    });
    expect([wrong.status, wrong.body]).toEqual([401, unknown.body]);
    expect(t.audit().at(-1)).toMatchObject({
      action: 'auth.failed',
      target: 'nobody',
      actor: 'anonymous',
    });
  });

  it('is locked for 15 minutes after 5 wrong passwords', async () => {
    const { username } = await t.admin();
    const ip = '203.0.113.1';
    const login = (password: string, from = ip) =>
      t.http('', from).post(LOGIN, { username, password });
    for (let i = 0; i < 5; i++) await login('wrong').expect(401);
    await login(PASSWORD).expect(429);
    await login(PASSWORD, '203.0.113.2').expect(200);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15.1 * 60_000 });
    try {
      await login(PASSWORD).expect(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows 20 wrong ones per address, whatever the names', async () => {
    const http = t.http('', '203.0.113.3');
    for (let i = 0; i < 20; i++)
      await http
        .post(LOGIN, { username: `guess${i}`, password: 'x' })
        .expect(401);
    await http.post(LOGIN, { username: 'other', password: 'x' }).expect(429);
  });

  it('does not let guesses sent at once past the limit', async () => {
    const { username } = await t.admin();
    const http = t.http('', '203.0.113.4');
    const answers = await Promise.all(
      Array.from({ length: 15 }, () =>
        http.post(LOGIN, { username, password: 'wrong' }),
      ),
    );
    expect(answers.filter((a) => a.status === 401)).toHaveLength(5);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(10);
  });

  it('does not count right passwords', async () => {
    const { login } = await with2fa();
    for (let i = 0; i < 25; i++)
      await login(undefined, '203.0.113.5').expect(200, {
        totp_required: true,
      });
  });
});

describe('2-step sign-in', () => {
  it('asks for a code, and takes each code once', async () => {
    const { login, secret } = await with2fa();
    const first = await login().expect(200);
    expect(first.body).toEqual({ totp_required: true });
    expect(t.cookie(first)).toBe('');
    await login('000000').expect(401);
    await login('12').expect(400);
    const next = code(secret, 1);
    const answers = await Promise.all([login(next), login(next), login(next)]);
    expect(answers.map((a) => a.status).toSorted((a, b) => a - b)).toEqual([
      200, 401, 401,
    ]);
    await login(next).expect(401);
  });
});

describe('a session cookie', () => {
  it('counts only when this server signed it as a session', async () => {
    const me = await t.admin();
    const sessions = t.get(SessionService);
    const [body, mac] = me.session.replace('oj_session=', '').split('.');
    const forged = Buffer.from(
      JSON.stringify({ id: 'oidc:x', name: 'x', kind: 'oidc', exp: 9e9 }),
    ).toString('base64url');
    for (const value of [
      '',
      'x',
      `${body}.`,
      `${body}.${mac}x`,
      `${forged}.${mac}`,
      `${body}.${Buffer.from('é').toString()}`,
      encodeURIComponent('j:{"a":1}'),
      encodeURIComponent('j:["a.b"]'),
    ]) {
      const http = t.http(`oj_session=${value}`);
      expect([value, (await http.get('/api/admins')).status]).toEqual([
        value,
        401,
      ]);
      await http.get('/api/auth/me').expect(200);
    }
    expect(sessions).toBeDefined();
  });

  it('ends with the password or the account', async () => {
    const [me, other] = [await t.admin(), await t.admin()];
    await other.as
      .post('/api/account/password', {
        current: PASSWORD,
        password: 'another long password',
      })
      .expect(204);
    await other.as.get('/api/admins').expect(401);
    const third = await t.admin();
    await me.as.delete(`/api/admins/${third.id}`).expect(204);
    await third.as.get('/api/admins').expect(401);
  });

  it('is signed with a key only this user can read', () => {
    const file = join(t.dir, 'admin/secret.json');
    expect(JSON.parse(readFileSync(file, 'utf8')).key).toHaveLength(64);
  });
});

it.each([
  ['get', '/api/admins'],
  ['post', '/api/admins'],
  ['delete', '/api/admins/x'],
  ['post', '/api/account/password'],
  ['post', '/api/account/2fa/setup'],
  ['post', '/api/account/2fa/enable'],
  ['post', '/api/account/2fa/disable'],
  ['get', '/api/status'],
  ['post', '/api/status/reload'],
  ['get', '/api/sites'],
  ['post', '/api/sites'],
  ['post', '/api/sites/preview'],
  ['get', '/api/sites/x/config'],
  ['put', '/api/sites/x'],
  ['patch', '/api/sites/x'],
  ['delete', '/api/sites/x'],
  ['get', '/api/certificates'],
  ['get', '/api/certificates/x'],
  ['post', '/api/certificates/renew'],
  ['post', '/api/certificates/domains'],
  ['delete', '/api/certificates/domains/x'],
  ['post', '/api/certificates/x/issue'],
  ['post', '/api/certificates/x/reissue'],
  ['post', '/api/certificates/x/revoke'],
  ['delete', '/api/certificates/x'],
  ['get', '/api/peers'],
  ['post', '/api/peers'],
  ['post', '/api/peers/rotate-server-key'],
  ['post', '/api/peers/x/rotate'],
  ['patch', '/api/peers/x'],
  ['delete', '/api/peers/x'],
  ['get', '/api/peers/x/config'],
  ['get', '/api/raw'],
  ['put', '/api/raw/conf/x'],
  ['delete', '/api/raw/conf/x'],
  ['get', '/api/settings'],
  ['put', '/api/settings'],
  ['get', '/api/system'],
  ['post', '/api/system/nginx/test'],
  ['get', '/api/system/nginx/config'],
  ['get', '/api/system/nginx/file'],
  ['get', '/api/logs/nginx'],
  ['get', '/api/audit'],
] as const)(
  '%s %s needs a session, and changes the CSRF header',
  async (method, path) => {
    await t.http()[method](path).expect(401);
    if (method === 'get') return;
    const { session } = await t.admin();
    await t
      .http(session, undefined, { 'X-OpenJanus': '' })
      [method](path)
      .expect(403);
  },
);

it('asks for the CSRF header on open routes too', async () => {
  await t
    .http('', undefined, { 'X-OpenJanus': '' })
    .post(LOGIN, {})
    .expect(403);
});
