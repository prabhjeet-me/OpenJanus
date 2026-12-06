import { NestFactory } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import { AppModule } from './app.module.js';
import { AuditService } from './modules/audit/audit.service.js';
import { UsersService } from './modules/users/users.service.js';

/**
 * Admin account recovery, run inside the container:
 *   openjanus admin setup-token          new one-time token for the first account
 *   openjanus admin reset-password USER  prints a new random password
 *   openjanus admin disable-2fa USER     removes the account's authenticator
 */
async function main() {
  const [command, username] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const users = app.get(UsersService);
  const audit = app.get(AuditService);
  try {
    if (command === 'setup-token') {
      console.log(await users.newSetupToken());
      return;
    }
    if (command !== 'reset-password' && command !== 'disable-2fa') {
      console.error(
        'Usage: openjanus admin setup-token | reset-password USER | disable-2fa USER',
      );
      process.exitCode = 2;
      return;
    }
    const account = username ? await users.byUsername(username) : undefined;
    if (!account) {
      console.error(`No admin account named '${username ?? ''}'`);
      process.exitCode = 1;
      return;
    }
    if (command === 'reset-password') {
      const password = randomBytes(12).toString('base64url');
      await users.setPassword(account.id, password);
      await audit.log(
        'admin.password_reset',
        account.username,
        undefined,
        'cli',
      );
      console.log(`New password for ${account.username}: ${password}`);
    } else {
      await users.modify(account.id, (a) => {
        a.totp_secret = null;
        a.totp_pending = null;
      });
      await audit.log('admin.2fa_reset', account.username, undefined, 'cli');
      console.log(`2-step sign-in removed for ${account.username}`);
    }
  } catch (e: any) {
    console.error(e?.message ?? e);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}
await main();
