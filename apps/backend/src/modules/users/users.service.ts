import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  hashPassword,
  randomToken,
  safeEqual,
  sha256,
} from '../auth/crypto.js';
import { StateService } from '../state/state.service.js';

/** A local admin account (admin/users.json) */
export interface Account {
  id: string;
  username: string;
  password_hash: string;
  /** Confirmed authenticator secret (base32) */
  totp_secret: string | null;
  /** Secret shown during 2-step setup, until a code confirms it */
  totp_pending: string | null;
  /** Time step of the last accepted code: a code works once */
  totp_last_step?: number;
  /** Bumped on password change: ends every other session */
  session_version: number;
  created_at: string;
  last_login_at: string | null;
}

/** What the API returns about an account (no secrets) */
export interface AccountView {
  id: string;
  username: string;
  totp_enabled: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface SetupToken {
  hash: string;
  expires_at: string;
}

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const MIN_PASSWORD = 12;
const SETUP_TOKEN_HOURS = 24;

export const toView = (a: Account): AccountView => ({
  id: a.id,
  username: a.username,
  totp_enabled: !!a.totp_secret,
  created_at: a.created_at,
  last_login_at: a.last_login_at,
});

/**
 * Local admin accounts. The first one is created with a one-time setup token
 * printed in the container log at start (and by `openjanus admin setup-token`).
 */
@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly _logger = new Logger('Admin');

  constructor(private readonly _state: StateService) {}

  private get file() {
    return this._state.path('admin', 'users.json');
  }

  private get setupFile() {
    return this._state.path('admin', 'setup.json');
  }

  /** Prints a setup token while no account exists */
  async onApplicationBootstrap() {
    if (process.argv[1]?.endsWith('cli.js')) return;
    if (!(await this.all()).length) {
      const token = await this.newSetupToken();
      this._logger.warn(
        `No admin account yet. Open the admin UI and use this one-time setup token (valid ${SETUP_TOKEN_HOURS} h): ${token}`,
      );
    }
  }

  all(): Promise<Account[]> {
    return this._state.read<Account[]>(this.file, []);
  }

  async byId(id: string) {
    return (await this.all()).find((a) => a.id === id);
  }

  async byUsername(username: string) {
    return (await this.all()).find(
      (a) => a.username === username.toLowerCase(),
    );
  }

  /** Issues a new setup token (replacing any previous one); only while no account exists */
  async newSetupToken(): Promise<string> {
    if ((await this.all()).length)
      throw new ConflictException('An admin account already exists');
    const token = randomToken(18);
    const expires = new Date(
      Date.now() + SETUP_TOKEN_HOURS * 3600_000,
    ).toISOString();
    await this._state.write(
      this.setupFile,
      { hash: sha256(token), expires_at: expires } satisfies SetupToken,
      true,
    );
    return token;
  }

  async setupRequired() {
    return !(await this.all()).length;
  }

  /** Creates the first account with a valid setup token, then burns the token */
  async setup(
    token: string,
    username: string,
    password: string,
  ): Promise<Account> {
    const saved = await this._state.read<SetupToken | null>(
      this.setupFile,
      null,
    );
    if (
      !saved ||
      new Date(saved.expires_at) < new Date() ||
      !safeEqual(sha256(token), saved.hash)
    ) {
      throw new BadRequestException(
        'Setup token is invalid or expired. Get a new one: openjanus admin setup-token',
      );
    }
    const account = await this._state.update<Account[], Account>(
      this.file,
      [],
      async (all) => {
        if (all.length)
          throw new ConflictException('An admin account already exists');
        const created = await this.build(username, password);
        return [[created], created];
      },
      true,
    );
    await this._state.write(this.setupFile, null, true);
    return account;
  }

  /** Adds another admin */
  create(username: string, password: string): Promise<Account> {
    return this._state.update<Account[], Account>(
      this.file,
      [],
      async (all) => {
        if (all.some((a) => a.username === username.toLowerCase()))
          throw new ConflictException('Username already taken');
        const created = await this.build(username, password);
        return [[...all, created], created];
      },
      true,
    );
  }

  /** Changes one account (password, 2-step, last login); throws 404 when gone */
  modify(
    id: string,
    change: (a: Account) => Promise<void> | void,
  ): Promise<Account> {
    return this._state.update<Account[], Account>(
      this.file,
      [],
      async (all) => {
        const account = all.find((a) => a.id === id);
        if (!account) throw new NotFoundException('Account not found');
        await change(account);
        return [all, account];
      },
      true,
    );
  }

  async setPassword(id: string, password: string) {
    this.checkPassword(password);
    const hash = await hashPassword(password);
    return this.modify(id, (a) => {
      a.password_hash = hash;
      a.session_version += 1;
    });
  }

  /** Removes an account; the last one can't be removed */
  remove(id: string): Promise<Account> {
    return this._state.update<Account[], Account>(
      this.file,
      [],
      (all) => {
        const account = all.find((a) => a.id === id);
        if (!account) throw new NotFoundException('Account not found');
        if (all.length === 1)
          throw new ConflictException(
            'The last admin account cannot be removed',
          );
        return [all.filter((a) => a.id !== id), account];
      },
      true,
    );
  }

  checkPassword(password: string) {
    if (password.length < MIN_PASSWORD)
      throw new BadRequestException(
        `Password must have at least ${MIN_PASSWORD} characters`,
      );
  }

  private async build(username: string, password: string): Promise<Account> {
    const name = username.toLowerCase();
    if (!USERNAME_RE.test(name))
      throw new BadRequestException(
        'Username: 3-32 lowercase letters, digits, . _ -',
      );
    this.checkPassword(password);
    return {
      id: randomBytes(8).toString('hex'),
      username: name,
      password_hash: await hashPassword(password),
      totp_secret: null,
      totp_pending: null,
      session_version: 1,
      created_at: new Date().toISOString(),
      last_login_at: null,
    };
  }
}
