import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
let as: Awaited<ReturnType<TestApp['admin']>>['as'];
beforeAll(async () => {
  t = await startApp();
  ({ as } = await t.admin());
});
afterAll(() => t.close());
beforeEach(() => t.engine.reset());

const put = (values: unknown) => as.put('/api/settings', { values });
const value = (body: any, name: string) =>
  body.settings.find((s: any) => s.name === name);

it('saves what differs from the defaults and applies it', async () => {
  const { body } = await put({
    CB_EMAIL: ' ops@example.test ',
    CB_KEY_TYPE: 'ecdsa',
    LOG_RETENTION_DAYS: 30,
  }).expect(200);
  expect(value(body, 'CB_EMAIL')).toMatchObject({
    value: 'ops@example.test',
    source: 'ui',
  });
  expect(t.file('state/settings.json')).toEqual({
    CB_EMAIL: 'ops@example.test',
    LOG_RETENTION_DAYS: '30',
  });
  expect(t.engine.ran()).toEqual([
    'settings',
    'settings check',
    'apply',
    'certs ensure --async',
    'settings',
  ]);
  expect(t.audit().at(-1)).toMatchObject({
    action: 'settings.updated',
    details: { changed: ['CB_EMAIL', 'LOG_RETENTION_DAYS'] },
  });
  t.engine.reset();
  // Left out = back to the default
  await put({ CB_EMAIL: 'ops@example.test' }).expect(200);
  expect(t.file('state/settings.json')).toEqual({
    CB_EMAIL: 'ops@example.test',
  });
  expect(t.engine.ran()).not.toContain('certs ensure --async');
  expect((await as.get('/api/settings').expect(200)).body).toMatchObject({
    raw_config: true,
  });
});

it('refuses what the environment sets, unknown names and bad values', async () => {
  t.engine.env = { CB_KEY_TYPE: 'rsa' };
  await put({ CB_KEY_TYPE: 'rsa' }).expect(200);
  await put({ CB_KEY_TYPE: 'ecdsa' }).expect(400);
  await put({ PATH: '/tmp' }).expect(400);
  await put('x').expect(400);
  await put(null).expect(400);
  t.engine.on(/^settings check$/, () =>
    JSON.stringify({
      errors: [
        { name: 'CB_EMAIL', error: 'not an address' },
        { name: null, error: 'would lock you out' },
      ],
    }),
  );
  const before = t.file('state/settings.json');
  const { body } = await put({ CB_EMAIL: 'x' }).expect(400);
  expect(body.message).toEqual([
    'CB_EMAIL: not an address',
    'would lock you out',
  ]);
  expect(t.file('state/settings.json')).toEqual(before);
});

it('writes a change to the audit log even when it cannot be applied', async () => {
  t.engine.on(/^apply$/, () => {
    throw new Error('nginx failed');
  });
  await put({ LOG_RETENTION_DAYS: '7' }).expect(502);
  expect(t.audit().at(-1)).toMatchObject({
    action: 'settings.updated',
    details: { changed: expect.arrayContaining(['LOG_RETENTION_DAYS']) },
  });
});
