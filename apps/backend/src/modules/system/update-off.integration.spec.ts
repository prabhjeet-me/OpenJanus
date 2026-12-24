import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.close());

it('asks Docker Hub nothing when the update check is off', async () => {
  const hub = vi.spyOn(globalThis, 'fetch');
  const { as } = await t.admin();
  const { body } = await as.get('/api/system').expect(200);
  expect(body.update).toMatchObject({ enabled: false, latest: null });
  expect(hub).not.toHaveBeenCalled();
  hub.mockRestore();
});
