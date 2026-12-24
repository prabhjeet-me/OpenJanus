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
  for (const p of (await as.get('/api/peers')).body.peers)
    if (p.source === 'ui') await as.delete(`/api/peers/${p.name}`);
  t.engine.reset();
});

const post = (body: object) => as.post('/api/peers', body);
const add = async (body: object): Promise<any> =>
  (await post(body).expect(201)).body;
const peers = async (): Promise<any[]> =>
  (await as.get('/api/peers').expect(200)).body.peers;

it('adds peers on the next free address, with their note', async () => {
  expect(await add({ name: 'phone', note: ' Asha ' })).toMatchObject({
    ip: '10.13.13.3',
    source: 'ui',
    note: 'Asha',
  });
  await add({ name: 'fixed', ip: '10.13.13.5' });
  expect((await add({ name: 'c' })).ip).toBe('10.13.13.4');
  expect((await add({ name: 'd' })).ip).toBe('10.13.13.6');
  expect(t.engine.ran()).toContain('peers sync');
  expect(t.audit().at(-1)).toMatchObject({
    action: 'peer.created',
    details: { ip: '10.13.13.6' },
  });
  await post({ name: 'phone' }).expect(409);
  await post({ name: 'laptop' }).expect(409);
  await post({ name: 'x', ip: '10.13.13.2' }).expect(409);
});

it('runs out of addresses politely', async () => {
  t.engine.on(/^status$/, () =>
    JSON.stringify({
      vpn: {
        enabled: true,
        peers: Array.from({ length: 253 }, (_, i) => ({
          name: `p${i}`,
          ip: `10.13.13.${i + 2}`,
        })),
      },
    }),
  );
  await post({ name: 'late' }).expect(409);
});

it('changes, rotates, shows and revokes a peer', async () => {
  await add({ name: 'phone', note: 'Old' });
  const patch = (body: object) => as.patch('/api/peers/phone', body);
  expect((await patch({ ip: '10.13.13.9' }).expect(200)).body).toMatchObject({
    ip: '10.13.13.9',
    note: 'Old',
    enabled: true,
  });
  expect((await patch({ enabled: false, note: 'New' })).body).toMatchObject({
    enabled: false,
    note: 'New',
  });
  for (const note of [null, ' '])
    expect((await patch({ note }).expect(200)).body.note).toBeNull();
  await patch({ ip: '10.13.13.9' }).expect(200);
  await patch({ ip: '10.13.13.2' }).expect(409);
  await as.post('/api/peers/phone/rotate').expect(200);
  expect((await as.get('/api/peers/phone/config').expect(200)).body).toEqual({
    name: 'phone',
    conf: '[peers show phone]',
    qr_svg: '[peers show phone --svg]',
  });
  expect(t.audit().at(-1).action).toBe('peer.config_viewed');
  await as.delete('/api/peers/phone').expect(204);
  for (const call of [
    as.delete('/api/peers/phone'),
    as.post('/api/peers/phone/rotate'),
    as.get('/api/peers/phone/config'),
    as.get('/api/peers/--svg/config'),
    as.post('/api/peers/--svg/rotate'),
    patch({ enabled: true }),
  ])
    await call.expect(404);
});

it('leaves peers of WG_PEERS to the environment', async () => {
  await as.patch('/api/peers/laptop', { enabled: false }).expect(409);
  await as.delete('/api/peers/laptop').expect(409);
});

it('gives an address to one of two peers changed at once', async () => {
  await add({ name: 'a' });
  await add({ name: 'b' });
  const ip = '10.13.13.50';
  const answers = await Promise.all(
    ['a', 'b'].map((name) => as.patch(`/api/peers/${name}`, { ip })),
  );
  expect(answers.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
    200, 409,
  ]);
  expect((await peers()).filter((p) => p.ip === ip)).toHaveLength(1);
});

it('changes the server keys', async () => {
  await as.post('/api/peers/rotate-server-key').expect(200);
  expect(t.engine.ran()).toContain('vpn rotate-key');
});

it('writes a change to the audit log even when it cannot be applied', async () => {
  t.engine.on(/^peers sync$/, () => {
    throw new Error('wg failed');
  });
  const res = await post({ name: 'phone' }).expect(502);
  expect(res.body.message).toBe('wg failed');
  expect(t.audit().at(-1)).toMatchObject({
    action: 'peer.created',
    target: 'phone',
  });
  await as.patch('/api/peers/phone', { enabled: false }).expect(502);
  expect(t.audit().at(-1).action).toBe('peer.updated');
  await as.delete('/api/peers/phone').expect(502);
  expect(t.audit().at(-1).action).toBe('peer.revoked');
});

it('is a 400 while the VPN is off', async () => {
  t.engine.vpn = false;
  await as.get('/api/peers').expect(400);
  await post({ name: 'x' }).expect(400);
  t.engine.vpn = true;
});

it.each([
  { name: '' },
  { name: '../x' },
  { name: '-x' },
  { name: 'x', ip: '10.13.13.1' },
  { name: 'x', ip: '10.13.14.2' },
  { name: 'x', note: 'n'.repeat(201) },
])('refuses %j', async (body) => {
  await post(body).expect(400);
});
