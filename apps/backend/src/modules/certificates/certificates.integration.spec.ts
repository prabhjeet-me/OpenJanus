import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
let as: Awaited<ReturnType<TestApp['admin']>>['as'];
beforeAll(async () => {
  t = await startApp();
  ({ as } = await t.admin());
});
afterAll(() => t.close());
beforeEach(() => t.engine.reset());

const PATH = '/api/certificates';
const NAME = 'app.example.test';

it('hands each action to the engine and records it', async () => {
  await as.post(`${PATH}/renew`).expect(202, { started: true });
  await as.post(`${PATH}/${NAME}/issue`).expect(202);
  await as.post(`${PATH}/${NAME}/reissue`).expect(202);
  await as.post(`${PATH}/${NAME}-0001/revoke`).expect(204);
  await as.delete(`${PATH}/${NAME}`).expect(204);
  await as.get(`${PATH}/${NAME}`).expect(200, { name: NAME });
  expect(t.engine.ran()).toEqual([
    'certs renew --async',
    `certs ensure --async --force ${NAME}`,
    `certs reissue ${NAME} --async`,
    `certs revoke ${NAME}-0001`,
    `certs delete ${NAME}`,
    `certs show ${NAME}`,
  ]);
  expect(
    t
      .audit()
      .slice(-5)
      .map((e) => e.action),
  ).toEqual([
    'certificate.renew_started',
    'certificate.requested',
    'certificate.reissued',
    'certificate.revoked',
    'certificate.deleted',
  ]);
});

it('never passes a bad name on', async () => {
  for (const name of ['--force', 'A.test', 'x', '..%2f..%2fetc', 'a.test%0a'])
    for (const [method, action, status] of [
      ['get', '', 404],
      ['delete', '', 404],
      ['post', '/revoke', 404],
      ['post', '/issue', 400],
      ['post', '/reissue', 400],
    ] as const)
      await as[method](`${PATH}/${name}${action}`).expect(status);
  expect(t.engine.ran()).toEqual([]);
});

it('keeps extra domains', async () => {
  t.engine.domains = [{ domain: 'env.test', source: 'env', status: 'valid' }];
  const add = (domain: string) => as.post(`${PATH}/domains`, { domain });
  const { body } = await add(' Extra.test ').expect(201);
  expect(body.extra).toEqual(['extra.test']);
  expect(t.engine.ran()).toContain('certs ensure --async');
  await add('env.test').expect(409);
  await add('*.x.test').expect(400);
  await add('two.test').expect(201);
  expect((await as.get(PATH).expect(200)).body).toMatchObject({
    domains: [{ domain: 'env.test' }],
    extra: ['extra.test', 'two.test'],
  });
  await as.delete(`${PATH}/domains/extra.test`).expect(204);
  await as.delete(`${PATH}/domains/extra.test`).expect(404);
  expect((await as.get(PATH)).body.extra).toEqual(['two.test']);
});
