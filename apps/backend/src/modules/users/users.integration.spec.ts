import {
  PASSWORD,
  startApp,
  type TestApp,
} from '../../../test/support/harness.js';
import { base32Decode, hotp } from '../auth/crypto.js';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.close());

const code = (secret: string) =>
  hotp(base32Decode(secret), Math.floor(Date.now() / 30_000));

describe('admins', () => {
  it('are added, listed without secrets and removed', async () => {
    const me = await t.admin();
    const { body } = await me.as
      .post('/api/admins', { username: 'asha.v', password: PASSWORD })
      .expect(201);
    await me.as
      .post('/api/admins', { username: 'asha.v', password: PASSWORD })
      .expect(409);
    const list = await me.as.get('/api/admins').expect(200);
    expect(list.body.map((a: any) => a.username)).toEqual([
      me.username,
      'asha.v',
    ]);
    expect(Object.keys(list.body[0]).toSorted()).toEqual([
      'created_at',
      'id',
      'last_login_at',
      'totp_enabled',
      'username',
    ]);
    await me.as.delete(`/api/admins/${me.id}`).expect(409);
    await me.as.delete('/api/admins/nobody').expect(404);
    await me.as.delete(`/api/admins/${body.id}`).expect(204);
    expect(
      t
        .audit()
        .slice(-2)
        .map((e) => [e.actor, e.action, e.target]),
    ).toEqual([
      [me.username, 'admin.created', 'asha.v'],
      [me.username, 'admin.removed', 'asha.v'],
    ]);
  });

  it('always leave one', async () => {
    const [a, b] = [await t.admin(), await t.admin()];
    const { body } = await a.as.get('/api/admins');
    for (const other of body)
      if (![a.id, b.id].includes(other.id))
        await a.as.delete(`/api/admins/${other.id}`).expect(204);
    const answers = await Promise.all([
      a.as.delete(`/api/admins/${b.id}`),
      b.as.delete(`/api/admins/${a.id}`),
    ]);
    expect(answers.filter((r) => r.status === 204)).toHaveLength(1);
  });

  it.each([
    { username: 'ab' },
    { username: 'Asha' },
    { username: '../x' },
    { password: 'too short' },
    { password: undefined },
  ])('refuses %j', async (over) => {
    const { as } = await t.admin();
    await as
      .post('/api/admins', { username: 'valid', password: PASSWORD, ...over })
      .expect(400);
  });
});

describe('the own account', () => {
  it('changes its password with the current one', async () => {
    const me = await t.admin();
    const change = (current: string, password: string) =>
      me.as.post('/api/account/password', { current, password });
    await change('wrong', 'another long password').expect(403);
    await change(PASSWORD, 'short').expect(400);
    await change(PASSWORD, 'another long password').expect(204);
    const login = (password: string) =>
      t.http().post('/api/auth/login', { username: me.username, password });
    await login(PASSWORD).expect(401);
    await login('another long password').expect(200);
    expect(JSON.stringify(t.audit())).not.toContain('another long');
  });

  it('turns 2-step sign-in on with a code and off with the password', async () => {
    const me = await t.admin();
    const post = (path: string, body?: object) =>
      me.as.post(`/api/account/2fa/${path}`, body);
    await post('enable', { code: '123456' }).expect(403);
    const { body } = await post('setup').expect(201);
    expect(body.otpauth_url).toBe(
      `otpauth://totp/OpenJanus%3A${me.username}?secret=${body.secret}&issuer=OpenJanus&algorithm=SHA1&digits=6&period=30`,
    );
    const enabled = async () =>
      (await me.as.get('/api/auth/me')).body.totp_enabled;
    expect(await enabled()).toBe(false);
    await post('enable', { code: code(body.secret) }).expect(204);
    expect(await enabled()).toBe(true);
    await post('disable', { password: 'wrong' }).expect(403);
    await post('disable', { password: PASSWORD }).expect(204);
    expect(await enabled()).toBe(false);
  });

  it('cannot swap its authenticator without the password', async () => {
    const me = await t.admin();
    const post = (path: string, body?: object) =>
      me.as.post(`/api/account/2fa/${path}`, body);
    const first = await post('setup');
    await post('enable', { code: code(first.body.secret) }).expect(204);
    await post('setup').expect(409);
    expect(
      t.file('admin/users.json').find((a: any) => a.id === me.id).totp_secret,
    ).toBe(first.body.secret);
  });

  it('confirms the secret the code belongs to', async () => {
    const me = await t.admin();
    const setup = () => me.as.post('/api/account/2fa/setup');
    const first = await setup();
    const answers = await Promise.all([
      setup(),
      me.as.post('/api/account/2fa/enable', { code: code(first.body.secret) }),
      setup(),
    ]);
    const saved = t
      .file('admin/users.json')
      .find((a: any) => a.id === me.id).totp_secret;
    expect(saved).toBe(answers[1].status === 204 ? first.body.secret : null);
  });
});
