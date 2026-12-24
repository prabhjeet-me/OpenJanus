import { appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, type TestApp } from '../../../test/support/harness.js';
import { AuditService } from './audit.service.js';

let t: TestApp;
beforeAll(async () => (t = await startApp()));
afterAll(() => t.close());

it('lists the newest first and skips a damaged line', async () => {
  const audit = t.get(AuditService);
  await audit.log('one', null);
  appendFileSync(join(t.dir, 'admin/audit.log'), '{"at":\n');
  await audit.log('two', 'x', { a: 1 }, 'cli');
  const list = await audit.list();
  expect(list).toMatchObject([
    { action: 'two', target: 'x', details: { a: 1 }, actor: 'cli' },
    { action: 'one', target: null, actor: 'system' },
  ]);
  rmSync(join(t.dir, 'admin/audit.log'));
  expect(await audit.list()).toEqual([]);
});

it('takes a request id only when it looks like one', async () => {
  const me = await t.admin();
  const id = async (sent: string) => {
    const res = await t
      .http(me.session, undefined, { 'X-Request-Id': sent })
      .post('/api/status/reload')
      .expect(200);
    expect(t.audit().at(-1).request_id).toBe(res.headers['x-request-id']);
    return res.headers['x-request-id'];
  };
  expect(await id('nginx-1.2:3')).toBe('nginx-1.2:3');
  expect(await id('x'.repeat(5000))).toMatch(/^[\da-f-]{36}$/);
});
