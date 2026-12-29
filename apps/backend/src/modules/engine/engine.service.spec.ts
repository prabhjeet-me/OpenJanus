import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { crashes } from '../../../test/support/harness.js';
import { QrService } from '../users/qr.service.js';
import { EngineService } from './engine.service.js';

/** The service with a shell script as its engine */
let dir: string;
const engine = (script: string) => {
  const file = join(dir, 'engine');
  writeFileSync(file, `#!/bin/sh\n${script}\n`);
  chmodSync(file, 0o755);
  return new EngineService({ get: () => `${file}  prefix ` } as never);
};
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'engine-'));
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('EngineService', () => {
  it('passes arguments as they are, and secrets on stdin', async () => {
    const service = engine('printf "%s|" "$@"; cat');
    expect(await service.exec(['a b', '$(id)'], { input: 'secret' })).toBe(
      'prefix|a b|$(id)|secret',
    );
  });

  it('answers 502 with the last error the engine logged', async () => {
    const service = engine(
      `printf '\\033[31m[12:00] [ERROR] <Nginx> \\033[0mno such file\\n[12:00] [INFO] <Nginx> done\\n' >&2; exit 1`,
    );
    await expect(service.status()).rejects.toMatchObject({
      status: 502,
      message: 'no such file',
    });
    await expect(engine('echo oops >&2; exit 1').apply()).rejects.toThrow(
      'oops',
    );
    await expect(engine('exit 1').apply()).rejects.toMatchObject({
      status: 502,
    });
  });

  it('answers 502 when the answer is not JSON', async () => {
    await expect(engine('echo "<html>"').status()).rejects.toMatchObject({
      status: 502,
    });
  });

  it('survives an engine that ends without reading, or is missing', async () => {
    const input = 'x'.repeat(5_000_000);
    const missing = new EngineService({
      get: () => '/no/such/engine',
    } as never);
    const errors = await crashes(async () => {
      await expect(
        engine('exec 0<&-; exit 1').exec(['passwd'], { input }),
      ).rejects.toMatchObject({ status: 502 });
      await expect(missing.exec(['passwd'], { input })).rejects.toMatchObject({
        status: 502,
      });
    });
    expect(errors).toEqual([]);
  });

  it('shares a status read in progress, until another command ends', async () => {
    // Each status run answers with its own process id
    const service = engine(
      '[ "$2" = status ] && { sleep 0.3; echo "{\\"run\\": $$}"; }; :',
    );
    const first = service.status();
    expect(service.status()).toBe(first);
    await service.apply();
    const after = service.status();
    expect(after).not.toBe(first);
    expect(await after).not.toEqual(await first);
    expect(service.status()).not.toBe(after);
  });

  it('ends a command that takes too long', async () => {
    await expect(
      engine('exec sleep 5').exec(['x'], { timeoutMs: 100 }),
    ).rejects.toMatchObject({ status: 502 });
  });
});

describe('QrService', () => {
  const svg = async (path: string, text: string) => {
    const before = process.env.PATH;
    process.env.PATH = path;
    try {
      return await new QrService().svg(text);
    } finally {
      process.env.PATH = before;
    }
  };

  it('draws a code with qrencode, or none without it', async () => {
    const file = join(dir, 'qrencode');
    writeFileSync(file, '#!/bin/sh\n/bin/cat\n');
    chmodSync(file, 0o755);
    expect(await svg(dir, 'otpauth://x')).toBe('otpauth://x');
    writeFileSync(file, '#!/bin/sh\nexec 0<&-; exit 1\n');
    const errors = await crashes(async () => {
      expect(await svg(dir, 'x'.repeat(5_000_000))).toBeNull();
      expect(await svg('/nowhere', 'otpauth://x')).toBeNull();
    });
    expect(errors).toEqual([]);
  });
});
