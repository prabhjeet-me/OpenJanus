import { Logger } from '@nestjs/common';
import { startApp, type TestApp } from '../../../test/support/harness.js';
import { startProvider } from '../../../test/support/oidc.js';

let t: TestApp;
let provider: Awaited<ReturnType<typeof startProvider>>;
beforeAll(async () => {
  provider = await startProvider();
  t = await startApp({
    ADMIN_OIDC_ISSUER: provider.url,
    ADMIN_OIDC_CLIENT_ID: 'openjanus',
    ADMIN_OIDC_CLIENT_SECRET: 'secret',
    ADMIN_OIDC_NAME: 'Keycloak',
    ADMIN_OIDC_ALLOWED: 'Asha@corp.test, ravi',
    ADMIN_OIDC_ROLE: 'openjanus-admin',
  });
});
afterAll(async () => {
  await t.close();
  await provider.close();
});

const START = '/api/auth/oidc/start';
/** Starts a sign-in, as the button does */
const start = async () => {
  const res = await t.http().get(START).expect(302);
  return { url: res.headers.location, flow: t.cookie(res, 'oj_oidc') };
};
/** A whole sign-in of someone with these claims */
const signIn = async (id: object, access: object = {}) => {
  const { url, flow } = await start();
  return t
    .http(flow)
    .get(provider.approve(url, id, access))
    .expect(302);
};
const refused = (res: { headers: Record<string, string> }) =>
  decodeURIComponent(
    /^\/login\?error=(.+)$/.exec(res.headers.location)?.[1] ?? '',
  );

it('fails back to the sign-in page while the provider is down', async () => {
  provider.down = true;
  const res = await t.http().get(START);
  provider.down = false;
  expect(res.status).toBe(302);
  expect(refused(res)).not.toBe('');
  await start();
});

it('signs in people on the list, and holders of the role', async () => {
  const { body } = await t.http().get('/api/auth/config');
  expect(body.oidc).toEqual({ enabled: true, name: 'Keycloak' });
  for (const [id, access] of [
    [{ email: 'asha@corp.test', email_verified: true }, {}],
    [{ preferred_username: 'Ravi' }, {}],
    [{}, { realm_access: { roles: ['openjanus-admin'] } }],
    [{}, { resource_access: { x: { roles: ['openjanus-admin'] }, y: null } }],
    [{ roles: ['openjanus-admin'] }, {}],
    [{ groups: ['/openjanus-admin'] }, {}],
  ]) {
    const res = await signIn(id, access);
    expect([id, access, res.headers.location]).toEqual([id, access, '/']);
    const me = await t.http(t.cookie(res)).get('/api/auth/me');
    expect(me.body).toMatchObject({ id: 'oidc:user-1', kind: 'oidc' });
    await t.http(t.cookie(res)).get('/api/admins').expect(200);
  }
  expect(t.audit().at(-1)).toMatchObject({
    action: 'auth.login',
    details: { method: 'oidc' },
  });
});

it('refuses everyone else', async () => {
  for (const [id, access] of [
    [{ email: 'eve@corp.test' }, {}],
    [{ email: 'asha@corp.test', email_verified: false }, {}],
    [{ preferred_username: 'eve' }, { realm_access: { roles: ['admin'] } }],
    [{ roles: 'openjanus-admin' }, {}],
  ]) {
    const res = await signIn(id, access);
    expect(refused(res)).toContain('not allowed');
    expect(t.cookie(res)).toBe('');
  }
});

it('accepts an answer only from the browser that started, once, in time', async () => {
  const id = { preferred_username: 'ravi' };
  const [mine, other] = [await start(), await start()];
  const back = provider.approve(mine.url, id);
  for (const flow of ['', 'oj_oidc=x', other.flow])
    expect(refused(await t.http(flow).get(back).expect(302))).not.toBe('');
  const again = await start();
  const answer = provider.approve(again.url, id);
  const ok = await t.http(again.flow).get(answer);
  expect(ok.headers.location).toBe('/');
  expect(refused(await t.http(again.flow).get(answer))).not.toBe('');
  const denied = await t
    .http(again.flow)
    .get('/api/auth/oidc/callback?error=access_denied');
  expect(refused(denied)).toBe('access_denied');
  const late = await start();
  const lateAnswer = provider.approve(late.url, id);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 601_000 });
  try {
    expect(refused(await t.http(late.flow).get(lateAnswer))).toContain('long');
  } finally {
    vi.useRealTimers();
  }
});

it('does not take the cookie of a started sign-in for a session', async () => {
  const { flow } = await start();
  const stolen = t.http(flow.replace('oj_oidc=', 'oj_session='));
  await stolen.get('/api/admins').expect(401);
  await stolen
    .post('/api/admins', { username: 'eve', password: 'eve eve eve eve' })
    .expect(401);
});

it('gives single sign-on users no local account to manage', async () => {
  const session = t.cookie(await signIn({ preferred_username: 'ravi' }));
  await t
    .http(session)
    .post('/api/account/password', {
      current: 'x',
      password: 'another long password',
    })
    .expect(403);
  await t.http(session).post('/api/account/2fa/setup').expect(403);
});

it('keeps the code of a sign-in out of the log', async () => {
  const lines: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const)
    vi.spyOn(Logger.prototype, level).mockImplementation((m: string) => {
      lines.push(m);
    });
  await t.http().get('/api/auth/oidc/callback?code=the-code&state=s');
  await vi.waitFor(() => expect(lines.join()).toContain('oidc/callback'));
  vi.restoreAllMocks();
  expect(lines.join()).not.toContain('the-code');
});
