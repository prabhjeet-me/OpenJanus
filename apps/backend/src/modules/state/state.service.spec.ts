import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StateService } from './state.service.js';

let dir: string;
let state: StateService;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'state-'));
  state = new StateService({ get: () => dir } as never);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('StateService', () => {
  it('keeps every change made at once, also after one that fails', async () => {
    const file = state.path('state', 'list.json');
    const add = (n: number) =>
      state.update<number[], number>(file, [], (all) => {
        if (n === 3) throw new Error('no');
        return [[...all, n], n];
      });
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(add));
    expect(results.map((r) => r.status === 'fulfilled')).toEqual([
      true,
      true,
      false,
      true,
      true,
    ]);
    expect(await state.read(file, [])).toEqual([1, 2, 4, 5]);
    expect(readdirSync(join(dir, 'state'))).toEqual(['list.json']);
  });

  it('hides secrets from other users', async () => {
    const file = state.path('admin', 'users.json');
    await state.write(file, [], true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'admin')).mode & 0o777).toBe(0o700);
    await state.writeText(state.path('raw.conf'), 'x');
    expect(readFileSync(state.path('raw.conf'), 'utf8')).toBe('x');
  });

  it('never takes a damaged file for an empty one', async () => {
    const file = state.path('users.json');
    writeFileSync(file, '[{"id":');
    await expect(state.read(file, [])).rejects.toThrow();
    await expect(state.update(file, [], () => [[], 0])).rejects.toThrow();
    expect(readFileSync(file, 'utf8')).toBe('[{"id":');
    await expect(state.readText(dir)).rejects.toThrow();
    await expect(state.list(file)).rejects.toThrow();
  });

  it('has a fallback for what does not exist', async () => {
    expect(await state.read(state.path('x'), 1)).toBe(1);
    expect(await state.readText(state.path('x'))).toBeNull();
    expect(await state.list(state.path('x'))).toEqual([]);
    await state.remove(state.path('x'));
  });
});
