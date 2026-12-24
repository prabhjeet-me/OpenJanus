import { HttpException, HttpStatus } from '@nestjs/common';

const WINDOW_MS = 15 * 60_000;
const PER_ACCOUNT = 5; // failures per IP + username
const PER_IP = 20; // failures per IP, any username

/**
 * Slows down password guessing: after 5 failures for one IP + username (or 20
 * for one IP) further attempts get 429 for 15 minutes. An attempt counts as a
 * failure from its start until it proves right, so guesses sent at once can't
 * pass the limit together. In memory: a restart clears it, which is acceptable
 * for a single-container admin.
 */
export class LoginLimiter {
  private readonly _failures = new Map<string, number[]>();

  /**
   * Counts an attempt; throws 429 while `ip` / `ip + username` is locked out.
   * Returns a function that takes the attempt back (the password was right).
   */
  attempt(ip: string, username: string): () => void {
    this.prune();
    if (
      this.count(`ip:${ip}`) >= PER_IP ||
      this.count(`acct:${ip}:${username}`) >= PER_ACCOUNT
    ) {
      throw new HttpException(
        'Too many failed sign-ins. Try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const now = Date.now();
    const keys = [`ip:${ip}`, `acct:${ip}:${username}`];
    for (const key of keys) this._failures.set(key, [...this.recent(key), now]);
    return () => {
      for (const key of keys) {
        const times = this.recent(key);
        const i = times.indexOf(now);
        if (i >= 0) this._failures.set(key, times.toSpliced(i, 1));
      }
    };
  }

  /** Signed in: earlier failures of this IP + username are forgotten */
  succeed(ip: string, username: string) {
    this._failures.delete(`acct:${ip}:${username}`);
  }

  /** Forgets keys without a recent failure, so the map can't grow for ever */
  private prune() {
    for (const key of this._failures.keys())
      if (!this.count(key)) this._failures.delete(key);
  }

  private recent(key: string) {
    const cutoff = Date.now() - WINDOW_MS;
    return (this._failures.get(key) ?? []).filter((t) => t > cutoff);
  }

  private count(key: string) {
    return this.recent(key).length;
  }
}
