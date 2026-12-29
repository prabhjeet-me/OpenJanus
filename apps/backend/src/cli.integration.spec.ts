import { PASSWORD, startApp, type TestApp } from '../test/support/harness.js';
import { verifyPassword } from './modules/auth/crypto.js';
import { UsersService } from './modules/users/users.service.js';

let t: TestApp;
const argv = process.argv;
beforeAll(async () => (t = await startApp()));
afterAll(async () => {
  process.argv = argv;
  process.exitCode = undefined;
  await t.close();
});

/**
 * Runs `openjanus admin <args>`. Closing its app ends nestjs-cls for the whole
 * process, so the results are checked through the service, not over HTTP.
 */
const run = async (...args: string[]) => {
  const out: string[] = [];
  for (const stream of ['log', 'error'] as const)
    vi.spyOn(console, stream).mockImplementation((m) => void out.push(m));
  process.argv = ['node', '/app/dist/cli.js', ...args];
  process.exitCode = undefined;
  vi.resetModules();
  await import('./cli.js');
  const code = process.exitCode ?? 0;
  process.exitCode = undefined;
  vi.mocked(console.log).mockRestore();
  vi.mocked(console.error).mockRestore();
  return { code, out: out.join('\n') };
};

it('recovers admin accounts', async () => {
  const { out: token } = await run('setup-token');
  const users = t.get(UsersService);
  const { id, session_version } = await users.setup(token, 'owner', PASSWORD);
  expect(await run('setup-token')).toEqual({
    code: 1,
    out: 'An admin account already exists',
  });

  const reset = await run('reset-password', 'Owner');
  const password = /^New password for owner: (\S+)$/.exec(reset.out)?.[1];
  const saved = (await users.byId(id))!;
  expect(await verifyPassword(password!, saved.password_hash)).toBe(true);
  // Ends the sessions of the old password
  expect(saved.session_version).toBeGreaterThan(session_version);
  expect(t.audit().at(-1)).toMatchObject({
    action: 'admin.password_reset',
    actor: 'cli',
  });
  expect(JSON.stringify(t.audit())).not.toContain(password);

  await users.modify(id, (a) => void (a.totp_secret = 'AAAA'));
  expect((await run('disable-2fa', 'owner')).code).toBe(0);
  expect((await users.byId(id))!.totp_secret).toBeNull();
  expect((await run('disable-2fa', 'nobody')).code).toBe(1);
  expect((await run('reset-password')).code).toBe(1);
  expect((await run()).code).toBe(2);
});
