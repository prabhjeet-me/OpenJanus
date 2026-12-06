import { HttpException, HttpStatus } from '@nestjs/common';

const WINDOW_MS = 15 * 60_000;
const PER_ACCOUNT = 5; // failures per IP + username
const PER_IP = 20; // failures per IP, any username

/**
 * Slows down password guessing: after 5 failures for one IP + username (or 20
 * for one IP) further attempts get 429 for 15 minutes. In memory: a restart
 * clears it, which is acceptable for a single-container admin.
 */
export class LoginLimiter {
  private readonly _failures = new Map<string, number[]>();

  /** Throws 429 while `ip` / `ip + username` is locked out */
  check(ip: string, username: string) {
    if (
      this.count(`ip:${ip}`) >= PER_IP ||
      this.count(`acct:${ip}:${username}`) >= PER_ACCOUNT
    ) {
      throw new HttpException(
        'Too many failed sign-ins. Try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  fail(ip: string, username: string) {
    for (const key of [`ip:${ip}`, `acct:${ip}:${username}`]) {
      this._failures.set(key, [...this.recent(key), Date.now()]);
    }
  }

  succeed(ip: string, username: string) {
    this._failures.delete(`acct:${ip}:${username}`);
  }

  private recent(key: string) {
    const cutoff = Date.now() - WINDOW_MS;
    return (this._failures.get(key) ?? []).filter((t) => t > cutoff);
  }

  private count(key: string) {
    return this.recent(key).length;
  }
}
