import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { EnvironmentVariables } from '../../common/environment/environment.validator.js';

/**
 * JSON files under OJ_VAR_DIR. `state/` is the desired state the engine reads
 * (sites.json, peers.json); `admin/` is private to the admin UI (accounts,
 * secrets, audit). Writes are atomic (temp file + rename) and serialised per
 * file, so a crash never leaves half a file and two requests never interleave.
 */
@Injectable()
export class StateService {
  private readonly _queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly _config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /** Absolute path of a file under OJ_VAR_DIR, e.g. path('state', 'sites.json') */
  path(...parts: string[]) {
    return join(this._config.get('OJ_VAR_DIR', { infer: true }), ...parts);
  }

  /** Parsed JSON, or `fallback` when the file doesn't exist yet */
  async read<T>(file: string, fallback: T): Promise<T> {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch (e: any) {
      if (e?.code === 'ENOENT') return fallback;
      throw e;
    }
  }

  /** Writes JSON atomically (0600 when `secret`) */
  async write(file: string, data: unknown, secret = false) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', {
      mode: secret ? 0o600 : 0o644,
    });
    await rename(tmp, file);
  }

  /** Writes text atomically (raw nginx files) */
  async writeText(file: string, text: string) {
    await mkdir(dirname(file), { recursive: true, mode: 0o755 });
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, text, { mode: 0o644 });
    await rename(tmp, file);
  }

  /** Text of a file, or null when it doesn't exist */
  async readText(file: string): Promise<string | null> {
    try {
      return await readFile(file, 'utf8');
    } catch (e: any) {
      if (e?.code === 'ENOENT') return null;
      throw e;
    }
  }

  /** File names in a folder ([] when it doesn't exist) */
  async list(dir: string): Promise<string[]> {
    try {
      return await readdir(dir);
    } catch (e: any) {
      if (e?.code === 'ENOENT') return [];
      throw e;
    }
  }

  /** Deletes a file (no error when it's already gone) */
  remove(file: string) {
    return rm(file, { force: true });
  }
  /**
   * Read-modify-write under a per-file queue. `change` gets the current value
   * and returns the new one plus a result for the caller.
   */
  update<T, R>(
    file: string,
    fallback: T,
    change: (current: T) => Promise<[T, R]> | [T, R],
    secret = false,
  ): Promise<R> {
    const previous = this._queues.get(file) ?? Promise.resolve();
    const next = previous.then(async () => {
      const [value, result] = await change(await this.read(file, fallback));
      await this.write(file, value, secret);
      return result;
    });
    // Keep the queue going even when this change fails
    this._queues.set(
      file,
      next.catch(() => undefined),
    );
    return next;
  }
}
