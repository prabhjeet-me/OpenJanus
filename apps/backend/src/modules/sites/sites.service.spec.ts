import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';
import { Site, SiteDto } from './sites.dto.js';
import { SitesService } from './sites.service.js';

/** A SitesService whose engine "hashes" a password by prefixing it */
function service() {
  const engine = {
    hashPassword: vi.fn(async (p: string) => `$6$hash-of-${p}`),
  };
  const sites = new SitesService(
    {} as StateService,
    engine as unknown as EngineService,
    {} as AuditService,
  );
  return { sites, engine };
}

const dto = (users: { username: string; password?: string }[]) =>
  ({
    type: 'proxy',
    domain: 'a.example.test',
    upstream: 'http://app:80',
    access: 'public',
    basic_auth: { users },
  }) as SiteDto;

describe('SitesService basic auth', () => {
  const current = {
    basic_auth: { users: [{ username: 'kept', hash: '$6$old' }] },
  } as Site;

  it('hashes new passwords through the engine and keeps existing hashes', async () => {
    const { sites, engine } = service();
    const fields = await sites['normalize'](
      dto([{ username: 'kept' }, { username: 'new', password: 'secret-pass' }]),
      current,
    );
    expect(fields.basic_auth?.users).toEqual([
      { username: 'kept', hash: '$6$old' },
      { username: 'new', hash: '$6$hash-of-secret-pass' },
    ]);
    expect(engine.hashPassword).toHaveBeenCalledTimes(1);
  });

  it('refuses a new user without a password and duplicate user names', async () => {
    const { sites } = service();
    await expect(
      sites['normalize'](dto([{ username: 'nobody' }]), current),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      sites['normalize'](
        dto([{ username: 'kept' }, { username: 'kept' }]),
        current,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never returns hashes', () => {
    const { sites } = service();
    const site = {
      ...current,
      id: 'x',
      type: 'proxy',
      domain: 'a.example.test',
      enabled: true,
    } as Site;
    const view = sites['view'](site, {
      nginx: { files: [] },
      sites: { errors: [] },
      certificates: { domains: [] },
    } as never);
    expect(JSON.stringify(view)).not.toContain('$6$');
  });
});
