import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp({
    ADMIN_OIDC_ISSUER: 'https://login.test',
    ADMIN_OIDC_CLIENT_ID: 'openjanus',
  });
});
afterAll(() => t.close());

it('stays off without a rule who may sign in', async () => {
  const { body } = await t.http().get('/api/auth/config').expect(200);
  expect(body.oidc.enabled).toBe(false);
  for (const path of ['start', 'callback']) {
    const res = await t.http().get(`/api/auth/oidc/${path}`).expect(302);
    expect(res.headers.location).toMatch(/^\/login\?error=/);
  }
});
