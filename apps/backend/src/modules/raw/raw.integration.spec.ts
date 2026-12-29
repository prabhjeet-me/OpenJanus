import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, type TestApp } from '../../../test/support/harness.js';

let t: TestApp;
let as: Awaited<ReturnType<TestApp['admin']>>['as'];
beforeAll(async () => {
  t = await startApp();
  ({ as } = await t.admin());
});
afterAll(() => t.close());
beforeEach(() => t.engine.reset());

const PATH = '/api/raw/conf/shop';

it('writes, applies, lists and deletes files', async () => {
  expect((await as.get('/api/raw').expect(200)).body).toEqual({
    enabled: true,
    files: [],
  });
  const { body } = await as.put(PATH, { content: 'server {}' }).expect(200);
  expect(body).toMatchObject({ kind: 'conf', name: 'shop', applied: true });
  await as.put('/api/raw/stream/db', { content: 'server {}\n' }).expect(200);
  t.engine.skipped['raw:conf/shop'] = 'unexpected end of file';
  await as.put(PATH, { content: 'server {' }).expect(200);
  expect(
    t
      .audit()
      .slice(-3)
      .map((e) => [e.action, e.target]),
  ).toEqual([
    ['raw.created', 'conf/shop'],
    ['raw.created', 'stream/db'],
    ['raw.updated', 'conf/shop'],
  ]);
  // Files the engine would not load are not shown either
  writeFileSync(join(t.dir, 'state/raw/conf/README.md'), '');
  writeFileSync(join(t.dir, 'state/raw/conf/Not Valid.conf'), '');
  expect((await as.get('/api/raw')).body.files).toEqual([
    {
      kind: 'conf',
      name: 'shop',
      content: 'server {\n',
      applied: false,
      error: 'unexpected end of file',
    },
    {
      kind: 'stream',
      name: 'db',
      content: 'server {}\n',
      applied: true,
      error: null,
    },
  ]);
  await as.delete(PATH).expect(204);
  await as.delete(PATH).expect(404);
});

it('is off unless the operator allows it', async () => {
  await as.put(PATH, { content: 'x' }).expect(200);
  t.engine.rawConfig = false;
  await as.put(PATH, { content: 'y' }).expect(403);
  await as.delete(PATH).expect(403);
  const { body } = await as.get('/api/raw').expect(200);
  expect(body.enabled).toBe(false);
  expect(body.files.find((f: any) => f.name === 'shop')).toMatchObject({
    content: 'x\n',
    applied: false,
    error: expect.stringContaining('ADMIN_RAW_CONFIG'),
  });
});

it('refuses names that leave the folder', async () => {
  for (const path of ['conf/..%2f..%2fx', 'conf/A', 'other/x', 'conf/a.conf'])
    await as.put(`/api/raw/${path}`, { content: 'x' }).expect(400);
  await as.put(PATH, { content: 5 }).expect(400);
  await as.put(PATH, { content: 'x'.repeat(65_537) }).expect(400);
});
